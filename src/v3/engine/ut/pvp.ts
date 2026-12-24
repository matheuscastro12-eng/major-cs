// Regras do PvP que rodam no servidor. Puras e sem navegador, para o servidor e os testes usarem o mesmo código.
import { MAP_IDS, findPlan } from '../../data/maps.ts';
import type { BuyType, ClubInfo, LiveComm, LiveMatchState, LiveUnit, MapId, Side, TeamworkBonus, VetoState } from '../../types.ts';
import { clamp } from '../career.ts';
import { computeHltvPostMatchSummary, getOpponentScore, getPlanSite, getUserScore } from '../liveMatch.ts';
import type { LineupUnit } from '../liveMatch.ts';
import { averageOverall, cardFromId, computeUtChemistry, evolvedTemplateId, parseEvolved, squadProblem } from './cards.ts';
import { computeCsChemistry, findCoach, lineupTeamwork } from './chemistry.ts';
import type { ChemistryContext } from './chemistry.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { evolutionLevel } from './evolution.ts';
import type { UtEvolutions } from './evolution.ts';
import type { OnlineClub, OnlineMatchResult, OnlineOpponent } from './protocol.ts';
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

/** Química de CS e cartas Em Chamas entram na força. O prefixo separa as duas cópias quando os dois lados usam a mesma carta. */
export function utLineup(squad: UtCard[], prefix: string, context: LineupContext = {}): LineupUnit[] {
  const { boost } = computeCsChemistry(squad, context);
  return squad.map((c) => ({
    id: `${prefix}-${c.id}`, nick: c.nick, role: c.role, skill: c.overall + boost + fireBoostOf(c, context.week),
    ...(c.playStyles?.length ? { playStyles: c.playStyles } : {}),
  }));
}

/** Troca, flash e clutch dos dois quintetos, para createLiveMatchFromLineups. Um lado nunca joga com bônus que o outro não teria. */
export const utTeamwork = (
  mapId: MapId, user: UtCard[], rival: UtCard[], userContext: ChemistryContext = {}, rivalContext: ChemistryContext = {},
): { teamwork: TeamworkBonus; rivalTeamwork: TeamworkBonus } => ({
  teamwork: lineupTeamwork(user, userContext, mapId), rivalTeamwork: lineupTeamwork(rival, rivalContext, mapId),
});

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

export const isBuyType = (v: unknown): v is BuyType => v === 'FULL' || v === 'FORCE' || v === 'ECO';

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

export interface SeatSecrets {
  /** Plano do próprio jogador neste round. */
  planId: string | null;
  /** Falas do IGL que só ele ouve. */
  comms: LiveComm[];
}

const hideEnemy = (u: LiveUnit): LiveUnit => ({ ...u, route: [], hasC4: false, utilities: [] });

/** As chamadas dele neste round. Quantos esperavam e quem caiu na isca só o rival sabe, até o round acabar. */
const ownCalls = (view: LiveMatchState) => view.calls?.filter((c) => c.round === view.round && c.side === view.userSide)
  .map((c) => (view.roundPhase === 'ended' ? c : { ...c, foesThen: 0, foesThere: null, testedAt: null, fooled: [], noticedAt: null }));

/**
 * O que um jogador pode saber. Recebe a partida já na perspectiva dele e apaga plano, rota, C4, chamadas e comunicação do
 * rival, além do estado do sorteio, que permitiria prever o round.
 */
export function redactMatch(view: LiveMatchState, secrets: SeatSecrets): LiveMatchState {
  const attacking = view.userSide === 'TR';
  const plan = findPlan(view.mapId, secrets.planId);
  const planted = view.c4State !== 'carried';
  return {
    ...view, rngState: 0,
    // A hora e a zona em que cada lado pretende brigar são segredo dos dois.
    braveAtSec: undefined, firstZone: undefined, firstFightSought: undefined, openerId: undefined, shuffleInSec: undefined, trSaving: attacking ? view.trSaving : undefined, ctHunting: attacking ? undefined : view.ctHunting, replayBuffer: [], highlights: [],
    units: view.units.map((u, i) => (i < 5 ? u : hideEnemy(u))),
    activePlanId: plan?.id ?? null, activeCalloutLabel: plan?.name ?? null, tacticalBonus: plan?.winProbBonus ?? 0,
    roundPlanId: attacking ? view.roundPlanId : '',
    ctSetupLabel: attacking ? null : view.ctSetupLabel ?? null, trStratLabel: attacking ? view.trStratLabel ?? null : null,
    targetSite: attacking || planted ? view.c4Site ?? view.targetSite : 'A',
    executeAtClockSec: attacking ? view.executeAtClockSec : 0, retakeAtC4Sec: attacking ? null : view.retakeAtC4Sec,
    ctRotated: attacking ? false : view.ctRotated, plantProgressSec: attacking ? view.plantProgressSec : 0,
    quickCall: view.quickCall?.side === view.userSide ? view.quickCall : null,
    calls: ownCalls(view), hushed: attacking ? view.hushed : undefined, trShape: attacking ? view.trShape : undefined,
    noticedClockSec: undefined, baitInSec: undefined, sim: undefined,
    liveComms: [...secrets.comms, ...view.liveComms.filter((c) => c.speaker !== 'IGL')]
      .sort((a, b) => b.round - a.round).slice(0, 14),
    // Vai cinco vezes por segundo: a tela mostra só os últimos abates.
    killFeed: view.killFeed.slice(0, 10),
  };
}

// ─── Resultado ───────────────────────────────────────────────────────────────

const ELO_K = 32;

export function eloDelta(mine: number, theirs: number, won: boolean): number {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400));
  const delta = Math.round(ELO_K * (Number(won) - expected));
  // Vencer sempre soma e perder sempre custa, por menor que seja.
  return won ? Math.max(1, delta) : Math.min(-1, delta);
}

/** Resultado para quem é o USER de view. forfeit: alguém abandonou, e o placar é o do momento. */
export function buildOnlineResult(
  matchId: string, view: LiveMatchState | null, won: boolean, me: OnlineOpponent, opponent: OnlineOpponent, forfeit: boolean,
): OnlineMatchResult {
  const scoreYou = view ? getUserScore(view) : 0;
  return {
    matchId, won, forfeit, mapId: view?.mapId ?? null, scoreYou, scoreOpponent: view ? getOpponentScore(view) : 0, opponent,
    eloDelta: eloDelta(me.elo, opponent.elo, won),
    // Desistir não paga nada; perder jogando paga por round vencido.
    coins: won ? 3500 : forfeit ? 0 : 900 + scoreYou * 90, points: won ? 30 : -12,
    summary: view && !forfeit ? computeHltvPostMatchSummary(view) : null, highlights: view?.highlights ?? [],
  };
}
