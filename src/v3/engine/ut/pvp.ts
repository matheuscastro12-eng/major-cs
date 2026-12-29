// Regras do PvP que rodam no servidor. Puras e sem navegador, para o servidor e os testes usarem o mesmo código.
import { MAP_IDS, findPlan } from '../../data/maps.ts';
import type { BuyType, ClubInfo, LiveComm, LiveMatchState, LiveUnit, MapId, PrepCard, Side, TeamworkBonus, VetoState } from '../../types.ts';
import { callInForce } from '../calls.ts';
import { clamp } from '../career.ts';
import { computeHltvPostMatchSummary, getOpponentScore, getPlanSite, getUserScore } from '../liveMatch.ts';
import type { LineupUnit } from '../liveMatch.ts';
import { sealBoostOf } from './cardLog.ts';
import { averageOverall, cardFromId, computeUtChemistry, evolvedTemplateId, parseEvolved, squadProblem } from './cards.ts';
import { computeCsChemistry, findCoach, lineupTeamwork } from './chemistry.ts';
import type { ChemistryContext } from './chemistry.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { evolutionLevel } from './evolution.ts';
import type { UtEvolutions } from './evolution.ts';
import type { OnlineClub, OnlineMatchResult, OnlineOpponent, UtQueueMode } from './protocol.ts';
import { fireBoostOf } from './totw.ts';
import type { UtCard } from './types.ts';

const flip = (side: Side): Side => (side === 'TR' ? 'CT' : 'TR');
const other = (who: 'USER' | 'OPPONENT') => (who === 'USER' ? 'OPPONENT' : 'USER');
const text = (value: unknown, max: number) => (typeof value === 'string'
  // Só caracteres visíveis: o nome aparece na tela do outro jogador.
  ? [...value].filter((c) => c >= ' ' && c !== '\u007f').join('').trim().slice(0, max) : '');

// ─── Clube e escalação ───────────────────────────────────────────────────────

/** Clube conferido: as cartas vêm do catálogo, não da mensagem. null quando o elenco não vale. */
export interface VerifiedClub {
  profile: OnlineOpponent;
  squad: UtCard[];
  coachId: string | null;
}

/** Carta evoluída acima do nível registrado na conta volta ao nível que a conta tem. Sem conta, à carta original. */
function honestCard(id: string, evolutions?: UtEvolutions): UtCard | null {
  const [templateId, copy] = id.split('~');
  const evolved = parseEvolved(templateId);
  if (!evolved || !cardFromId(id)) return cardFromId(id);
  return cardFromId(`${evolvedTemplateId(evolved.playerId, Math.min(evolved.level, evolutionLevel(evolutions, evolved.playerId)))}~${copy}`);
}

/** Id de carta mais longo que o servidor aceita ler. */
const MAX_CARD_ID = 80;

export function verifyOnlineClub(input: unknown, evolutions?: UtEvolutions): VerifiedClub | null {
  const club = (input ?? {}) as Partial<OnlineClub>;
  const clubName = text(club.clubName, 24);
  if (!clubName || !Array.isArray(club.squad) || club.squad.length !== 5) return null;
  const squad = club.squad.map((id) => (typeof id === 'string' && id.length <= MAX_CARD_ID ? honestCard(id, evolutions) : null));
  if (squad.some((c) => !c)) return null;
  const cards = squad as UtCard[];
  if (squadProblem(cards)) return null;
  const coachId = findCoach(typeof club.coachId === 'string' ? club.coachId : null)?.id ?? null;
  return {
    squad: cards, coachId,
    profile: {
      clubName, clubTag: text(club.clubTag, 5).toUpperCase() || 'UT',
      elo: Number.isFinite(club.elo) ? clamp(Math.round(club.elo!), 0, 4000) : 1000,
      division: UT_DIVISIONS.includes(club.division!) ? club.division! : 'DIV_10',
      avgOverall: averageOverall(cards), chemistry: computeUtChemistry(cards).total,
      csChemistry: computeCsChemistry(cards, { coachId }).total,
    },
  };
}

export interface LineupContext extends ChemistryContext {
  /** Semana das cartas Em Chamas. Sem ela, ninguém recebe o bônus. */
  week?: string | null;
}

/**
 * Química de CS, cartas Em Chamas e selos entram na força, e os atributos da carta dizem em que situação ela rende mais. O
 * prefixo separa as duas cópias quando os dois lados usam a mesma carta.
 */
export function utLineup(squad: UtCard[], prefix: string, context: LineupContext = {}): LineupUnit[] {
  const { boost } = computeCsChemistry(squad, context);
  return squad.map((c) => ({
    id: `${prefix}-${c.id}`, nick: c.nick, role: c.role, skill: c.overall + boost + fireBoostOf(c, context.week) + sealBoostOf(c), attributes: c.attributes,
    ...(c.playStyles?.length ? { playStyles: c.playStyles } : {}),
  }));
}

/** Troca, flash e clutch dos dois quintetos, para createLiveMatchFromLineups. Um lado nunca joga com bônus que o outro não teria. */
export const utTeamwork = (
  mapId: MapId, user: UtCard[], rival: UtCard[], userContext: ChemistryContext = {}, rivalContext: ChemistryContext = {},
): { teamwork: TeamworkBonus; rivalTeamwork: TeamworkBonus } => ({
  teamwork: lineupTeamwork(user, userContext, mapId), rivalTeamwork: lineupTeamwork(rival, rivalContext, mapId),
});

/** Quanto um ponto de força em cada carta rende por round, em pontos percentuais. Medido na engine com times iguais. */
const SKILL_PP = 1.67;
/** Quanto a química de um quinteto rende a mais que a do outro, em pontos percentuais por round. */
export function chemistryPp(mine: UtCard[], theirs: UtCard[], myContext: ChemistryContext = {}, theirContext: ChemistryContext = {}): number {
  const gap = computeCsChemistry(mine, myContext).boost - computeCsChemistry(theirs, theirContext).boost;
  return Math.round(gap * SKILL_PP * 10) / 10 + 0;
}
/** A química na lista do que está valendo. A força dela já está em cada carta: a ficha só mostra, e por isso não soma nada no duelo. */
export const chemistryCard = (pp: number): PrepCard => ({ id: 'chemistry', source: 'DUO', when: 'ALWAYS', pp, label: 'Química', logit: 0 });

export function utClubInfo(id: string, name: string, tag: string, elo: number, primaryColor = '#C9A24B'): ClubInfo {
  return {
    id, name, tag, region: 'UT', vrsRank: 1, vrsPoints: elo, form: [], primaryColor, secondaryColor: '#12110D', accentColor: '#F2F0EA',
    mapWinrates: Object.fromEntries(MAP_IDS.map((m) => [m, 50])) as Record<MapId, number>,
  };
}

// ─── Leitura de plano ────────────────────────────────────────────────────────

/** Acertar o bomb do rival, ou fugir da defesa dele, vale isto em pontos percentuais. */
export const READ_BONUS = 6;

/**
 * O duelo secreto do freeze-time, em pontos percentuais a favor do TR. Cada plano traz o próprio bônus; se o CT
 * preparou o mesmo bomb, ele leu a jogada; se preparou o outro, o TR passa. Default não é lido nem engana ninguém.
 */
export function comparePlans(mapId: MapId, trPlanId: string | null, ctPlanId: string | null): number {
  const tr = findPlan(mapId, trPlanId);
  const ct = findPlan(mapId, ctPlanId);
  const trSite = tr && getPlanSite(tr);
  const ctSite = ct && getPlanSite(ct);
  const read = trSite && ctSite ? (trSite === ctSite ? -READ_BONUS : READ_BONUS) : 0;
  return (tr?.winProbBonus ?? 0) - (ct?.winProbBonus ?? 0) + read;
}

export const isBuyType = (v: unknown): v is BuyType => v === 'FULL' || v === 'FORCE' || v === 'HALF' || v === 'ECO';

// ─── Perspectiva ─────────────────────────────────────────────────────────────

const swapHalves = <T>(list: T[]): T[] => [...list.slice(5), ...list.slice(0, 5)];
/** 0 - x em vez de -x, para nunca produzir -0. */
const negate = (v: number | undefined) => 0 - (v ?? 0);

/** A mesma partida vista pelo outro jogador. Aplicar duas vezes, com os clubes certos, devolve o original. */
export function mirrorMatch(m: LiveMatchState, opponent: ClubInfo): LiveMatchState {
  return {
    ...m, opponent, userSide: flip(m.userSide), units: swapHalves(m.units),
    activeTracers: m.activeTracers.map(([a, b]) => [(a + 5) % 10, (b + 5) % 10]),
    ...(m.contacts ? { contacts: m.contacts.map((c) => ({ ...c, tr: (c.tr + 5) % 10, ct: (c.ct + 5) % 10 })) } : {}),
    ...(m.winner ? { winner: other(m.winner) } : {}),
    roundLog: m.roundLog.map((r) => ({ ...r, winner: other(r.winner) })),
    userLossStreak: m.opponentLossStreak, opponentLossStreak: m.userLossStreak,
    ...(m.teamwork || m.rivalTeamwork ? { teamwork: m.rivalTeamwork, rivalTeamwork: m.teamwork } : {}),
    // 70 é a moral neutra da engine.
    userMorale: 140 - m.userMorale, tacticalBonus: negate(m.tacticalBonus), antiStratBonus: negate(m.antiStratBonus),
    coachSpeechBonus: negate(m.coachSpeechBonus), roundBonus: negate(m.roundBonus),
    replayBuffer: m.replayBuffer.map((f) => ({ ...f, units: swapHalves(f.units) })),
    highlights: m.highlights.map((h) => ({
      ...h, unitSides: swapHalves(h.unitSides), frames: h.frames.map((f) => ({ ...f, units: swapHalves(f.units) })),
    })),
  };
}

/** Veto na perspectiva do segundo jogador. */
export const mirrorVeto = (v: VetoState): VetoState => ({
  ...v, nextTurn: v.nextTurn === 'USER' ? 'AI' : 'USER', steps: v.steps.map((s) => (s.by === 'SYS' ? s : { ...s, by: flip(s.by) })),
});

/** O que o time de um jogador sabe do outro neste instante. */
export interface Sight {
  /** Vê este jogador, na ordem de quem recebe: 0 a 4 são os dele. */
  sees(i: number): boolean;
  /** Callout de quem ele vê. */
  place(i: number): string;
  /** Callouts com fumaça e com fogo que alguém do time viu ou ouviu. */
  smokes: string[];
  fire: string | null;
  /** Viu ou ouviu a mão na bomba. */
  defuse: boolean;
}
const BLINDFOLD: Sight = { sees: (i) => i < 5, place: () => '', smokes: [], fire: null, defuse: false };

export interface SeatSecrets {
  /** Falas do IGL que só ele ouve. */
  comms: LiveComm[];
  /** Sem ela, não vê ninguém. */
  sight?: Sight;
  /** O que vale a partida inteira para ele: a química. */
  prep?: PrepCard[];
}

/** Quem recebe um campo da partida: os dois, só quem está daquele lado, ou ninguém. CUT passa por uma conta, em redactMatch. */
type Reader = 'ALL' | Side | 'CUT' | 'NEVER';
/**
 * Todo campo da partida, um por um. Campo novo não compila até alguém decidir aqui quem pode lê-lo: esquecer de esconder
 * vira erro, e não vazamento.
 */
const READERS = {
  id: 'ALL', mapId: 'ALL', opponent: 'ALL', stageLabel: 'ALL', round: 'ALL', scoreTR: 'ALL', scoreCT: 'ALL', userSide: 'ALL',
  roundClockSec: 'ALL', roundElapsedSec: 'ALL', intermissionSec: 'ALL', paused: 'ALL', speed: 'ALL', cameraMode: 'ALL', finished: 'ALL', winner: 'ALL',
  c4State: 'ALL', c4Site: 'ALL', c4TimerSec: 'ALL', roundLog: 'ALL', roundKills: 'ALL', clutch: 'ALL', venueContext: 'ALL',
  // O que cada um tem na mão a tela já mostra, como na TV.
  ecoSide: 'ALL', roundBuy: 'ALL', userLossStreak: 'ALL', opponentLossStreak: 'ALL', userMorale: 'ALL', lastTimeoutRound: 'ALL',
  teamwork: 'ALL', rivalTeamwork: 'NEVER',
  units: 'CUT', killFeed: 'CUT', liveComms: 'CUT', activeSmokes: 'CUT', activeMolotov: 'CUT', activeTracers: 'CUT', contacts: 'CUT',
  activePlanId: 'CUT', activeCalloutLabel: 'CUT', tacticalBonus: 'CUT', quickCall: 'CUT', calls: 'CUT',
  roundPhase: 'CUT', targetSite: 'CUT', defuseProgressSec: 'CUT', defuserId: 'CUT', prep: 'CUT',
  // O plano, a hora e a forma do ataque são de quem ataca; o desenho e a rotação da defesa, de quem defende.
  roundPlanId: 'TR', trStratLabel: 'TR', trShape: 'TR', executeAtClockSec: 'TR', plantProgressSec: 'TR', trSaving: 'TR', hushed: 'TR',
  ctSetupLabel: 'CT', ctRotated: 'CT', retakeAtC4Sec: 'CT', ctHunting: 'CT',
  // Permitem prever o round, ou contam o que os dois lados ainda não descobriram.
  rngState: 'NEVER', sim: 'NEVER', lagSec: 'NEVER', tape: 'NEVER', braveAtSec: 'NEVER', firstZone: 'NEVER', firstFightSought: 'NEVER', openerId: 'NEVER',
  shuffleInSec: 'NEVER', queue: 'NEVER', utilityPending: 'NEVER', retakeGo: 'NEVER', guides: 'NEVER', noticedClockSec: 'NEVER',
  defuseHoldSec: 'NEVER', defuseTaps: 'NEVER', smokeTimerSec: 'NEVER', molotovTimerSec: 'NEVER', tracerTimerSec: 'NEVER', commSeq: 'NEVER',
  // Grandes demais, ou da carreira.
  replayFrame: 'NEVER', replayBuffer: 'NEVER', highlights: 'NEVER', feats: 'NEVER', minigameRounds: 'NEVER', solo: 'NEVER', coach: 'NEVER', proof: 'NEVER',
  playbook: 'NEVER', board: 'NEVER', play: 'NEVER', expected: 'NEVER', prepSeen: 'NEVER', rivalHabits: 'NEVER', rivalLean: 'NEVER', pauseRound: 'NEVER', pauses: 'NEVER', asks: 'NEVER',
  antiStratBonus: 'NEVER', antiStratLabel: 'NEVER', psychologistLevel: 'NEVER', coachSpeechBonus: 'NEVER', coachSpeechRounds: 'NEVER',
  roundBonus: 'NEVER', lastSpeechRound: 'NEVER', lastSpeech: 'NEVER', plan: 'NEVER', nerves: 'NEVER', odds: 'NEVER', start: 'NEVER',
} as const satisfies { [K in keyof Required<LiveMatchState>]: Reader };

type Field = keyof typeof READERS;
type Cut = { [K in Field]: (typeof READERS)[K] extends 'CUT' ? K : never }[Field];
/** O que a partida exige e nem sempre pode ir. */
type Kept = { [K in Field]: (typeof READERS)[K] extends 'ALL' | 'CUT' ? never : undefined extends LiveMatchState[K] ? never : K }[Field];
const BLANK: Pick<LiveMatchState, Kept> = {
  roundPlanId: '', executeAtClockSec: 0, plantProgressSec: 0, ctRotated: false, retakeAtC4Sec: null, rngState: 0, commSeq: 0,
  smokeTimerSec: 0, molotovTimerSec: 0, tracerTimerSec: 0, replayBuffer: [], highlights: [], antiStratBonus: 0, antiStratLabel: null,
  psychologistLevel: 0, coachSpeechBonus: 0, coachSpeechRounds: 0, lastSpeechRound: null,
};
const fieldsOf = (side: Side) => (Object.keys(READERS) as Field[]).filter((key) => READERS[key] === 'ALL' || READERS[key] === side);
const SHOWN: Record<Side, Field[]> = { TR: fieldsOf('TR'), CT: fieldsOf('CT') };

/** Adversário como a TV mostra: vida, arma, dinheiro e placar. Rota, C4, granadas e o que ele tem por dentro ficam no servidor; o lugar, só à vista. */
const rivalUnit = (u: LiveUnit, place: string | null): LiveUnit => {
  const at = place ?? (u.side === 'TR' ? 'TSpawn' : 'CTSpawn');
  return {
    id: u.id, nick: u.nick, side: u.side, role: u.role, hp: u.hp, alive: u.alive, weapon: u.weapon, armor: u.armor, hasKit: u.hasKit, money: u.money,
    kills: u.kills, deaths: u.deaths, assists: u.assists, skill: u.skill, tilt: u.tilt, emotionalState: u.emotionalState, stats: u.stats,
    ...(u.playStyles && { playStyles: u.playStyles }), hasC4: false, utilities: [], route: [], originLandmark: at, targetLandmark: at, progress: 1,
  };
};
/** O lugar exato dos dele vem no registro do round (ut/tape.ts); aqui basta saber se já chegou. */
const ownUnit = (u: LiveUnit): LiveUnit => ({ ...u, pos: undefined, siteM: undefined, progress: u.progress < 0.9 ? 0 : 1 });

/** As chamadas dele neste round. Quantos esperavam, quem caiu na isca e se a hora era boa só o rival sabe, até o round acabar. */
const ownCalls = (view: LiveMatchState) => view.calls?.filter((c) => c.round === view.round && c.side === view.userSide)
  .map((c) => (view.roundPhase === 'ended' ? c : { ...c, foesThen: 0, foesThere: null, testedAt: null, fooled: [], noticedAt: null, fit: undefined }));

/** O que um jogador pode saber. Recebe a partida já na perspectiva dele. */
export function redactMatch(view: LiveMatchState, { comms, sight = BLINDFOLD, prep }: SeatSecrets): LiveMatchState {
  const attacking = view.userSide === 'TR';
  const over = view.roundPhase === 'ended';
  const known = over || !attacking || sight.defuse;
  const order = callInForce(view, view.userSide);
  const cut: { [K in Cut]: LiveMatchState[K] } = {
    units: view.units.map((u, i) => (i < 5 ? ownUnit(u) : rivalUnit(u, sight.sees(i) ? sight.place(i) : null))),
    // Vai cinco vezes por segundo: a tela mostra só os últimos abates.
    killFeed: view.killFeed.slice(0, 10),
    liveComms: [...comms, ...view.liveComms.filter((c) => c.speaker !== 'IGL')].sort((a, b) => b.round - a.round).slice(0, 14),
    activeSmokes: sight.smokes, activeMolotov: sight.fire,
    activeTracers: view.activeTracers.filter((pair) => pair.every(sight.sees)),
    contacts: view.contacts?.filter((c) => sight.sees(c.tr) && sight.sees(c.ct)),
    activePlanId: null, activeCalloutLabel: null, tacticalBonus: 0,
    quickCall: order && { side: view.userSide, call: order }, calls: ownCalls(view),
    // A defesa só sabe que a execução saiu quando ela mesma já rodou.
    roundPhase: !attacking && view.roundPhase === 'execute' && !view.ctRotated ? 'setup' : view.roundPhase,
    targetSite: attacking || over || view.c4State !== 'carried' ? view.c4Site ?? view.targetSite : 'A',
    defuseProgressSec: known ? view.defuseProgressSec : 0, defuserId: known ? view.defuserId : null, prep,
  };
  const shown: Record<string, unknown> = { ...BLANK, ...cut };
  for (const key of SHOWN[view.userSide]) shown[key] = view[key];
  return shown as unknown as LiveMatchState;
}

// ─── Resultado ───────────────────────────────────────────────────────────────

const ELO_K = 32;

export function eloDelta(mine: number, theirs: number, won: boolean): number {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400));
  const delta = Math.round(ELO_K * (Number(won) - expected));
  // Vencer sempre soma e perder sempre custa, por menor que seja.
  return won ? Math.max(1, delta) : Math.min(-1, delta);
}

/** Vitória numa partida ranked jogada até o fim. */
export const ONLINE_WIN_COINS = 2_500;

/**
 * Moedas de uma partida ranked. Perder jogando paga por round vencido, e desistir não paga nada. Se o rival desistiu, a vitória
 * paga pelos rounds jogados, até o prêmio inteiro em 13: sair no veto não pode virar uma conta alimentando outra.
 */
export function onlineCoins(won: boolean, forfeit: boolean, scoreYou: number, scoreOpponent: number): number {
  if (!won) return forfeit ? 0 : 600 + scoreYou * 70;
  return forfeit ? Math.round((ONLINE_WIN_COINS * Math.min(1, (scoreYou + scoreOpponent) / 13)) / 10) * 10 : ONLINE_WIN_COINS;
}

/**
 * Rounds jogados para uma vitória por desistência valer. Seis são metade do primeiro tempo: quem combina de sair teria de jogar
 * isso toda vez, e quem abandona um jogo já perdido tende a passar disso.
 */
export const FORFEIT_MIN_ROUNDS = 6;
export const voidsEarly = (rounds: number): boolean => rounds < FORFEIT_MIN_ROUNDS;

/** Resultado para quem é o USER de view. forfeit: alguém abandonou, e o placar é o do momento. */
export function buildOnlineResult(
  matchId: string,
  view: LiveMatchState | null,
  won: boolean,
  me: OnlineOpponent,
  opponent: OnlineOpponent,
  forfeit: boolean,
  practice = false,
  friendly = false,
  queueMode: UtQueueMode = 'rivals',
): OnlineMatchResult {
  const scoreYou = view ? getUserScore(view) : 0, scoreOpponent = view ? getOpponentScore(view) : 0;
  const unranked = practice || friendly;
  const isRivals = !unranked && queueMode === 'rivals';
  // O Draft fica de fora: cada vitória dele já custou a entrada.
  const voided = won && forfeit && !unranked && queueMode !== 'draft' && voidsEarly(scoreYou + scoreOpponent);
  return {
    matchId,
    won,
    forfeit,
    ...(voided && { voided: 'EARLY' as const }),
    mapId: view?.mapId ?? null,
    scoreYou,
    scoreOpponent,
    opponent,
    eloDelta: isRivals && !voided ? eloDelta(me.elo, opponent.elo, won) : 0,
    ...(practice && { practice: true }),
    ...(friendly && { friendly: true }),
    ranked: !unranked,
    ...(!unranked && { queueMode }),
    // Amistoso e treino não pagam moedas.
    coins: unranked ? 0 : onlineCoins(won, forfeit, scoreYou, scoreOpponent),
    points: isRivals && !voided ? (won ? 30 : -12) : 0,
    summary: view && !forfeit ? computeHltvPostMatchSummary(view) : null,
    // O registro do round fica no servidor: a tela já o recebeu ao vivo.
    highlights: (view?.highlights ?? []).map((h) => ({ ...h, demo: undefined })),
  };
}
