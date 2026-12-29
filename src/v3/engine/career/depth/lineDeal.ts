// A proposta pela line inteira de outro clube: primeiro o clube, depois a conversa de contrato com cada jogador, e o que acontece com quem já estava aqui.
// O outro lado usa os mesmos limites, jeitos e memória da mesa de um jogador (table.ts, valuation.ts).
import { marketBuyoutK, marketSalaryK, PLAYER_ROLES, regionOfNation, worthK } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { homeRegion } from '../../../data/tournaments.ts';
import { clamp } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { noteBoard } from '../board.ts';
import { absDay, getDiary, isPending, onCooldown, openDecision, setCooldown } from '../diary.ts';
import { transferAskK, transferBlocker } from '../market.ts';
import {
  absWeek, benchOf, book, clubById, ensureFiveStarters, getUserClub, hiredStaffLevel, isBuilding, MAX_ROSTER, mean, noteChemistry, rngFor, startersOf, syncFinances, toFreeAgent, updateClub, updateUserPlayers,
} from '../shared.ts';
import { syncRebuild } from '../rebuild/rebuild.ts';
import { ownersCapK, ownersPull } from '../rebuild/will.ts';
import { dropGoneStories } from '../story/story.ts';
import type { FmCareerState, StaffMember } from '../types.ts';
import { forgetPlayer, interestedClubs, moveToRival, NO_CLAUSES, paySellOn, setClauses } from './deals.ts';
import { lineWord, tellLine, tellLineOffer } from './lineStory.ts';
import { startingChemistry } from './teamBond.ts';
import { getPairChemistry, makePlayerPromise, nativeLanguageOf, pairKey } from './lockerRoom.ts';
import { CLASSIC_HEAT, rivalryHeat, shiftRivalry } from './press.ts';
import { getPlayerKnowledge } from './scouting.ts';
import { severanceK } from './selling.ts';
import { breakStay } from './squadCalls.ts';
import { attributesForLevel, rollStaffCandidates, staffSalaryK } from './staffPool.ts';
import { findPlayer, getDepth, hash01, inTalks, pct, withDepth } from './state.ts';
import { CONTRACT_TERMS, creditLeftK, heatOf, leverWorth, NO_CLUB_TERMS, openTables, promiseOptions, salaryRange, TABLE_ROUNDS } from './table.ts';
import { rumorFor, setMove } from './transfers.ts';
import type {
  DealTemper, LineDeal, LineReason, LineReasonCode, LineSeat, LineTerms, LineTurn, MemoryCode, PlayerTerms, SquadFate, TableHeat,
} from './types.ts';
import {
  dealMemoryOf, fieldDeltaPp, getPlayerWill, isInCrisis, limitRange, onLosingRun, payrollOf, playerLimitK, playerTemper, remember, saleCapK, saleValueK, WILL_REFUSES,
} from './valuation.ts';
import type { WillCode } from './valuation.ts';
import { getMarketWindow, majorLock, deskLock } from './window.ts';
import type { DeskLock } from './window.ts';

/** Com quatro o time joga; o núcleo são três, e aí os três precisam vir. */
export const LINE_MIN = 4;
export const CORE = 3;
export const neededOf = (ids: readonly string[]) => (ids.length >= LINE_MIN ? LINE_MIN : CORE);
/** Em quantos meses as parcelas do pacote caem. */
export const LINE_MONTHS = 6;
/** Uma line por temporada: a diretoria não troca o time inteiro duas vezes. */
const LINE_GAP_DAYS = 26 * 7;
const COOL_DAYS = 56;
const CLUB_DAYS = 4;
const SEAT_DAYS = 7;
const DEALS_KEPT = 6;
const QUICK_SALE = 0.75;
const OUT_MORALE = -10;
const LEFT_MORALE = -3;
/** Sem cinco para comparar, o nível que já anima a torcida. */
const FIRST_NAME = 74;

export const NO_LINE_TERMS: LineTerms = { cashK: 0, laterK: 0, swapIds: [], coach: false };
const roundUp = (k: number) => (k < 20 ? Math.ceil(k * 2) / 2 : k < 100 ? Math.ceil(k) : Math.ceil(k / 5) * 5);

export const lineDeals = (state: FmCareerState): LineDeal[] => getDepth(state).lineDeals ?? [];
export const findLineDeal = (state: FmCareerState, id: string) => lineDeals(state).find((d) => d.id === id);
export const openLineDeal = (state: FmCareerState) => lineDeals(state).find((d) => d.status === 'ABERTA');
const save = (state: FmCareerState, deal: LineDeal): FmCareerState => withDepth(state, { lineDeals: lineDeals(state).map((d) => (d.id === deal.id ? deal : d)) });
const add = (state: FmCareerState, deal: LineDeal): FmCareerState => withDepth(state, { lineDeals: [deal, ...lineDeals(state)].slice(0, DEALS_KEPT) });
const say = (state: FmCareerState, deal: LineDeal, turn: Omit<LineTurn, 'at'>): LineDeal => ({ ...deal, turns: [...deal.turns, { at: absDay(state), ...turn }] });
const sum = (values: number[]) => values.reduce((s, v) => s + v, 0);

/** Os cinco, na ordem das funções. */
export const lineOf = (club: RealClub): RealPlayer[] => startersOf(club).sort((a, b) => PLAYER_ROLES.indexOf(a.role) - PLAYER_ROLES.indexOf(b.role) || (a.id < b.id ? -1 : 1));
const packOf = (state: FmCareerState, deal: Pick<LineDeal, 'clubId' | 'playerIds'>): RealPlayer[] =>
  deal.playerIds.flatMap((id) => clubById(state, deal.clubId)?.players.find((p) => p.id === id) ?? []);

/** Campeonato no meio, de um lado ou do outro: a conversa espera e o prazo não corre. */
export const lineLock = (state: FmCareerState, { clubId, playerIds }: Pick<LineDeal, 'clubId' | 'playerIds'>): DeskLock | null =>
  deskLock(state) ?? deskLock(state, clubId) ?? playerIds.map((id) => majorLock(state, clubById(state, clubId)?.players.find((p) => p.id === id))).find(Boolean) ?? null;

// ─── O preço do pacote ───────────────────────────────────────────────────────

/** O jeito de quem fala pelo clube quando o assunto é o time todo. */
export function lineTemper(club: RealClub): DealTemper {
  if (isInCrisis(club)) return 'APRESSADO';
  if (club.vrsRank <= 10) return 'DURO';
  const dice = hash01(`${club.id}-line`);
  return dice < 0.3 ? 'LEAL' : dice < 0.7 ? 'AMBICIOSO' : 'GANANCIOSO';
}

/** Por que o pacote sai mais barato ou mais caro que a soma dos cinco. */
export function lineReasons(state: FmCareerState, club: RealClub, ids: readonly string[], origin: LineDeal['origin'] = 'NOSSA'): LineReason[] {
  const reasons: LineReason[] = [];
  const put = (code: LineReasonCode, value: number, when: boolean) => { if (when) reasons.push({ code, pct: value }); };
  const five = startersOf(club);
  const crisis = isInCrisis(club);
  // Time pronto vale mais que os nomes separados: quem compra leva o entrosamento junto.
  put('QUIMICA', ids.length >= 5 ? 20 : ids.length >= LINE_MIN ? 15 : 8, true);
  put('CRISE', -10, origin === 'CRISE');
  put('RELAMPAGO', -12, origin === 'RELAMPAGO');
  put('CAIXA', -16, club.balanceK < payrollOf(club) * 3);
  put('FASE_RUIM', -6, onLosingRun(club));
  put('FASE_BOA', 8, club.form.slice(-5).filter((r) => r === 'V').length >= 4);
  put('CONTRATOS', -8, mean(five.map((p) => p.contractMonths)) <= 8);
  put('TOPO', 14, club.vrsRank <= 10);
  put('RIVALIDADE', 15, rivalryHeat(state, club.id) >= CLASSIC_HEAT);
  put('ORCAMENTO', -14, club.vrsRank > 20 && hash01(`${club.id}-${state.season}-orcamento`) < 0.18);
  put('REMONTAR', ids.length >= LINE_MIN ? 10 : 8, true);
  put('JANELA', crisis ? -6 : 12, origin !== 'RELAMPAGO' && getMarketWindow(state.week).phase === 'RETA_FINAL');
  const memory = dealMemoryOf(state, club.id)?.score ?? 0;
  if (memory) put(memory > 0 ? 'MEMORIA_BOA' : 'MEMORIA_RUIM', -Math.round(memory * 0.12), Math.abs(memory) >= 8);
  return reasons.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || (a.code < b.code ? -1 : 1));
}
/** Procurado por nós, o time pronto nunca sai pela soma. Só quem liga oferecendo aceita menos. */
const PRICE = { floor: 1.1, offered: 0.8, roof: 1.65 };
const factorOf = (reasons: readonly LineReason[], origin: LineDeal['origin']) =>
  clamp(1 + sum(reasons.map((r) => r.pct)) / 100, origin === 'CRISE' || origin === 'RELAMPAGO' ? PRICE.offered : PRICE.floor, PRICE.roof);

/** O assistente deles, quando é melhor que o nosso. O nome é inventado, como toda a comissão. */
export function lineCoach(state: FmCareerState, club: RealClub): StaffMember | null {
  const level = clamp(5 - Math.floor(club.vrsRank / 14), 1, 5);
  if (level <= hiredStaffLevel(state, 'ASSISTENTE_TATICO')) return null;
  return { role: 'ASSISTENTE_TATICO', name: rollStaffCandidates(`${club.id}-tecnico`, state.season)[0].name, level, salaryK: staffSalaryK(level), attributes: attributesForLevel('ASSISTENTE_TATICO', level) };
}
export const coachPriceK = (coach: StaffMember) => coach.level * 14;

export interface LineQuote { sumK: number; limitK: number; range: [low: number, high: number]; reasons: LineReason[]; parts: Record<string, number> }
/** O que o clube pede por estes jogadores juntos: a soma do preço de cada um, com o desconto ou o ágio do pacote. */
export function quoteLine(state: FmCareerState, club: RealClub, ids: readonly string[], origin: LineDeal['origin'] = 'NOSSA'): LineQuote {
  const pack = club.players.filter((p) => ids.includes(p.id));
  const parts = Object.fromEntries(pack.map((p) => [p.id, transferAskK(club, p)]));
  const reasons = lineReasons(state, club, ids, origin);
  const sumK = sum(Object.values(parts));
  const limitK = Math.max(5, Math.round(sumK * factorOf(reasons, origin)));
  return { sumK, limitK, reasons, parts, range: limitRange(limitK, mean(pack.map((p) => getPlayerKnowledge(state, p))), `${state.userClubId}-${club.id}-${state.season}-${ids.length}-line`) };
}

// ─── Quem lidera e quem só vai junto ─────────────────────────────────────────

export const captainOf = (players: readonly RealPlayer[]): RealPlayer | undefined => players.find((p) => p.role === 'IGL') ?? [...players].sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1))[0];

/** A dupla que se entende melhor. Nem todo time tem uma. */
function duoOf(state: FmCareerState, club: RealClub, pack: readonly RealPlayer[]): [string, string] | undefined {
  const captain = captainOf(lineOf(club));
  const rest = pack.filter((p) => p.id !== captain?.id);
  if (rest.length < 2 || hash01(`${club.id}-${state.season}-dupla`) > 0.62) return undefined;
  const [best] = rest.flatMap((a, i) => rest.slice(i + 1).map((b) => ({ a, b, value: getPairChemistry(state, a, b).affinity }))).sort((x, y) => y.value - x.value);
  return [best.a.id, best.b.id];
}

export type LineWillCode = WillCode | 'TIME_JUNTO' | 'CAPITAO_VAI' | 'CAPITAO_FICA' | 'MUDA_REGIAO' | 'DONOS';
export interface LineWill { score: number; reasons: { code: LineWillCode; delta: number; data?: Record<string, string | number> }[] }
type SeatFacts = Pick<LineDeal, 'clubId' | 'playerIds'> & { captainId?: string; seats?: readonly LineSeat[] };

const captainWord = (state: FmCareerState, deal: SeatFacts, playerId: string): 'VAI' | 'FICA' | null => {
  const captain = deal.captainId ?? captainOf(lineOf(clubById(state, deal.clubId)!))?.id;
  if (!captain || captain === playerId) return null;
  if (!deal.playerIds.includes(captain)) return 'FICA';
  const seat = deal.seats?.find((s) => s.playerId === captain);
  return seat?.status === 'TOPOU' ? 'VAI' : seat?.status === 'NAO' ? 'FICA' : null;
};

/** O que não pesa para quem chega com o time: a vaga já é dele, e clube sem elenco deixa de estar vazio. */
const MOOT = new Set<string>(['VAGA_ABERTA', 'DISPUTA_VAGA', 'SEM_TIME']);

/** A vontade de vir com os companheiros: a vaga já é dele, a língua vem junto e o capitão pesa. */
export function lineWill(state: FmCareerState, deal: SeatFacts, player: RealPlayer): LineWill {
  const club = clubById(state, deal.clubId)!;
  const pack = packOf(state, deal);
  const tongue = nativeLanguageOf(player.nationality);
  const together = pack.filter((p) => nativeLanguageOf(p.nationality) === tongue).length >= CORE;
  const reasons: LineWill['reasons'] = getPlayerWill(state, player).reasons.filter((r) =>
    !MOOT.has(r.code) && !(together && r.code === 'OUTRO_IDIOMA'));
  reasons.push({ code: 'TIME_JUNTO', delta: pack.length >= LINE_MIN ? 7 : 4, data: { count: pack.length - 1 } });
  const word = captainWord(state, deal, player.id);
  const captain = clubById(state, deal.clubId)!.players.find((p) => p.id === (deal.captainId ?? captainOf(lineOf(club))?.id))?.nick ?? '';
  if (word) reasons.push({ code: word === 'VAI' ? 'CAPITAO_VAI' : 'CAPITAO_FICA', delta: word === 'VAI' ? 9 : -9, data: { nick: captain } });
  if (club.region !== homeRegion(state)) reasons.push({ code: 'MUDA_REGIAO', delta: -5 });
  if (backed(state, deal)) reasons.push({ code: 'DONOS', delta: ownersPull(state) });
  return { score: clamp(50 + sum(reasons.map((r) => r.delta)), 0, 100), reasons: reasons.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || (a.code < b.code ? -1 : 1)) };
}

/** Org sem time que traz uma line inteira: os donos entram com parte do dinheiro. */
const backed = (state: FmCareerState, { playerIds }: Pick<LineDeal, 'playerIds'>): boolean => isBuilding(state) && playerIds.length >= LINE_MIN;
/** O máximo que os donos põem neste pacote. */
export const lineBackingK = (state: FmCareerState, deal: Pick<LineDeal, 'playerIds'>): number => (backed(state, deal) ? ownersCapK(state) : 0);
/** O que dá para pagar na assinatura: o caixa e o que os donos cobrem. */
export const linePurseK = (state: FmCareerState, deal: Pick<LineDeal, 'playerIds'>): number => Math.max(0, Math.floor(getUserClub(state).balanceK + lineBackingK(state, deal)));
/** Acima daqui no ranking, nem o time inteiro junto desce para uma org sem elenco. */
const OUT_OF_REACH = 10;

/** Não vem por dinheiro nenhum: a vontade é baixa demais, ou o clube está longe demais do topo para ele. */
export const wontCome = (state: FmCareerState, deal: SeatFacts, player: RealPlayer, will = lineWill(state, deal, player)): boolean =>
  will.score < WILL_REFUSES || (!backed(state, deal) || clubById(state, deal.clubId)!.vrsRank <= OUT_OF_REACH) && !!transferBlocker(state, clubById(state, deal.clubId)!, player, false);

const captainPull = (state: FmCareerState, deal: SeatFacts, id: string) => ({ VAI: 0.94, FICA: 1.08, NADA: 1 })[captainWord(state, deal, id) ?? 'NADA'];
function seatLimitK(state: FmCareerState, deal: SeatFacts, player: RealPlayer): number {
  return Math.max(1, playerLimitK(state, player, playerTemper(player), lineWill(state, deal, player) as { score: number; reasons: [] }) * captainPull(state, deal, player.id));
}
/** Faixa em que o salário dele deve fechar, com o que o olheiro sabe. */
export function seatRange(state: FmCareerState, deal: SeatFacts, player: RealPlayer): [low: number, high: number] {
  const [low, high] = salaryRange(state, player, lineWill(state, deal, player) as { score: number; reasons: [] });
  const pull = captainPull(state, deal, player.id);
  return [Math.max(1, Math.round(low * pull * 2) / 2), Math.max(1, Math.round(high * pull * 2) / 2)];
}
export const draftSeat = (state: FmCareerState, deal: SeatFacts, player: RealPlayer): PlayerTerms =>
  ({ salaryK: roundUp(mean(seatRange(state, deal, player))), signingK: 0, months: 24, releaseClauseK: 0, promise: null });

// ─── Posso? ──────────────────────────────────────────────────────────────────

export type LineBlocker =
  | 'PARTIDA' | 'CONGELADO' | 'CONFIANCA' | 'JA_COMPROU' | 'MESA_FECHADA' | 'CLUBE_EM_CAMPO' | 'TRAVA' | 'ESFRIOU' | 'OUTRA_ABERTA' | 'NA_MESA' | 'EMPRESTADO' | 'LONGE' | 'PACOTE';
/** Confiança abaixo da qual a diretoria não discute trocar o time. */
export const TRUST_FLOOR = 35;

/** O que impede qualquer proposta hoje, seja qual for o clube. */
export const lineGate = (state: FmCareerState): LineBlocker | null =>
  state.liveMatch ? 'PARTIDA' : state.boardroom.ultimatum ? 'CONGELADO' : openLineDeal(state) ? 'OUTRA_ABERTA' : onCooldown(state, 'line') ? 'JA_COMPROU'
    : state.board.confidence < TRUST_FLOOR ? 'CONFIANCA' : deskLock(state) ? 'MESA_FECHADA' : null;

/** O que impede a proposta a este clube. null = pode. */
export function lineBlocker(state: FmCareerState, clubId: string, ids?: readonly string[]): LineBlocker | null {
  const club = clubById(state, clubId);
  if (!club || clubId === state.userClubId) return 'PACOTE';
  const playerIds = [...(ids ?? lineOf(club).map((p) => p.id))];
  const pack = packOf(state, { clubId, playerIds });
  const gate = lineGate(state);
  if (gate && gate !== 'MESA_FECHADA') return gate;
  if (pack.length < CORE || pack.length > 5 || new Set(playerIds).size !== pack.length) return 'PACOTE';
  if (pack.some((p) => p.loan)) return 'EMPRESTADO';
  if (openTables(state).some((t) => playerIds.includes(t.playerId))) return 'NA_MESA';
  if (deskLock(state)) return 'MESA_FECHADA';
  if (deskLock(state, clubId)) return 'CLUBE_EM_CAMPO';
  if (lineLock(state, { clubId, playerIds })) return 'TRAVA';
  if (onCooldown(state, `line:${clubId}`)) return 'ESFRIOU';
  return pack.filter((p) => !wontCome(state, { clubId, playerIds }, p)).length < neededOf(playerIds) ? 'LONGE' : null;
}

// ─── O clube ─────────────────────────────────────────────────────────────────

function newDeal(state: FmCareerState, club: RealClub, ids: readonly string[], origin: LineDeal['origin'], days: number): LineDeal {
  const { limitK, parts, reasons } = quoteLine(state, club, ids, origin);
  const pack = club.players.filter((p) => ids.includes(p.id));
  const duo = duoOf(state, club, pack);
  return {
    id: `line-${club.id}-${absDay(state)}`, side: 'COMPRA', origin, clubId: club.id, clubName: club.name, playerIds: lineOf(club).filter((p) => ids.includes(p.id)).map((p) => p.id),
    parts, reasons, stage: 'CLUBE', status: 'ABERTA', temper: lineTemper(club), limitK, askK: roundUp(limitK * (1 + MARGIN[lineTemper(club)])),
    patience: origin === 'RELAMPAGO' ? 1 : TABLE_ROUNDS, round: 0, terms: NO_LINE_TERMS, counter: null, seats: [], captainId: captainOf(lineOf(club))!.id, ...(duo && { duo }), fates: {},
    openedDay: absDay(state), dueDay: absDay(state) + days, turns: [],
  };
}

/** Senta com o clube para falar destes jogadores, de três a cinco. */
export function openLine(state: FmCareerState, clubId: string, ids?: readonly string[]): FmCareerState {
  const club = clubById(state, clubId);
  if (!club || lineBlocker(state, clubId, ids)) return state;
  return add(state, newDeal(state, club, ids ?? lineOf(club).map((p) => p.id), 'NOSSA', CLUB_DAYS));
}

/** Quanto o que está na mesa vale para eles. Parcela e jogador valem menos que dinheiro hoje. */
export function lineWorth(state: FmCareerState, deal: LineDeal, terms: LineTerms): { cashK: number; laterK: number; swapsK: number; totalK: number } {
  const pack = packOf(state, deal);
  if (!pack.length) return { cashK: 0, laterK: 0, swapsK: 0, totalK: 0 };
  const laterK = leverWorth(state, pack[0], { ...NO_CLUB_TERMS, laterK: terms.laterK }, deal.temper).laterK;
  const mine = getUserClub(state).players;
  const swapsK = sum(terms.swapIds.map((id) => {
    const role = mine.find((p) => p.id === id)?.role;
    return leverWorth(state, pack.find((p) => p.role === role) ?? pack[0], { ...NO_CLUB_TERMS, swapId: id }, deal.temper).swapId;
  }));
  return { cashK: terms.cashK, laterK, swapsK, totalK: terms.cashK + laterK + swapsK };
}
const coachK = (state: FmCareerState, deal: LineDeal, terms: LineTerms) => {
  const coach = terms.coach ? lineCoach(state, clubById(state, deal.clubId)!) : null;
  return coach ? coachPriceK(coach) : 0;
};
const MARGIN: Record<DealTemper, number> = { DURO: 0.26, APRESSADO: 0.12, LEAL: 0.2, AMBICIOSO: 0.2, GANANCIOSO: 0.25 };
const YIELD: Record<DealTemper, number> = { DURO: 0.25, APRESSADO: 0.6, LEAL: 0.35, AMBICIOSO: 0.45, GANANCIOSO: 0.35 };

export type LineTermsProblem = 'NUMERO' | 'CAIXA' | 'CREDITO' | 'TROCA' | 'TECNICO' | 'ELENCO';
/** Limite das parcelas: a mesma parte do patrocínio que a mesa de um jogador libera por mês, no prazo do pacote. */
export const lineCreditK = (state: FmCareerState) => creditLeftK(state) * (LINE_MONTHS / 3);
export const swappable = (state: FmCareerState): RealPlayer[] => getUserClub(state).players.filter((p) => !p.loan && p.contractMonths > 0 && !majorLock(state, p));

export function lineTermsProblem(state: FmCareerState, deal: LineDeal, terms: LineTerms): LineTermsProblem | null {
  if (![terms.cashK, terms.laterK].every((v) => Number.isFinite(v) && v >= 0)) return 'NUMERO';
  const can = new Set(swappable(state).map((p) => p.id));
  if (new Set(terms.swapIds).size !== terms.swapIds.length || terms.swapIds.some((id) => !can.has(id))) return 'TROCA';
  if ((clubById(state, deal.clubId)?.players.length ?? 0) - deal.playerIds.length + terms.swapIds.length > MAX_ROSTER) return 'ELENCO';
  if (terms.coach && !lineCoach(state, clubById(state, deal.clubId)!)) return 'TECNICO';
  if (terms.cashK > linePurseK(state, deal)) return 'CAIXA';
  return terms.laterK > lineCreditK(state) ? 'CREDITO' : null;
}

const speaking = (state: FmCareerState, id: string, stage: LineDeal['stage'], side: LineDeal['side'] = 'COMPRA') => {
  const deal = findLineDeal(state, id);
  return deal?.status === 'ABERTA' && deal.stage === stage && deal.side === side && !state.liveMatch && !lineLock(state, deal) ? deal : undefined;
};

/** Como a proposta soa antes de mandar: com a faixa que se conhece, e não com o limite deles. */
export function forecastLine(state: FmCareerState, deal: LineDeal, terms: LineTerms): [low: TableHeat, high: TableHeat] {
  const club = clubById(state, deal.clubId)!;
  const [low, high] = quoteLine(state, club, deal.playerIds, deal.origin).range;
  const shift = deal.limitK / Math.max(1, quoteLine(state, club, deal.playerIds, deal.origin).limitK);
  const at = (limit: number) => heatOf(lineWorth(state, deal, terms).totalK / Math.max(1, limit * shift + coachK(state, deal, terms)));
  return [at(high), at(low)];
}

/** Os números com que a proposta abre: o que eles pediram, com o que passa do caixa indo para as parcelas. */
export function lineDraft(state: FmCareerState, deal: LineDeal): LineTerms {
  const { range } = quoteLine(state, clubById(state, deal.clubId)!, deal.playerIds, deal.origin);
  const base = deal.counter ?? (deal.round ? deal.terms : { ...NO_LINE_TERMS, cashK: roundUp(range[0]) });
  const cash = linePurseK(state, deal);
  if (base.cashK <= cash) return base;
  return { ...base, cashK: cash, laterK: Math.max(0, Math.floor(Math.min(lineCreditK(state), base.laterK + (base.cashK - cash) * 1.25))) };
}

const agreeClub = (state: FmCareerState, deal: LineDeal, terms: LineTerms): FmCareerState => save(state, {
  ...say(state, deal, { by: 'ELES', code: 'FECHOU', heat: 4, terms }), terms, counter: null, stage: 'JOGADORES', dueDay: absDay(state) + SEAT_DAYS,
  seats: packOf(state, deal).map((p): LineSeat => ({ playerId: p.id, nick: p.nick, status: 'FALTA', terms: null, counter: null, round: 0, code: 'ABERTURA' })),
});

/** Manda a proposta ao clube: topa no limite, contrapropõe acima dele e perde a paciência. */
export function sendLineTerms(state: FmCareerState, id: string, terms: LineTerms): FmCareerState {
  const deal = speaking(state, id, 'CLUBE');
  if (!deal || lineTermsProblem(state, deal, terms)) return state;
  const extraK = coachK(state, deal, terms);
  const { totalK } = lineWorth(state, deal, terms);
  const heat = heatOf(totalK / (deal.limitK + extraK));
  const spoken = { ...say(state, deal, { by: 'NOS', code: 'OFERTA', heat, terms }), terms, round: deal.round + 1, dueDay: Math.max(deal.dueDay, absDay(state) + (deal.origin === 'NOSSA' ? CLUB_DAYS : 0)) };
  if (heat === 4) return agreeClub(state, spoken, terms);
  const patience = deal.patience - (heat === 0 ? 2 : 1);
  if (patience <= 0) return closeLine(save(state, { ...spoken, patience: 0 }), id, 'ESFRIOU', heat === 0 ? 'OFENDEU' : 'SAIU');
  const askK = roundUp(deal.limitK + (deal.askK - deal.limitK) * (1 - YIELD[deal.temper]));
  const cashK = roundUp(Math.max(0, askK + extraK - (totalK - terms.cashK)));
  const counter = { ...terms, cashK };
  return save(state, say(state, { ...spoken, patience, askK, counter }, { by: 'ELES', code: patience === 1 ? 'ULTIMA' : 'CONTRA', heat, terms: counter }));
}

/** Fecha pelo que o clube pediu. */
export function acceptLineCounter(state: FmCareerState, id: string): FmCareerState {
  const deal = speaking(state, id, 'CLUBE');
  return deal?.counter && !lineTermsProblem(state, deal, deal.counter) ? agreeClub(state, deal, deal.counter) : state;
}

// ─── Cada jogador ────────────────────────────────────────────────────────────

const setSeat = (deal: LineDeal, playerId: string, change: Partial<LineSeat>): LineDeal => ({ ...deal, seats: deal.seats.map((s) => (s.playerId === playerId ? { ...s, ...change } : s)) });
const mateOf = ({ duo }: LineDeal, id: string) => (duo?.includes(id) ? duo.find((x) => x !== id) : undefined);

/** Um não. Quem só vinha junto cai também, e sem gente para jogar a conversa acaba. */
function refuse(state: FmCareerState, deal: LineDeal, playerId: string, code: LineSeat['code']): FmCareerState {
  let next = setSeat(deal, playerId, { status: 'NAO', counter: null, code });
  const mate = mateOf(deal, playerId);
  if (mate && next.seats.some((s) => s.playerId === mate && s.status !== 'NAO')) next = setSeat(next, mate, { status: 'NAO', counter: null, code: 'AMIGO' });
  const left = next.seats.filter((s) => s.status !== 'NAO').length;
  return left >= neededOf(deal.playerIds) ? save(state, next) : closeLine(save(state, next), deal.id, 'PERDIDA', 'DESISTIU');
}

export type SeatProblem = 'NUMERO' | 'PROMESSA' | 'PRAZO';
export function seatProblem(state: FmCareerState, player: RealPlayer, terms: PlayerTerms): SeatProblem | null {
  if (!Number.isFinite(terms.salaryK) || terms.salaryK < 1 || terms.signingK || terms.releaseClauseK) return 'NUMERO';
  if (!(CONTRACT_TERMS as readonly number[]).includes(terms.months)) return 'PRAZO';
  return terms.promise && !promiseOptions(state, player).includes(terms.promise) ? 'PROMESSA' : null;
}
const seatPack = (state: FmCareerState, player: RealPlayer, terms: PlayerTerms) => sum(Object.values(leverWorth(state, player, terms, playerTemper(player))));

/** A proposta de contrato a um dos jogadores. Três tentativas com cada um. */
export function sendSeatTerms(state: FmCareerState, id: string, playerId: string, terms: PlayerTerms): FmCareerState {
  const deal = speaking(state, id, 'JOGADORES');
  const seat = deal?.seats.find((s) => s.playerId === playerId && s.status === 'FALTA');
  const player = deal && packOf(state, deal).find((p) => p.id === playerId);
  if (!deal || !seat || !player || seatProblem(state, player, terms)) return state;
  if (wontCome(state, deal, player)) return refuse(state, deal, playerId, 'NAO_QUER');
  const limitK = seatLimitK(state, deal, player);
  const heat = heatOf(seatPack(state, player, terms) / limitK);
  const round = seat.round + 1;
  if (heat === 4) return save(state, setSeat(deal, playerId, { status: 'TOPOU', terms, counter: null, round, heat, code: 'TOPOU' }));
  if (round >= TABLE_ROUNDS || heat === 0 && round >= 2) return refuse(state, setSeat(deal, playerId, { terms, round, heat }), playerId, 'CANSOU');
  const temper = playerTemper(player);
  const askK = limitK * (1 + MARGIN[temper] * (1 - YIELD[temper]) ** round);
  const counter = { ...terms, salaryK: Math.max(1, roundUp(askK - (seatPack(state, player, terms) - terms.salaryK))) };
  return save(state, setSeat(deal, playerId, { terms, counter, round, heat, code: round === TABLE_ROUNDS - 1 ? 'FINAL' : 'PEDE' }));
}
export function acceptSeatCounter(state: FmCareerState, id: string, playerId: string): FmCareerState {
  const deal = speaking(state, id, 'JOGADORES');
  const seat = deal?.seats.find((s) => s.playerId === playerId && s.status === 'FALTA');
  return deal && seat?.counter ? save(state, setSeat(deal, playerId, { status: 'TOPOU', terms: seat.counter, counter: null, code: 'TOPOU' })) : state;
}
/** Deixa um de fora: o clube fica com ele e o preço cai na parte dele. */
export function dropSeat(state: FmCareerState, id: string, playerId: string): FmCareerState {
  const deal = speaking(state, id, 'JOGADORES');
  if (!deal?.seats.some((s) => s.playerId === playerId && s.status !== 'NAO') || !canDrop(deal, playerId)) return state;
  return refuse(state, deal, playerId, 'FORA');
}
export const canDrop = (deal: LineDeal, playerId: string): boolean => {
  const mate = mateOf(deal, playerId);
  const left = deal.seats.filter((s) => s.status !== 'NAO' && s.playerId !== playerId && s.playerId !== mate).length;
  return left >= neededOf(deal.playerIds);
};

// ─── O que muda aqui ─────────────────────────────────────────────────────────

/** O dinheiro do pacote com quem vem de fato: quem disse não sai da conta pela parte dele. */
export function lineBill(deal: LineDeal, ids: readonly string[]): { cashK: number; laterK: number } {
  const whole = sum(deal.playerIds.map((id) => deal.parts[id] ?? 0));
  const share = whole ? sum(ids.map((id) => deal.parts[id] ?? 0)) / whole : 0;
  return { cashK: Math.round(deal.terms.cashK * share), laterK: Math.round(deal.terms.laterK * share) };
}

const quickPriceK = (state: FmCareerState, p: RealPlayer) => Math.max(1, Math.round(Math.min(saleValueK(state, p), saleCapK(state, p)) * QUICK_SALE));

/** O destino de cada um dos nossos. Sem escolha, ficam os melhores que cabem e o resto vai à venda. */
export function fatesOf(state: FmCareerState, deal: LineDeal, coming: number): Record<string, SquadFate> {
  const mine = getUserClub(state).players.filter((p) => !deal.terms.swapIds.includes(p.id));
  const stuck = (p: RealPlayer) => !!p.loan || !!majorLock(state, p) || p.contractMonths <= 0;
  let room = MAX_ROSTER - coming - mine.filter((p) => stuck(p) || deal.fates[p.id] === 'FICA').length;
  const fates: Record<string, SquadFate> = {};
  for (const p of [...mine].sort((a, b) => b.overall + b.potential / 2 - a.overall - a.potential / 2 || (a.id < b.id ? -1 : 1))) {
    fates[p.id] = stuck(p) ? 'FICA' : deal.fates[p.id] ?? (room-- > 0 ? 'FICA' : 'VENDE');
  }
  return fates;
}
export function setFate(state: FmCareerState, id: string, playerId: string, fate: SquadFate): FmCareerState {
  const deal = findLineDeal(state, id);
  return deal?.status === 'ABERTA' && getUserClub(state).players.some((p) => p.id === playerId) ? save(state, { ...deal, fates: { ...deal.fates, [playerId]: fate } }) : state;
}

/** O que houve com cada um dos nossos: para onde foi e o dinheiro, positivo na venda e negativo na rescisão. */
export interface SquadExit { id: string; nick: string; how: 'VENDIDO' | 'RESCINDIDO' | 'TROCA'; to?: string; amountK: number }
export interface LineOutcome {
  came: RealPlayer[];
  exits: SquadExit[];
  benched: string[];
  cashK: number;
  laterK: number;
  monthK: number;
  /** O que os donos puseram para a conta fechar. */
  ownersK: number;
  balanceK: [before: number, after: number];
  payrollK: [before: number, after: number];
  fieldPp: number;
  chemistry: [before: number, after: number];
  bond: LineBond;
  fans: number;
  /** Quem o clube de lá pôs no lugar. */
  rebuilt: { bench: number; free: number; youth: number; points: number };
}
/** A química do time que entra em campo: com eles juntos, com os mesmos nomes comprados um a um, e com um deles a menos (null = aí o negócio cai). */
export interface LineBond { whole: number; solo: number; short: number | null }

/** Os cinco que jogam: quem chega e, na vaga que sobra, primeiro quem cobre a função que falta. */
function fiveWith(arrivals: readonly RealPlayer[], keepers: readonly RealPlayer[]): RealPlayer[] {
  const roles = new Set(arrivals.map((p) => p.role));
  return [...arrivals, ...[...keepers].sort((a, b) => Number(roles.has(a.role)) - Number(roles.has(b.role)) || Number(b.isStarter) - Number(a.isStarter) || b.overall - a.overall || (a.id < b.id ? -1 : 1))
    .slice(0, Math.max(0, 5 - arrivals.length))];
}
function squadBond(state: FmCareerState, arrivals: readonly RealPlayer[], keepers: readonly RealPlayer[], needed: number): LineBond {
  // Quem já formava um time nosso também se conhece. Elenco incompleto ainda não formou nenhum.
  const team = startersOf(getUserClub(state)).length >= 5;
  const together = (came: readonly RealPlayer[]) => (a: RealPlayer, b: RealPlayer) => {
    const [x, y] = [came.includes(a), came.includes(b)];
    return x === y && (x || team || cameTogether(state, a.id, b.id));
  };
  const five = fiveWith(arrivals, keepers);
  // Não se sabe quem vai recusar: vale a pior das saídas.
  const without = (gone: RealPlayer) => { const rest = arrivals.filter((p) => p !== gone); return startingChemistry(fiveWith(rest, keepers), together(rest)); };
  return {
    whole: startingChemistry(five, together(arrivals)), solo: startingChemistry(five, (a, b) => !arrivals.includes(a) && together(arrivals)(a, b)),
    short: arrivals.length <= needed ? null : Math.min(...arrivals.map(without)),
  };
}
/** O clube de onde alguém veio num pacote. null = não veio assim. */
export const lineOrigin = (state: FmCareerState, playerId: string): string | null =>
  lineDeals(state).find((d) => d.side === 'COMPRA' && d.status === 'ASSINADA' && d.seats.some((x) => x.playerId === playerId && x.status === 'TOPOU'))?.clubName ?? null;
/** Os dois chegaram no mesmo pacote? */
export const cameTogether = (state: FmCareerState, a: string, b: string): boolean => !!lineOrigin(state, a) && lineOrigin(state, a) === lineOrigin(state, b);
/** A química que estes jogadores trariam, antes de abrir a conversa. */
export function lineBond(state: FmCareerState, clubId: string, ids: readonly string[]): LineBond {
  return squadBond(state, packOf(state, { clubId, playerIds: [...ids] }), getUserClub(state).players, neededOf(ids));
}

interface Coming { id: string; terms: PlayerTerms }

/** O clube que ficou sem time: sobe o banco, assina quem está livre no nível dele e completa com a base. */
function rebuild(state: FmCareerState, clubId: string, levelBefore: number, serial: string): { next: FmCareerState; rebuilt: LineOutcome['rebuilt'] } {
  const club = clubById(state, clubId)!;
  const had = new Set(club.players.map((p) => p.id));
  const bench = Math.min(benchOf(club).length, 5 - startersOf(club).length);
  const busy = new Set([...inTalks(state), ...getDepth(state).moves.filter((m) => m.status === 'RUMOR').map((m) => m.playerId)]);
  let next = state;
  let free = 0;
  for (let missing = 5 - club.players.length; missing > 0; missing--) {
    const now = clubById(next, clubId)!;
    const open = PLAYER_ROLES.filter((r) => !now.players.some((p) => p.role === r));
    const [pick] = next.freeAgents.filter((p) => !busy.has(p.id) && !had.has(p.id) && p.overall <= levelBefore - 1)
      .sort((a, b) => Number(open.includes(b.role)) - Number(open.includes(a.role)) || Number(regionOfNation(b.nationality) === club.region) - Number(regionOfNation(a.nationality) === club.region) || b.overall - a.overall || (a.id < b.id ? -1 : 1));
    if (!pick) break;
    const salaryK = marketSalaryK(pick.overall);
    free++;
    next = updateClub({ ...next, freeAgents: next.freeAgents.filter((p) => p.id !== pick.id) }, clubId, (c) => ({
      ...c, players: [...c.players, { ...pick, clubId, isStarter: true, contractMonths: 12, salaryK, buyoutK: marketBuyoutK(pick.overall, pick.potential, 12, salaryK) }],
    }));
  }
  next = updateClub(next, clubId, (c) => ensureFiveStarters(c, serial));
  const five = startersOf(clubById(next, clubId)!);
  return { next, rebuilt: { bench, free, youth: five.filter((p) => !had.has(p.id)).length - free, points: Math.round((mean(five.map((p) => p.overall)) - levelBefore) * 10) / 10 + 0 } };
}

/** Troca os times de lugar e paga tudo. A prévia da tela e a assinatura são a mesma conta. */
function assemble(state: FmCareerState, deal: LineDeal, coming: readonly Coming[]): { next: FmCareerState; outcome: LineOutcome } {
  const club = clubById(state, deal.clubId)!;
  const user = getUserClub(state);
  const now = absWeek(state);
  const serial = `l${now}-${club.id}`;
  const arrivals = coming.flatMap(({ id, terms }) => { const p = club.players.find((x) => x.id === id); return p ? [{ p, terms }] : []; });
  const ids = new Set(arrivals.map((a) => a.p.id));
  const swaps = user.players.filter((p) => deal.terms.swapIds.includes(p.id));
  const fates = fatesOf(state, deal, arrivals.length);
  const rest = user.players.filter((p) => !deal.terms.swapIds.includes(p.id));
  const keepers = rest.filter((p) => fates[p.id] === 'FICA');
  const leavers = rest.filter((p) => fates[p.id] !== 'FICA');
  const { cashK, laterK } = lineBill(deal, [...ids]);

  const fresh = arrivals.map((a) => a.p);
  const lineup = new Set(fiveWith(fresh, keepers).map((p) => p.id));
  const benched = keepers.filter((p) => p.isStarter && !lineup.has(p.id));

  const word = [...swaps, ...leavers].reduce((s, p) => breakStay(s, p.id, null), state);
  let next = benched.reduce((s, p) => breakStay(s, p.id, arrivals.find((a) => a.p.role === p.role)?.p.nick ?? arrivals[0]?.p.nick ?? null), word);
  const moods = new Map(getUserClub(next).players.map((p) => [p.id, p.morale]));
  const gone = swaps.length + leavers.length;
  next = updateClub(next, user.id, (c) => ({
    ...c, players: [
      ...arrivals.map(({ p, terms }) => ({
        ...p, clubId: c.id, isStarter: true, salaryK: terms.salaryK, contractMonths: terms.months, buyoutK: marketBuyoutK(p.overall, p.potential, terms.months, terms.salaryK),
        morale: pct(66 + Math.round(lineWill(state, deal, p).score / 4)),
      })),
      ...keepers.map((p) => ({ ...p, isStarter: lineup.has(p.id), morale: pct((moods.get(p.id) ?? p.morale) + (benched.includes(p) ? OUT_MORALE : 0) + (gone ? LEFT_MORALE : 0)) })),
      ...leavers.map((p) => ({ ...p, isStarter: false })),
    ],
  }));
  next = updateClub(next, club.id, (c) => ({
    ...c, balanceK: c.balanceK + cashK, players: [
      ...c.players.filter((p) => !ids.has(p.id)),
      ...swaps.map((p) => ({ ...p, clubId: c.id, isStarter: true, contractMonths: 24, buyoutK: marketBuyoutK(p.overall, p.potential, 24, p.salaryK) })),
    ],
  }));
  next = updateClub(next, club.id, trimStarters);
  const { next: standing, rebuilt } = rebuild(next, club.id, mean(startersOf(club).map((p) => p.overall)), serial);
  next = updateClub(standing, user.id, (c) => ensureFiveStarters(c, serial));

  if (cashK) next = book(next, lineWord('livro', { club: club.name }), -cashK, 'TRANSFERENCIA');
  const exits: SquadExit[] = [];
  for (const p of swaps) {
    next = forgetPlayer(paySellOn(next, p.id, p.nick, saleValueK(state, p)), p.id);
    exits.push({ id: p.id, nick: p.nick, how: 'TROCA', to: club.name, amountK: 0 });
  }
  for (const p of leavers) {
    const priceK = quickPriceK(state, p);
    const buyer = fates[p.id] === 'VENDE' ? interestedClubs(next, state.userClubId, p, priceK, 2).find((c) => c.id !== club.id) : undefined;
    if (buyer) {
      next = forgetPlayer(moveToRival(next, getUserClub(next).players.find((x) => x.id === p.id)!, buyer.id, priceK), p.id);
      exits.push({ id: p.id, nick: p.nick, how: 'VENDIDO', to: buyer.name, amountK: priceK });
    } else {
      const costK = severanceK(p);
      next = updateClub({ ...next, freeAgents: [...next.freeAgents, toFreeAgent(p)] }, user.id, (c) => ({ ...c, players: c.players.filter((x) => x.id !== p.id) }));
      next = book(forgetPlayer(next, p.id), `Rescisão: ${p.nick}`, -costK, 'FOLHA');
      exits.push({ id: p.id, nick: p.nick, how: 'RESCINDIDO', amountK: -costK });
    }
  }

  const coach = deal.terms.coach ? lineCoach(state, club) : null;
  if (coach) next = { ...next, staff: [...next.staff.filter((m) => m.role !== coach.role), coach] };
  const monthK = Math.round((laterK / LINE_MONTHS) * 2) / 2;
  const lastK = laterK - monthK * (LINE_MONTHS - 1);
  const depth = getDepth(next);
  const listed = Object.fromEntries(Object.entries(depth.listed).filter(([id]) => !exits.some((x) => x.id === id)));
  const whole = sum(arrivals.map(({ p }) => deal.parts[p.id] ?? 0)) || 1;
  const spentK = cashK + laterK + sum(swaps.map((p) => saleValueK(state, p)));
  const pairs = Object.fromEntries(fresh.flatMap((a, i) => fresh.slice(i + 1).map((b) => {
    const key = pairKey(a.id, b.id);
    return [key, Math.max(depth.pairAffinity[key] ?? 0, 62 + Math.round(hash01(`${key}-casa`) * 16))];
  })));
  next = withDepth(next, {
    listed, pairAffinity: { ...depth.pairAffinity, ...pairs },
    joinedAbsWeek: { ...depth.joinedAbsWeek, ...Object.fromEntries(fresh.map((p) => [p.id, now])) },
    ties: { ...depth.ties, ...Object.fromEntries(fresh.map((p) => [p.id, { paidK: Math.round((spentK * (deal.parts[p.id] ?? 0)) / whole), absWeek: now }])) },
    ...(laterK && { debts: [...depth.debts, { id: `parcela-${deal.id}`, playerNick: club.name, clubId: club.id, perMonthK: monthK, lastK, monthsLeft: LINE_MONTHS }] }),
  });
  for (const { p, terms } of arrivals) {
    next = setClauses(next, p.id, NO_CLAUSES);
    const rumor = rumorFor(next, p.id);
    if (rumor) next = setMove(next, rumor.id, { status: 'NOSSO' });
    const promised = terms.promise ? makePlayerPromise(next, p.id, terms.promise, undefined, 2) : next;
    if (promised === next) continue;
    // Quebrou a promessa, o salário vai para o que ele pediria sem ela.
    const raiseK = Math.max(0.5, Math.round(leverWorth(state, p, terms, playerTemper(p)).promise * 2) / 2);
    next = withDepth(promised, { riders: { ...getDepth(promised).riders, [p.id]: { promiseId: getDepth(promised).promises[0].id, salaryK: terms.salaryK + raiseK } } });
  }

  const bond = squadBond(state, fresh, keepers, neededOf(deal.playerIds));
  const chemistry = bond.whole;
  const idols = [...swaps, ...leavers].filter((p) => p.isStarter).length;
  const better = mean(fresh.map((p) => p.overall)) - (user.players.length >= 5 ? mean(startersOf(user).map((p) => p.overall)) : FIRST_NAME);
  const fans = clamp(Math.round(better) + 2, -4, 8) - idols;
  // Os donos cobrem o que falta para pagar a line e ainda sobrar o fôlego que a diretoria exige.
  const ownersK = clamp(Math.ceil((payrollOf(getUserClub(next)) + next.finances.monthlyStaffK) * SAFE_MONTHS - getUserClub(next).balanceK), 0, lineBackingK(state, deal));
  if (ownersK) next = { ...book(next, lineWord('donos'), ownersK, 'PATROCINIO'), rebuild: { ...next.rebuild!, backedK: ownersK } };
  next = syncFinances({ ...noteChemistry(next, chemistry - next.chemistry, 'CHEGADA', fresh.map((p) => p.nick).join(', ')), chemistry, hltv: shiftFans(next.hltv, fans) });
  next = exits.length ? dropGoneStories(next) : next;
  return { next, outcome: {
    came: fresh, exits, benched: benched.map((p) => p.nick), cashK, laterK, monthK, ownersK, balanceK: [user.balanceK, getUserClub(next).balanceK],
    payrollK: [payrollOf(user), payrollOf(getUserClub(next))], fieldPp: user.players.length >= 5 ? fieldDeltaPp(state, next) : 0, chemistry: [state.chemistry, chemistry], bond, fans, rebuilt,
  } };
}
/** Com trocas, mais de cinco podem se dizer titulares: ficam os melhores. */
const trimStarters = (club: RealClub): RealClub => {
  const five = new Set(startersOf(club).sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1)).slice(0, 5).map((p) => p.id));
  return { ...club, players: club.players.map((p) => ({ ...p, isStarter: five.has(p.id) })) };
};

// ─── A diretoria e a assinatura ──────────────────────────────────────────────

/** SIM: dentro do padrão. APERTADO: aprova e cobra em confiança. */
export type BoardWord = 'SIM' | 'APERTADO' | 'VETO_CAIXA' | 'VETO_FOLHA';
export const TIGHT_TRUST = 70;
const TIGHT_COST = -4;
/** Meses de custo que precisam sobrar no caixa. */
const SAFE_MONTHS = 2;
export interface BoardCall { word: BoardWord; /** Meses de folha e comissão que o caixa que sobra paga. */ months: number; payrollK: number; sponsorK: number; needK: number }

export function boardCall(state: FmCareerState, outcome: Pick<LineOutcome, 'balanceK' | 'payrollK' | 'monthK'>): BoardCall {
  const sponsorK = getUserClub(state).monthlySponsorK;
  const costK = Math.max(1, outcome.payrollK[1] + state.finances.monthlyStaffK);
  const after = outcome.balanceK[1];
  const loyal = state.board.confidence >= TIGHT_TRUST;
  // Folha acima do patrocínio só passa se já era assim antes, ou com confiança alta.
  const roof = Math.max(sponsorK * (loyal ? 1.15 : 1), outcome.payrollK[0]);
  const word: BoardWord = outcome.payrollK[1] > roof ? 'VETO_FOLHA' : after >= costK * SAFE_MONTHS ? (outcome.payrollK[1] > sponsorK ? 'APERTADO' : 'SIM') : after >= costK && loyal ? 'APERTADO' : 'VETO_CAIXA';
  return { word, months: Math.floor((Math.max(0, after) / costK) * 10) / 10, payrollK: outcome.payrollK[1], sponsorK, needK: Math.round(costK * (loyal ? 1 : SAFE_MONTHS)) };
}

export type LineProblem = 'FECHADA' | 'FALTA_GENTE' | 'DUPLA' | 'SEM_CINCO' | 'ELENCO' | 'CREDITO' | 'TROCA' | 'CAIXA' | 'VETO_CAIXA' | 'VETO_FOLHA' | LineBlocker;
export interface LineForecast { outcome: LineOutcome; board: BoardCall; problem: LineProblem | null; agreed: number; needed: number }

/** Como ficam o time e o caixa com quem já topou, contando também quem ainda falta pelo salário esperado, e o que ainda impede a assinatura. */
export function previewLine(state: FmCareerState, id: string, terms?: LineTerms): LineForecast | null {
  const open = findLineDeal(state, id);
  const deal = open && terms ? { ...open, terms } : open;
  if (!deal || deal.status !== 'ABERTA' || deal.side !== 'COMPRA') return null;
  const agreed = deal.seats.filter((s) => s.status === 'TOPOU');
  const pack = packOf(state, deal);
  const seated = deal.stage === 'CLUBE' ? pack.map((p) => ({ id: p.id, terms: draftSeat(state, deal, p) }))
    : deal.seats.filter((s) => s.status !== 'NAO').flatMap((s) => { const p = pack.find((x) => x.id === s.playerId); return p ? [{ id: p.id, terms: (s.status === 'TOPOU' ? s.terms : s.counter) ?? draftSeat(state, deal, p) }] : []; });
  const { outcome } = assemble(state, deal, seated);
  return { outcome, board: boardCall(state, outcome), problem: signLineProblem(state, deal), agreed: agreed.length, needed: neededOf(deal.playerIds) };
}

/** Por que ainda não dá para assinar. null = pode. */
export function signLineProblem(state: FmCareerState, deal: LineDeal): LineProblem | null {
  if (deal.status !== 'ABERTA' || deal.stage !== 'JOGADORES' || deal.side !== 'COMPRA') return 'FECHADA';
  if (state.liveMatch) return 'PARTIDA';
  if (state.boardroom.ultimatum) return 'CONGELADO';
  if (lineLock(state, deal)) return deskLock(state) ? 'MESA_FECHADA' : deskLock(state, deal.clubId) ? 'CLUBE_EM_CAMPO' : 'TRAVA';
  const yes = comingOf(state, deal);
  if (yes.length < neededOf(deal.playerIds)) return 'FALTA_GENTE';
  if (yes.some(({ id }) => { const mate = mateOf(deal, id); return mate && !yes.some((x) => x.id === mate); })) return 'DUPLA';
  if (deal.terms.swapIds.some((id) => !swappable(state).some((p) => p.id === id))) return 'TROCA';
  const user = getUserClub(state);
  const stay = Object.values(fatesOf(state, deal, yes.length)).filter((f) => f === 'FICA').length;
  if (stay + yes.length > MAX_ROSTER) return 'ELENCO';
  // Quem ainda monta o time assina com quatro e completa depois; quem já tem time escolhe o quinto.
  if (stay + yes.length < 5 && user.players.length >= 5) return 'SEM_CINCO';
  const bill = lineBill(deal, yes.map((x) => x.id));
  if (bill.cashK > linePurseK(state, deal)) return 'CAIXA';
  if (bill.laterK > lineCreditK(state)) return 'CREDITO';
  const { word } = boardCall(state, assemble(state, deal, yes).outcome);
  return word === 'VETO_CAIXA' || word === 'VETO_FOLHA' ? word : null;
}
const comingOf = (state: FmCareerState, deal: LineDeal): Coming[] => {
  const here = new Set(packOf(state, deal).map((p) => p.id));
  return deal.seats.flatMap((s) => (s.status === 'TOPOU' && s.terms && here.has(s.playerId) ? [{ id: s.playerId, terms: s.terms }] : []));
};

/** Assina com todo mundo que topou. Quem não respondeu fica onde está. */
export function signLine(state: FmCareerState, id: string): FmCareerState {
  const deal = findLineDeal(state, id);
  if (!deal || signLineProblem(state, deal)) return state;
  const coming = comingOf(state, deal);
  const { next: moved, outcome } = assemble(state, deal, coming);
  const tight = boardCall(state, outcome).word === 'APERTADO';
  let next = coming.reduce((s, { id: who }) => remember(s, who, 'FECHOU', findPlayer(s, who)!.player.nick), remember(moved, deal.clubId, 'FECHOU', deal.clubName));
  if (tight) next = noteBoard(next, TIGHT_COST, { kind: 'LINE' });
  next = shiftRivalry(next, deal.clubId, 24, lineWord('rixa', { us: getUserClub(state).name, club: deal.clubName }));
  next = setCooldown(setCooldown(next, 'line', LINE_GAP_DAYS), `line:${deal.clubId}`, COOL_DAYS);
  next = save(next, { ...deal, status: 'ASSINADA', counter: null, closedDay: absDay(state), came: coming.length, seats: deal.seats.map((s) => (s.status === 'FALTA' ? { ...s, status: 'NAO', counter: null, code: 'FORA' } : s)) });
  return syncRebuild(tellLine(next, findLineDeal(next, id)!, { how: 'FECHA', outcome }));
}

// ─── Fim da conversa ─────────────────────────────────────────────────────────

/** Com outro clube na briga, sair da mesa entrega a line a ele. */
function closeLine(state: FmCareerState, id: string, status: LineDeal['status'], memory: MemoryCode | null): FmCareerState {
  const deal = findLineDeal(state, id)!;
  let next = save(state, { ...deal, status, counter: null, closedDay: absDay(state) });
  if (memory) next = setCooldown(remember(next, deal.clubId, memory, deal.clubName), `line:${deal.clubId}`, COOL_DAYS);
  if (deal.rival && deal.stage === 'CLUBE') return sellToRival(next, id);
  return deal.leaked ? tellLine(next, findLineDeal(next, id)!, { how: 'CAI' }) : next;
}

/** O que se perde saindo agora: a memória do clube, o tempo de espera, os acordos e, com rival na briga, a line. */
export interface LeaveCost { days: number; agreed: number; rival: string | null; sour: boolean }
export const leaveCost = (deal: LineDeal): LeaveCost => {
  const sour = deal.round > 0 || deal.stage === 'JOGADORES';
  return { days: sour ? COOL_DAYS : 0, agreed: deal.seats.filter((s) => s.status === 'TOPOU').length, rival: deal.stage === 'CLUBE' ? deal.rival?.name ?? null : null, sour };
};
/** Levanta da mesa. Antes da primeira proposta não custa nada; depois do acerto com o clube, custa mais. */
export function leaveLine(state: FmCareerState, id: string): FmCareerState {
  const deal = findLineDeal(state, id);
  if (!deal || deal.status !== 'ABERTA' || state.liveMatch) return state;
  return deal.side === 'VENDA' ? refuseLineOffer(state, id) : closeLine(state, id, 'SAIMOS', deal.stage === 'JOGADORES' ? 'DESISTIU' : deal.round ? 'SAIU' : null);
}

// ─── Clube com clube ─────────────────────────────────────────────────────────

/** Os titulares pedidos trocam de camisa com os do comprador, e o dinheiro vai por cima. Ninguém fica sem time. */
export function tradeLines(state: FmCareerState, sellerId: string, buyerId: string, ids: readonly string[], cashK: number): FmCareerState {
  const [seller, buyer] = [clubById(state, sellerId)!, clubById(state, buyerId)!];
  const out = seller.players.filter((p) => ids.includes(p.id));
  const back = [...lineOf(buyer)].sort((a, b) => Number(out.some((p) => p.role === b.role)) - Number(out.some((p) => p.role === a.role)) || a.overall - b.overall).slice(0, out.length);
  const signed = (p: RealPlayer, clubId: string): RealPlayer => ({ ...p, clubId, isStarter: true, contractMonths: 24, buyoutK: marketBuyoutK(p.overall, p.potential, 24, p.salaryK) });
  const swap = (gone: readonly RealPlayer[], come: readonly RealPlayer[], signK: number) => (c: RealClub): RealClub =>
    ({ ...c, balanceK: c.balanceK + signK, players: [...c.players.filter((p) => !gone.some((x) => x.id === p.id)), ...come.map((p) => signed(p, c.id))] });
  const mine = sellerId === state.userClubId;
  let next = updateClub(updateClub(state, sellerId, swap(out, back, mine ? 0 : cashK)), buyerId, swap(back, out, -cashK));
  if (mine) next = book(next, lineWord('venda', { club: buyer.name }), cashK, 'TRANSFERENCIA');
  return syncFinances(next);
}

function sellToRival(state: FmCareerState, id: string): FmCareerState {
  const deal = findLineDeal(state, id)!;
  const buyer = clubById(state, deal.rival!.clubId);
  const pack = packOf(state, deal).filter((p) => p.isStarter && !p.loan);
  if (!buyer || pack.length !== deal.playerIds.length || startersOf(buyer).length < pack.length) return state;
  const cashK = Math.min(deal.rival!.bidK, Math.round(buyer.balanceK * 0.6));
  const next = save(tradeLines(state, deal.clubId, buyer.id, deal.playerIds, cashK), { ...deal, status: 'RIVAL', counter: null, closedDay: absDay(state) });
  return tellLine(next, findLineDeal(next, id)!, { how: 'RIVAL', priceK: cashK });
}

/** Um clube com caixa e time pior entra na briga. */
function callRival(state: FmCareerState, deal: LineDeal): FmCareerState {
  const seller = clubById(state, deal.clubId)!;
  const level = mean(packOf(state, deal).map((p) => p.overall));
  const [buyer] = state.clubs.filter((c) => c.id !== seller.id && c.id !== state.userClubId && !deskLock(state, c.id) && c.balanceK >= deal.limitK * 0.7
    && mean(startersOf(c).map((p) => p.overall)) < level - 0.5 && !startersOf(c).some((p) => p.loan))
    .map((c) => ({ c, order: Math.abs(c.vrsRank - seller.vrsRank) / 40 + hash01(`${c.id}-${deal.id}-briga`) })).sort((a, b) => a.order - b.order).map((x) => x.c);
  if (!buyer) return state;
  const bidK = roundUp(deal.limitK * (0.98 + hash01(`${deal.id}-lance`) * 0.1));
  const limitK = Math.max(deal.limitK, Math.round(bidK * 1.03));
  const next = save(state, say(state, { ...deal, limitK, askK: Math.max(deal.askK, roundUp(limitK * 1.08)), counter: null, rival: { clubId: buyer.id, name: buyer.name, bidK }, dueDay: Math.min(deal.dueDay, absDay(state) + 3) }, { by: 'ELES', code: 'RIVAL', name: buyer.name, valueK: bidK }));
  return tellLineOffer(next, findLineDeal(next, deal.id)!, 'RIVAL');
}

function leak(state: FmCareerState, deal: LineDeal): FmCareerState {
  const club = deal.stage === 'CLUBE';
  const heard = save(state, say(state, { ...deal, leaked: true, ...(club && { limitK: Math.round(deal.limitK * 1.06), askK: roundUp(deal.askK * 1.06), counter: null }) }, { by: 'ELES', code: 'VAZOU' }));
  const upset = updateUserPlayers(heard, (p) => (p.isStarter ? { ...p, morale: pct(p.morale + LEFT_MORALE) } : p));
  return tellLine(upset, findLineDeal(upset, deal.id)!, { how: 'VAZA' });
}

// ─── Dia a dia ───────────────────────────────────────────────────────────────

/** Um dia da conversa aberta: espera campeonato, perde quem saiu, vaza, atrai rival e vence. */
export function advanceLines(state: FmCareerState): FmCareerState {
  const seen = openLineDeal(state);
  if (!seen) return state;
  const today = absDay(state);
  if (lineLock(state, seen)) return seen.heldSince === undefined ? save(state, { ...seen, heldSince: today }) : state;
  let deal = seen;
  if (seen.heldSince !== undefined) {
    const { heldSince, ...rest } = seen;
    deal = { ...rest, dueDay: seen.dueDay + today - heldSince };
  }
  let next = deal === seen ? state : save(state, deal);
  if (deal.side === 'VENDA') {
    const whole = saleReady(next, deal);
    return whole && deal.dueDay >= today ? next : save(next, { ...deal, status: whole ? 'ESFRIOU' : 'PERDIDA', closedDay: today });
  }
  // Alguém saiu do clube por outro caminho.
  for (const id of deal.playerIds.filter((x) => !packOf(next, deal).some((p) => p.id === x))) {
    const now = openLineDeal(next);
    if (!now) return next;
    if (now.stage === 'CLUBE') return closeLine(next, deal.id, 'PERDIDA', null);
    if (now.seats.some((s) => s.playerId === id && s.status !== 'NAO')) next = refuse(next, now, id, 'SAIU');
  }
  const live = openLineDeal(next);
  if (!live) return next;
  // Oferta deles que ninguém respondeu passa sem mágoa.
  if (live.dueDay < today) return closeLine(next, live.id, 'ESFRIOU', live.round || live.stage === 'JOGADORES' ? 'DESISTIU' : null);
  if (live.openedDay === today || (!live.round && live.origin === 'NOSSA')) return next;
  const dice = (topic: string) => hash01(`${state.userClubId}-${live.id}-${today}-${topic}`);
  if (live.stage === 'CLUBE' && !live.rival && live.round > 0 && live.openedDay === today - 1 && dice('briga') < 0.4) return callRival(next, live);
  if (!live.leaked && dice('vaza') < 0.3) next = leak(next, live);
  return next;
}

const incoming = (state: FmCareerState, deal: LineDeal): FmCareerState =>
  openDecision(tellLineOffer(add(state, deal), deal, deal.side === 'VENDA' ? 'VENDA' : deal.origin === 'CRISE' ? 'CRISE' : 'RELAMPAGO'), { kind: 'LINE', sourceId: deal.id }, { dueDay: deal.dueDay });

/** Terça-feira: um clube em crise ou com pressa oferece o time, ou alguém quer o nosso. No primeiro mês, ninguém. */
export function rollLines(state: FmCareerState): FmCareerState {
  if (getDiary(state).day !== 1 || absWeek(state) <= 4 || openLineDeal(state) || deskLock(state) || getDiary(state).events.some((e) => e.ref.kind === 'LINE' && isPending(e))) return state;
  const rng = rngFor(state, 'line-oferta');
  const [offered, wanted] = [rng(), rng()];
  const last = getMarketWindow(state.week).phase === 'RETA_FINAL';
  if (!onCooldown(state, 'line-oferta') && offered < (last ? 0.3 : 0.07)) {
    const origin = last ? 'RELAMPAGO' : 'CRISE';
    const club = sellerFor(state, origin);
    if (club) {
      const deal = newDeal(state, club, lineOf(club).map((p) => p.id), origin, origin === 'CRISE' ? 4 : 2);
      const counter = { ...NO_LINE_TERMS, cashK: roundUp(deal.limitK * 1.04) };
      return incoming(setCooldown(state, 'line-oferta', 70), { ...say(state, deal, { by: 'ELES', code: 'CHAMOU', terms: counter }), askK: counter.cashK, counter });
    }
  }
  return !onCooldown(state, 'line-procura') && wanted < 0.04 ? offerForOurs(state) : state;
}

/** Quem ofereceria o time a nós: precisa de dinheiro ou tem pressa, cabe no caixa e os jogadores viriam. */
function sellerFor(state: FmCareerState, origin: 'CRISE' | 'RELAMPAGO'): RealClub | undefined {
  const user = getUserClub(state);
  return state.clubs.filter((c) => c.id !== user.id && (origin === 'RELAMPAGO' || isInCrisis(c) || c.balanceK < payrollOf(c) * 3) && mean(startersOf(c).map((p) => p.overall)) >= mean(startersOf(user).map((p) => p.overall)) - 3)
    .map((c) => ({ c, order: hash01(`${c.id}-${absWeek(state)}-${origin}`) })).sort((a, b) => a.order - b.order).map((x) => x.c)
    .filter((c) => affordable(state, c, quoteLine(state, c, lineOf(c).map((p) => p.id), origin).limitK * 1.04)).slice(0, 4).find((c) => !lineBlocker(state, c.id));
}

/** A diretoria aprovaria por este preço, ainda que para isso ninguém daqui fique? */
const affordable = (state: FmCareerState, club: RealClub, priceK: number): boolean => {
  const balanceK = linePurseK(state, { playerIds: lineOf(club).map((p) => p.id) });
  const { word } = boardCall(state, { balanceK: [balanceK, balanceK - priceK], payrollK: [payrollOf(getUserClub(state)), sum(lineOf(club).map((p) => p.salaryK))], monthK: 0 });
  return word === 'SIM' || word === 'APERTADO';
};

/** As lines que cabem no caixa de hoje, com a diretoria aprovando, e de onde a maioria viria, da melhor para a pior. */
export function linesInReach(state: FmCareerState, limit = 5): { club: RealClub; quote: LineQuote; bond: LineBond }[] {
  const user = getUserClub(state);
  const floor = user.players.length >= 5 ? mean(startersOf(user).map((p) => p.overall)) - 4 : 0;
  const list: { club: RealClub; quote: LineQuote; bond: LineBond }[] = [];
  for (const club of state.clubs.filter((c) => c.id !== user.id).sort((a, b) => a.vrsRank - b.vrsRank)) {
    if (mean(startersOf(club).map((p) => p.overall)) < floor) continue;
    const ids = lineOf(club).map((p) => p.id);
    const quote = quoteLine(state, club, ids);
    if (!affordable(state, club, quote.range[1]) || lineBlocker(state, club.id)) continue;
    if (list.push({ club, quote, bond: lineBond(state, club.id, ids) }) >= limit) break;
  }
  return list;
}

// ─── A nossa line na mira ────────────────────────────────────────────────────

const ourValueK = (state: FmCareerState, p: RealPlayer) => Math.min(saleValueK(state, p) * 1.12, saleCapK(state, p));
/** O núcleo que eles levariam: os três melhores. */
export const coreOf = (state: FmCareerState): string[] => [...lineOf(getUserClub(state))].sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1)).slice(0, CORE).map((p) => p.id);

/** O dinheiro por cima da troca de times. Os que vêm são os do lugar dos que vão. */
function topUpK(state: FmCareerState, buyer: RealClub, ids: readonly string[]): number {
  const mine = getUserClub(state).players.filter((p) => ids.includes(p.id));
  const back = [...lineOf(buyer)].sort((a, b) => Number(mine.some((p) => p.role === b.role)) - Number(mine.some((p) => p.role === a.role)) || a.overall - b.overall).slice(0, mine.length);
  return Math.floor(sum(mine.map((p) => ourValueK(state, p))) - sum(back.map((p) => worthK(p) * 0.9)));
}

export function offerForOurs(state: FmCareerState): FmCareerState {
  const five = lineOf(getUserClub(state));
  if (five.length !== 5 || five.some((p) => p.loan || p.contractMonths <= 0 || majorLock(state, p))) return state;
  const ids = five.map((p) => p.id);
  const level = mean(five.map((p) => p.overall));
  const [pick] = state.clubs.filter((c) => c.id !== state.userClubId && !deskLock(state, c.id) && !startersOf(c).some((p) => p.loan) && mean(startersOf(c).map((p) => p.overall)) < level - 0.5)
    .map((c) => ({ c, cashK: topUpK(state, c, ids), order: hash01(`${c.id}-${absWeek(state)}-procura`) }))
    .filter(({ c, cashK }) => cashK >= 20 && cashK * 1.1 <= c.balanceK * 0.8).sort((a, b) => a.order - b.order);
  if (!pick) return state;
  const { c, cashK } = pick;
  const deal: LineDeal = {
    ...newDeal(state, c, lineOf(c).map((p) => p.id), 'DELES', 3), id: `line-nossa-${absDay(state)}`, side: 'VENDA', playerIds: ids, reasons: [], limitK: Math.round(cashK * 1.1), askK: cashK,
    parts: Object.fromEntries(five.map((p) => [p.id, Math.round(ourValueK(state, p))])), captainId: captainOf(five)!.id, terms: { ...NO_LINE_TERMS, cashK },
  };
  delete deal.duo;
  return incoming(setCooldown(state, 'line-procura', 140), say(state, deal, { by: 'ELES', code: 'CHAMOU', terms: deal.terms }));
}

export interface LineSale { cashK: number; back: RealPlayer[]; out: RealPlayer[]; fieldPp: number; payrollK: [before: number, after: number]; fans: number; board: number; chemistry: [before: number, after: number] }
const backFor = (state: FmCareerState, deal: LineDeal, ids: readonly string[]) => {
  const out = getUserClub(state).players.filter((p) => ids.includes(p.id));
  return [...lineOf(clubById(state, deal.clubId)!)].sort((a, b) => Number(out.some((p) => p.role === b.role)) - Number(out.some((p) => p.role === a.role)) || a.overall - b.overall).slice(0, out.length);
};
const saleCashK = (state: FmCareerState, deal: LineDeal, scope: 'LINE' | 'CORE') =>
  (scope === 'LINE' ? deal.terms.cashK : Math.max(0, Math.min(Math.round(topUpK(state, clubById(state, deal.clubId)!, coreOf(state)) * 0.9), deal.terms.cashK)));

function trade(state: FmCareerState, deal: LineDeal, scope: 'LINE' | 'CORE'): { next: FmCareerState; sale: LineSale } {
  const ids = scope === 'LINE' ? deal.playerIds : coreOf(state);
  const user = getUserClub(state);
  const cashK = saleCashK(state, deal, scope);
  const out = user.players.filter((p) => ids.includes(p.id));
  const back = backFor(state, deal, ids);
  const free = Math.max(1, sum(out.map((p) => p.salaryK)));
  let next = tradeLines(ids.reduce((s, id) => breakStay(s, id, null), state), user.id, deal.clubId, ids, cashK);
  for (const p of out) next = forgetPlayer(paySellOn(next, p.id, p.nick, Math.round((cashK * p.salaryK) / free)), p.id);
  const { ties, joinedAbsWeek, pairAffinity } = getDepth(next);
  next = withDepth(next, {
    ties: { ...ties, ...Object.fromEntries(back.map((p) => [p.id, { paidK: worthK(p), absWeek: absWeek(state) }])) }, joinedAbsWeek: { ...joinedAbsWeek, ...Object.fromEntries(back.map((p) => [p.id, absWeek(state)])) },
    pairAffinity: { ...pairAffinity, ...Object.fromEntries(back.flatMap((a, i) => back.slice(i + 1).map((b) => [pairKey(a.id, b.id), 64]))) },
  });
  const chemistry = startingChemistry(startersOf(getUserClub(next)), (a, b) => back.some((p) => p.id === a.id) === back.some((p) => p.id === b.id));
  // A torcida sente os ídolos. A diretoria gosta do caixa, até ver o time cair demais.
  const drop = mean(out.map((p) => p.overall)) - mean(back.map((p) => p.overall));
  const fans = -clamp(Math.round(4 + ids.length + drop), 5, 18);
  const board = clamp(Math.round((cashK / Math.max(1, state.finances.monthlyPayrollK)) * 0.5 - drop * 1.5), -10, 6) + 0;
  next = syncFinances({ ...noteChemistry(next, chemistry - next.chemistry, 'CHEGADA', back.map((p) => p.nick).join(', ')), chemistry, hltv: shiftFans(next.hltv, fans) });
  if (scope === 'CORE') next = updateUserPlayers(next, (p) => (user.players.some((x) => x.id === p.id && x.isStarter) ? { ...p, morale: pct(p.morale + OUT_MORALE) } : p));
  return { next: dropGoneStories(next), sale: { cashK, back, out, fieldPp: fieldDeltaPp(state, next), payrollK: [payrollOf(user), payrollOf(getUserClub(next))], fans, board, chemistry: [state.chemistry, chemistry] } };
}
export function previewLineSale(state: FmCareerState, id: string, scope: 'LINE' | 'CORE'): LineSale | null {
  const deal = findLineDeal(state, id);
  return deal?.status === 'ABERTA' && deal.side === 'VENDA' && saleReady(state, deal) ? trade(state, deal, scope).sale : null;
}
const saleReady = (state: FmCareerState, deal: LineDeal) => {
  const buyer = clubById(state, deal.clubId);
  return !!buyer && buyer.balanceK >= deal.terms.cashK && startersOf(buyer).length === 5 && deal.playerIds.every((id) => getUserClub(state).players.some((p) => p.id === id && p.isStarter && !p.loan));
};

/** Vende o time todo ou só o núcleo. Do outro lado vêm os que perderam o lugar. */
export function sellOurLine(state: FmCareerState, id: string, scope: 'LINE' | 'CORE'): FmCareerState {
  const deal = speaking(state, id, 'CLUBE', 'VENDA');
  if (!deal || !saleReady(state, deal)) return state;
  const { next: moved, sale } = trade(state, deal, scope);
  let next = remember(moved, deal.clubId, 'FECHOU', deal.clubName);
  if (sale.board) next = noteBoard(next, sale.board, { kind: 'LINE' });
  next = save(shiftRivalry(next, deal.clubId, 18, lineWord('rixaVenda', { us: getUserClub(state).name, club: deal.clubName })), { ...deal, status: 'ASSINADA', came: sale.out.length, closedDay: absDay(state) });
  return tellLine(next, findLineDeal(next, id)!, { how: 'VENDIDA', priceK: sale.cashK, sale });
}

/** Quem gostaria de ir: o clube que chamou está bem acima do nosso. */
export const temptedBy = (state: FmCareerState, deal: LineDeal): RealPlayer[] => {
  const buyer = clubById(state, deal.clubId);
  return buyer && getUserClub(state).vrsRank - buyer.vrsRank >= 10 ? packOf(state, { clubId: state.userClubId, playerIds: deal.playerIds }).filter((p) => playerTemper(p) === 'AMBICIOSO') : [];
};
export const REFUSE_MORALE = { stays: 4, tempted: -6 } as const;
/** Clube no aperto que recusa dinheiro ouve da diretoria. */
export const refusalTrust = (state: FmCareerState, deal: LineDeal): number => (getUserClub(state).balanceK < payrollOf(getUserClub(state)) * 3 && deal.terms.cashK > payrollOf(getUserClub(state)) * 3 ? -3 : 0);
export function refuseLineOffer(state: FmCareerState, id: string): FmCareerState {
  const deal = findLineDeal(state, id);
  if (!deal || deal.status !== 'ABERTA' || deal.side !== 'VENDA') return state;
  const sad = new Set(temptedBy(state, deal).map((p) => p.id));
  const trust = refusalTrust(state, deal);
  const told = updateUserPlayers(state, (p) => (deal.playerIds.includes(p.id) ? { ...p, morale: pct(p.morale + (sad.has(p.id) ? REFUSE_MORALE.tempted : REFUSE_MORALE.stays)) } : p));
  return save(trust ? noteBoard(told, trust, { kind: 'LINE' }) : told, { ...deal, status: 'SAIMOS', closedDay: absDay(state) });
}

/** Pede mais, uma vez. Eles sobem, ficam onde estão ou desistem. */
export function askMoreForOurs(state: FmCareerState, id: string): FmCareerState {
  const deal = speaking(state, id, 'CLUBE', 'VENDA');
  if (!deal || deal.round) return state;
  const dice = hash01(`${state.userClubId}-${deal.id}-mais`);
  if (dice > 0.85) return save(state, { ...deal, round: 1, status: 'ESFRIOU', closedDay: absDay(state) });
  const cashK = dice < 0.55 ? deal.limitK : deal.terms.cashK;
  return save(state, say(state, { ...deal, round: 1, terms: { ...deal.terms, cashK } }, { by: 'ELES', code: dice < 0.55 ? 'SUBIU' : 'FIRME', valueK: cashK }));
}
