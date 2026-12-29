// Squad Battles no servidor: sessão da partida assistida, simulação rápida e o pagamento das duas.
//
// Nível de autoridade:
// - Simulação rápida: TOTAL. Quinteto, adversário e dificuldade saem do Postgres, a semente é sorteada aqui, a engine roda aqui e
//   o cliente só escolhe adversário, dificuldade e mapa. A resposta só sai depois de gravada.
// - Partida assistida: PARCIAL, com limite estatístico. O navegador joga a partida e manda o resumo round a round. O servidor
//   confere se ele é possível (src/v3/engine/ut/battleReport.ts), com sessão de uso único, tempo mínimo proporcional aos rounds,
//   quinteto, mapa e dificuldade travados na abertura e teto diário. Também calcula a chance real do confronto na abertura e
//   audita a sequência da conta contra o teto de quem joga perfeito (src/v3/engine/ut/battleAudit.ts): passou dele, a conta só
//   volta a abrir partida assistida depois de jogar simulações rápidas.
//   Ainda depende do cliente: quem ganhou esta partida. Um resultado inventado passa enquanto a sequência couber no teto.
import { randomUUID } from 'node:crypto';
import { PLAYER_ROLES } from '../src/v3/data/realTeams.ts';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import type { LiveMatchState, MapId } from '../src/v3/types.ts';
import { roundsToWin } from '../src/v3/engine/overtime.ts';
import { reportProblem } from '../src/v3/engine/ut/battleReport.ts';
import type { BattleReport } from '../src/v3/engine/ut/battleReport.ts';
import { auditQuick, auditWatched } from '../src/v3/engine/ut/battleAudit.ts';
import type { BattleAudit } from '../src/v3/engine/ut/battleAudit.ts';
import { recordEvoMatchProgress } from '../src/v3/engine/ut/cardEvo.ts';
import type { EvoUpgrade } from '../src/v3/engine/ut/cardEvo.ts';
import { addPairGames } from '../src/v3/engine/ut/chemistry.ts';
import { chemistryContext, getActiveSquad } from '../src/v3/engine/ut/club.ts';
import {
  addSquadBattlePoints, createFeaturedMatch, enterBattles, enterBattlesWeek, FEATURED_DIFFICULTIES, featuredPay, featuredPoints, featuredRival, getFeaturedSquads, getSquadBattlesWeek,
} from '../src/v3/engine/ut/featuredBattles.ts';
import { benchOf, runUtMatch, utChance } from '../src/v3/engine/ut/matchFlow.ts';
import { recordObjectiveMatch } from '../src/v3/engine/ut/objectives.ts';
import { linesOfMatch, momentOf } from '../src/v3/engine/ut/performance.ts';
import type { UtMatchLine, UtMoment } from '../src/v3/engine/ut/performance.ts';
import { addSeasonPassXp } from '../src/v3/engine/ut/seasonPass.ts';
import { totwBattle, weekOf } from '../src/v3/engine/ut/totw.ts';
import type { UtMatchRecord, UtState } from '../src/v3/engine/ut/types.ts';
import { battleRival, createSquadBattleMatch, refreshSquadBattles, SQUAD_BATTLE_LEVELS, squadBattleCoins } from '../src/v3/engine/ut/utEngine.ts';
import { getOpponentScore, getUserScore } from '../src/v3/engine/liveMatch.ts';

/** Partidas pagas por dia, assistidas e simuladas juntas. */
export const SB_DAILY_CAP = 16;
/** Intervalo entre duas partidas assistidas. A simulada não tem: ela nasce no servidor. */
export const SB_COOLDOWN_MS = 20_000;
/** Tempo mínimo entre a abertura da sessão e o placar: por partida e por round. Pular até o fim é permitido; o registro é que espera. */
export const SB_MIN_MATCH_MS = 10_000;
export const SB_MIN_ROUND_MS = 1_000;
/** Depois disto a sessão não vale mais: o cliente abre outra, se o adversário ainda estiver por jogar. */
export const SB_SESSION_MS = 3 * 3_600_000;
/** Resultados guardados inteiros. Repetir um pedido devolve o resultado dele em vez de pagar de novo. */
const RECEIPTS = 6;

export interface SbSession {
  token: string;
  battleId: string;
  isFeatured: boolean;
  isTotw: boolean;
  difficulty?: string;
  mapId: string;
  startedAt: number;
  /** Os cinco titulares na abertura. */
  squad?: string[];
  /** Chance de vitória deste confronto, 0..1, calculada aqui na abertura. */
  chance?: number | null;
}

export interface SbDailyCount { day: string; count: number; lastAt: number }

/** O resultado de uma partida paga, como a tela mostra. */
export interface SbResult { record: UtMatchRecord; lines: UtMatchLine[]; upgrades: EvoUpgrade[]; moment: UtMoment | null }
export interface SbReceipt extends SbResult { key: string }

/** O que o Squad Battles guarda em economy_state. */
export interface SbLedger { sbDailyCount?: SbDailyCount; activeSbSession?: SbSession | null; sbReceipts?: SbReceipt[]; sbAudit?: BattleAudit }

interface Refusal { ok: false; code: string; message: string; retryInMs?: number }
interface Paid { ok: true; state: UtState; message: string; coinsAwarded: number; result: SbResult; ledger: SbLedger }

const refuse = (code: string, message: string, retryInMs?: number): Refusal => ({ ok: false, code, message, ...(retryInMs ? { retryInMs } : {}) });
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const playedToday = ({ sbDailyCount }: SbLedger, now: number) => (sbDailyCount?.day === dayOf(now) ? sbDailyCount.count : 0);
const overCap = (ledger: SbLedger, now: number): Refusal | null =>
  (playedToday(ledger, now) >= SB_DAILY_CAP ? refuse('SB_DAILY_CAP', `Limite diário de ${SB_DAILY_CAP} partidas de Squad Battles atingido.`) : null);
const activeIds = (state: UtState) => PLAYER_ROLES.map((r) => state.activeSquad[r]).filter((id): id is string => !!id);

/** Chave de uma simulação rápida, sorteada pelo cliente uma vez por clique. */
export const quickKey = (requestId: unknown): string | null => (typeof requestId === 'string' && /^[\w-]{16,64}$/.test(requestId) ? `q:${requestId}` : null);
const sessionKey = (token: string) => `s:${token}`;
export const receiptOf = ({ sbReceipts }: SbLedger, key: string): SbReceipt | undefined => sbReceipts?.find((r) => r.key === key);

type Battle = Pick<SbSession, 'battleId' | 'isFeatured' | 'isTotw' | 'difficulty'>;

/** A partida pedida existe, ainda vale e é de um dos três tipos? Devolve-a com a dificuldade que o servidor conhece. */
function findBattle(state: UtState, payload: Record<string, unknown>, now: number): { ok: true; battle: Battle; mapId: MapId } | Refusal {
  const battleId = String(payload.battleId ?? '');
  const mapId = String(payload.mapId ?? '') as MapId;
  if (!MAP_IDS.includes(mapId)) return refuse('BAD_MAP', 'Mapa fora do Squad Battles.');
  if (payload.isFeatured) {
    const featured = getFeaturedSquads(state, now).find((f) => f.id === battleId);
    const difficulty = FEATURED_DIFFICULTIES.find((d) => d.id === payload.difficulty);
    if (!featured || !difficulty) return refuse('BAD_BATTLE', 'Elenco em destaque ou dificuldade inválida.');
    if (featured.played) return refuse('ALREADY_PLAYED', 'Este elenco em destaque já foi jogado nesta rotação.');
    return { ok: true, mapId, battle: { battleId, isFeatured: true, isTotw: false, difficulty: difficulty.id } };
  }
  if (battleId.startsWith('totw-')) {
    const week = weekOf(now);
    if (battleId !== `totw-${week}`) return refuse('BAD_BATTLE', 'Este desafio é de outra semana.');
    if (state.totwPaid?.includes(week)) return refuse('ALREADY_PLAYED', 'O desafio da Seleção da Semana já foi registrado nesta semana.');
    return { ok: true, mapId, battle: { battleId, isFeatured: false, isTotw: true } };
  }
  const listed = state.squadBattles.find((b) => b.id === battleId);
  if (!listed) return refuse('BAD_BATTLE', 'Partida de Squad Battles não encontrada.');
  if (listed.result) return refuse('ALREADY_PLAYED', 'Esta partida de Squad Battles já foi jogada.');
  return { ok: true, mapId, battle: { battleId, isFeatured: false, isTotw: false, difficulty: listed.difficulty } };
}

/** A chance do quinteto contra este adversário, com a mesma conta que a tela mostra antes do clique. */
function battleChance(state: UtState, { battleId, isFeatured, isTotw, difficulty }: Battle, mapId: MapId, now: number): number | null {
  const featured = isFeatured ? getFeaturedSquads(state, now).find((f) => f.id === battleId) : undefined;
  const listed = isTotw ? totwBattle(battleId.slice(5)) : state.squadBattles.find((b) => b.id === battleId);
  const rival = featured ? featuredRival(featured, FEATURED_DIFFICULTIES.find((d) => d.id === difficulty)!.level) : listed && battleRival(listed);
  return rival ? utChance({ mapId, squad: getActiveSquad(state), context: chemistryContext(state), rival, now }) : null;
}

/** Abre a sessão de uma partida assistida. Pedir de novo a mesma partida devolve a sessão que já está aberta. */
export function startBattleSession(state: UtState, ledger: SbLedger, payload: Record<string, unknown>, now: number): { ok: true; session: SbSession } | Refusal {
  const found = overCap(ledger, now) ?? findBattle(state, payload, now);
  if (!found.ok) return found;
  const left = ledger.sbAudit?.left;
  if (left) return refuse('SB_REVIEW', `Suas vitórias assistidas passaram do que seus elencos costumam conseguir. Jogue ${left} ${left > 1 ? 'simulações rápidas' : 'simulação rápida'} para voltar a assistir.`);
  const squad = activeIds(state);
  if (squad.length !== 5) return refuse('BAD_SQUAD', 'Complete o quinteto com 5 cartas.');
  const { battle, mapId } = found, open = ledger.activeSbSession;
  const same = open && now - open.startedAt < SB_SESSION_MS && open.battleId === battle.battleId && open.isFeatured === battle.isFeatured && open.difficulty === battle.difficulty
    && open.mapId === mapId && open.squad?.join() === squad.join();
  return { ok: true, session: same ? open : { ...battle, mapId, token: randomUUID(), startedAt: now, squad, chance: battleChance(state, battle, mapId, now) } };
}

/** Paga uma partida uma vez: moedas, liga, EVO, objetivos, passe e entrosamento. A mesma conta para a assistida, a simulada e a simulação de economia. */
export function pay(
  state: UtState, ledger: SbLedger, key: string, { battleId, isFeatured, isTotw, difficulty }: Battle,
  out: { id: string; mapId: MapId; scoreUser: number; scoreOpponent: number; lines: UtMatchLine[]; moment?: UtMoment | null; bench?: UtMatchRecord['bench'] },
  now: number, rotationAt = now,
): Paid | Refusal {
  const { scoreUser, scoreOpponent, mapId, lines } = out, won = scoreUser > scoreOpponent;
  const score = { wins: state.record.wins + Number(won), losses: state.record.losses + Number(!won) };
  let coins: number, opponentName: string, next: UtState, message: string;
  if (isFeatured) {
    const w = getSquadBattlesWeek(state, rotationAt);
    // A semana em que a partida começou já foi paga e trocada: mexer nela pagaria a liga de novo e apagaria a atual.
    if (state.featuredBattles && state.featuredBattles.week !== w.week) return refuse('SB_EXPIRED', 'A semana desta partida já fechou.');
    const featured = getFeaturedSquads(state, rotationAt).find((f) => f.id === battleId);
    const info = FEATURED_DIFFICULTIES.find((d) => d.id === difficulty);
    if (!featured || !info) return refuse('BAD_BATTLE', 'Este elenco em destaque saiu da rotação.');
    if (featured.played) return refuse('ALREADY_PLAYED', 'Este elenco em destaque já foi jogado nesta rotação.');
    coins = won ? featuredPay(info.multiplier).coins : Math.round(500 * info.multiplier);
    const points = featuredPoints(won, scoreUser, scoreOpponent, info.multiplier);
    opponentName = featured.name;
    // Com os quatro jogados, a rotação seguinte já entra: a Casa e Jogar oferecem um elenco dela na mesma hora.
    next = enterBattles(enterBattlesWeek({
      ...state, featuredBattles: {
        ...w, points: w.points + points, wins: w.wins + Number(won), losses: w.losses + Number(!won), played: { ...w.played, [battleId]: { difficulty: info.id, won, points } },
      },
    }, now), now);
    message = `Squad Battles registrado: +${coins.toLocaleString('pt-BR')} moedas e +${points.toLocaleString('pt-BR')} pts.`;
  } else if (isTotw) {
    const week = battleId.slice(5), battle = totwBattle(week);
    if (state.totwPaid?.includes(week)) return refuse('ALREADY_PLAYED', 'O desafio da Seleção da Semana já foi registrado nesta semana.');
    coins = squadBattleCoins(battle.rewardCoins, won, scoreUser);
    opponentName = battle.clubName;
    next = { ...enterBattlesWeek(state, now), totwPaid: [week, ...(state.totwPaid ?? [])].slice(0, 12) };
    message = `Desafio TOTW registrado: +${coins.toLocaleString('pt-BR')} moedas.`;
  } else {
    const battle = state.squadBattles.find((b) => b.id === battleId);
    // A dificuldade que paga é a da abertura: subir a do adversário depois de ganhar não aumenta o prêmio.
    const level = SQUAD_BATTLE_LEVELS.find((l) => l.difficulty === (difficulty ?? battle?.difficulty));
    if (!battle || !level) return refuse('BAD_BATTLE', 'Partida de Squad Battles não encontrada.');
    if (battle.result) return refuse('ALREADY_PLAYED', 'Esta partida de Squad Battles já foi jogada.');
    coins = squadBattleCoins(level.coins, won, scoreUser);
    opponentName = battle.clubName;
    const ranked = addSquadBattlePoints({
      ...state, squadBattles: state.squadBattles.map((b) => (b === battle ? { ...b, result: won ? 'V' : 'D' } : b)),
    }, featuredPoints(won, scoreUser, scoreOpponent, level.multiplier), won, now);
    next = ranked.squadBattles.every((b) => b.result) ? refreshSquadBattles(ranked) : ranked;
    message = `Squad Battles registrado: +${coins.toLocaleString('pt-BR')} moedas.`;
  }
  next = { ...next, utCoins: next.utCoins + coins, record: score, pairGames: addPairGames(next.pairGames, getActiveSquad(state)) };
  const evo = recordEvoMatchProgress(next, { matchId: out.id, mapId, won, lines });
  next = addSeasonPassXp(recordObjectiveMatch(evo.state, 'SQUAD_BATTLE', won, now), won ? 120 : 60, now);

  const result: SbResult = {
    record: {
      id: out.id, mode: 'SQUAD_BATTLE', opponentName, mapId, scoreUser, scoreOpponent, result: won ? 'V' : 'D', coins, points: 0, eloDelta: 0, forfeit: false,
      ...(out.bench ? { bench: out.bench } : {}),
    },
    lines, upgrades: evo.upgrades, moment: out.moment ?? null,
  };
  return {
    ok: true, state: next, message, coinsAwarded: coins, result,
    ledger: {
      sbDailyCount: { day: dayOf(now), count: playedToday(ledger, now) + 1, lastAt: ledger.sbDailyCount?.lastAt ?? 0 },
      sbReceipts: [{ key, ...result }, ...(ledger.sbReceipts ?? [])].slice(0, RECEIPTS),
    },
  };
}

/** O recibo de uma partida assistida que já foi paga com esta sessão. */
export const recordedWith = (ledger: SbLedger, token: unknown): SbReceipt | undefined =>
  (typeof token === 'string' && token ? receiptOf(ledger, sessionKey(token.trim())) : undefined);

/** Registra o placar de uma partida assistida. A sessão é de uso único e sai no mesmo UPDATE do pagamento. */
export function recordWatchedBattle(state: UtState, ledger: SbLedger, payload: Record<string, unknown>, now: number): Paid | Refusal {
  const capped = overCap(ledger, now);
  if (capped) return capped;
  const session = ledger.activeSbSession, token = typeof payload.sessionToken === 'string' ? payload.sessionToken.trim() : '';
  if (!token || !session || session.token !== token || now - session.startedAt >= SB_SESSION_MS) return refuse('SB_NO_SESSION', 'Sessão de Squad Battles inválida, vencida ou já usada. Inicie a partida novamente.');
  if (session.battleId !== String(payload.battleId ?? '')) return refuse('SB_SESSION_MISMATCH', 'A sessão de Squad Battles não corresponde a esta partida.');

  const scoreUser = Number(payload.scoreUser), scoreOpponent = Number(payload.scoreOpponent);
  if (![scoreUser, scoreOpponent].every((n) => Number.isInteger(n) && n >= 0 && n <= 99) || scoreUser === scoreOpponent
    || Math.max(scoreUser, scoreOpponent) !== roundsToWin(scoreUser, scoreOpponent)) {
    return refuse('BAD_SCORE', 'Placar incompatível com as regras MR12/prorrogação do CS2.');
  }
  const squad = session.squad ?? activeIds(state);
  const problem = reportProblem(payload.report, scoreUser, scoreOpponent, squad);
  if (problem) return refuse('BAD_REPORT', `Resumo da partida recusado. ${problem}`);

  const early = session.startedAt + Math.max(SB_MIN_MATCH_MS, (scoreUser + scoreOpponent) * SB_MIN_ROUND_MS) - now;
  if (early > 0) return refuse('SB_TOO_FAST', 'Tempo mínimo de partida não atingido para validar Squad Battles.', early);
  const resting = (ledger.sbDailyCount?.lastAt ?? 0) + SB_COOLDOWN_MS - now;
  if (resting > 0) return refuse('SB_COOLDOWN', 'Aguarde alguns segundos antes de registrar outra partida de Squad Battles.', resting);

  // Só o que foi conferido entra na conta, com os campos conhecidos.
  const lines = (payload.report as BattleReport).lines.map(({ cardId, kills, entryKills, clutches, flashAssists, headshots, awpKills }): UtMatchLine =>
    ({ cardId, kills, entryKills, clutches, flashAssists, headshots, awpKills }));
  // Partida que atravessou a virada da semana vale na rotação em que começou.
  const paid = pay(state, ledger, sessionKey(token), session, { id: `sb-${token}`, mapId: session.mapId as MapId, scoreUser, scoreOpponent, lines }, now, session.startedAt);
  if (!paid.ok) return paid;
  return {
    ...paid,
    ledger: {
      ...paid.ledger, sbDailyCount: { ...paid.ledger.sbDailyCount!, lastAt: now }, activeSbSession: null,
      sbAudit: auditWatched(ledger.sbAudit, session.chance, scoreUser > scoreOpponent),
    },
  };
}

/**
 * Simulação rápida: joga a partida aqui, com a mesma engine, e já devolve o clube pago. A semente é sorteada na hora: ninguém
 * calcula antes em que mapa ganharia, e o resultado só aparece depois de gravado.
 */
export async function quickBattle(state: UtState, ledger: SbLedger, key: string, payload: Record<string, unknown>, now: number): Promise<Paid | Refusal> {
  const found = overCap(ledger, now) ?? findBattle(state, payload, now);
  if (!found.ok) return found;
  const { battle, mapId } = found;
  const drawn: UtState = { ...state, seed: Number.parseInt(randomUUID().slice(0, 8), 16) };
  const match: LiveMatchState | null = battle.isFeatured
    ? createFeaturedMatch(drawn, battle.battleId, FEATURED_DIFFICULTIES.find((d) => d.id === battle.difficulty)!.id, mapId, now)
    : createSquadBattleMatch(drawn, battle.battleId, mapId, now);
  if (!match) return refuse('BAD_SQUAD', 'Complete o quinteto com 5 cartas.');
  // Só esta ação lê as fichas dos mapas do disco: se elas faltarem no deploy, o resto do clube continua de pé.
  const { MAP_METAS } = await import('./ut-maps.ts');
  const played = runUtMatch(match, MAP_METAS.get(mapId)!);
  const paid = pay(state, ledger, key, battle, {
    id: played.id, mapId, scoreUser: getUserScore(played), scoreOpponent: getOpponentScore(played), lines: linesOfMatch(played), moment: momentOf(played), ...benchOf(played),
  }, now);
  return paid.ok && ledger.sbAudit ? { ...paid, ledger: { ...paid.ledger, sbAudit: auditQuick(ledger.sbAudit) } } : paid;
}
