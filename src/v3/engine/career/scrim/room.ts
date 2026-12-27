// Combinar treino: responder a uma oferta, publicar um pedido, desmarcar, e a fama que isso deixa no grupo.
import { makeRng, shuffle } from '../../../../engine/rng.ts';
import { MAP_IDS } from '../../../data/maps.ts';
import { livePlay } from '../depth/ownPlays.ts';
import type { RealClub } from '../../../data/realTeams.ts';
import type { MapId } from '../../../types.ts';
import { clamp, hashSeed } from '../../career.ts';
import { canRunSchedule } from '../depth/staff.ts';
import { getMapPlaybook } from '../depth/playbook.ts';
import { raiseKnowledge } from '../depth/scouting.ts';
import { getDepth, pct, withDepth } from '../depth/state.ts';
import type { ScrimResult, TrainingBlock, WeekBlocks } from '../depth/types.ts';
import { absDay, freeDays, getDiary } from '../diary.ts';
import { absWeek, benchOf, clubById, drawKey, getUserClub, isBuilding, rungOf, startersOf } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { canEnter, getRoom, groupClubs, groupFeed, HOURS, LINES, membersNow, ownTier, scrimGroups, SCRIM_TIERS, tierOf } from './groups.ts';
import type { ScrimAim, ScrimDate, ScrimMsg, ScrimRoom, ScrimSetup, ScrimTier } from './types.ts';

/** O que cada atitude faz com a reputação de treino. */
export const TRUST = { done: 2, hidden: -1, ahead: -6, sameDay: -12, shared: -10 } as const;
/** Semanas em que um clube que se sentiu passado para trás não treina com a gente. */
const COLD = { cancel: 2, shared: 6 };
export const SHARED_WEEKS = COLD.shared;
/** O que a troca de informação ensina de cada titular do próximo adversário. */
export const SHARED_KNOWLEDGE = 8;
export const MAX_CALLS = 2;

const patchRoom = (state: FmCareerState, change: Partial<ScrimRoom>): FmCareerState => withDepth(state, { scrimRoom: { ...getRoom(state), ...change } });
const shiftTrust = (state: FmCareerState, by: number): FmCareerState => patchRoom(state, { trust: pct(getRoom(state).trust + by) });
const setCold = (state: FmCareerState, clubId: string, weeks: number): FmCareerState =>
  patchRoom(state, { cold: { ...getRoom(state).cold, [clubId]: absWeek(state) + weeks } });
export const isCold = (state: FmCareerState, clubId: string): boolean => (getRoom(state).cold?.[clubId] ?? 0) > absWeek(state);

const putBlock = (state: FmCareerState, day: number, block: TrainingBlock): FmCareerState => {
  const { schedule } = getDepth(state);
  return withDepth(state, { schedule: { ...schedule, blocks: schedule.blocks.map((b, i) => (i === day ? { ...block } : b)) as WeekBlocks } });
};
const blockOn = (state: FmCareerState, day: number): TrainingBlock => getDepth(state).schedule.blocks[day];

/** Uma fala com o nosso clube. A frase gira: a mesma só volta depois das outras do tipo. */
function say(state: FmCareerState, msg: Omit<ScrimMsg, 'id' | 'v' | 'day' | 'minute'> & Partial<Pick<ScrimMsg, 'minute'>>): FmCareerState {
  const { talk } = getRoom(state);
  const day = getDiary(state).day;
  const last = Math.max(8 * 60, ...groupFeed(state, msg.tier).filter((m) => m.day === day).map((m) => m.minute));
  const line: ScrimMsg = {
    ...msg, id: `${absWeek(state)}-n${state.nextSerial}`, v: (hashSeed(`${drawKey(state)}-${msg.kind}`) + state.nextSerial) % LINES[msg.kind],
    day, minute: Math.min(24 * 60 - 1, msg.minute ?? last + 3),
  };
  return patchRoom({ ...state, nextSerial: state.nextSerial + 1 }, { talk: [...talk, line].slice(-30) });
}

// ─── O que está marcado ──────────────────────────────────────────────────────

export const scrimDates = (state: FmCareerState): ScrimDate[] => getRoom(state).dates.filter((d) => d.absWeek === absWeek(state));
/** Dias úteis de hoje em diante em que cabe um treino novo. */
export const openScrimDays = (state: FmCareerState): number[] =>
  (!isBuilding(state) && canRunSchedule(state) ? freeDays(state).filter((d) => !scrimDates(state).some((x) => x.day === d)) : []);

/** Quem pode entrar no lugar de um titular. */
export const scrimBench = (state: FmCareerState) => benchOf(getUserClub(state));

/** O combinado serve para este mapa e este elenco? */
export function validSetup(state: FmCareerState, mapId: MapId, s: ScrimSetup): boolean {
  const five = startersOf(getUserClub(state)).map((p) => p.id);
  if (s.aim === 'PLAY') {
    const { plays } = getMapPlaybook(state, mapId);
    return !!s.playId && s.open && livePlay(state, s.playId)?.mapId === mapId && [...plays.TR, ...plays.CT].includes(s.playId);
  }
  if (s.aim === 'PAIR') return !!s.pair && s.pair[0] !== s.pair[1] && s.pair.every((id) => five.includes(id));
  if (s.aim === 'BENCH') return !!s.bench && five.includes(s.bench.outId) && scrimBench(state).some((p) => p.id === s.bench!.inId);
  return true;
}
/** O mesmo treino, só com o livro do mapa. */
export const plainSetup = ({ open, hour, calls }: ScrimSetup): ScrimSetup => ({ aim: 'BOOK', open, hour, ...(calls && { calls }) });
/** O combinado como vale hoje: se a dupla, o reserva ou a jogada já não servem, treina o livro. */
export const soundSetup = (state: FmCareerState, mapId: MapId, s: ScrimSetup): ScrimSetup => (validSetup(state, mapId, s) ? s : plainSetup(s));
export const scrimAims = (state: FmCareerState): ScrimAim[] =>
  ['BOOK', 'PLAY', 'CALLS', 'PISTOL', 'RETAKE', 'ECO', 'PAIR', ...(scrimBench(state).length ? ['BENCH' as const] : [])];

/** Muda o que se treina num dia marcado, antes de ele começar. */
export function planScrim(state: FmCareerState, day: number, setup: ScrimSetup): FmCareerState {
  const block = blockOn(state, day);
  if (!block.scrim || block.scrim.calls?.length || !openTo(state, day) || !validSetup(state, block.mapId!, setup)) return state;
  return putBlock(state, day, { ...block, scrim: { ...setup, hour: block.scrim.hour } });
}
const openTo = (state: FmCareerState, day: number) => freeDays(state).includes(day) && scrimDates(state).some((d) => d.day === day);

/** O técnico entra no meio do treino. Fica gravado: sair da tela não desfaz. */
export function callScrim(state: FmCareerState, day: number, call: NonNullable<ScrimSetup['calls']>[number]): FmCareerState {
  const block = blockOn(state, day);
  const calls = block.scrim?.calls ?? [];
  if (!block.scrim || day !== getDiary(state).day || !openTo(state, day) || calls.length >= MAX_CALLS || call.after < 1 || call.after > 23 || call.after <= (calls.at(-1)?.after ?? 0)) return state;
  return putBlock(state, day, { ...block, scrim: { ...block.scrim, calls: [...calls, call] } });
}

// ─── Fechar ──────────────────────────────────────────────────────────────────

/** Chance de um clube topar: reputação, nossa posição perto da dele e o que já se treinou junto. */
export function yesChance(state: FmCareerState, club: RealClub, answering: boolean): number {
  const gap = rungOf(getUserClub(state).vrsRank) - rungOf(club.vrsRank);
  const known = getDepth(state).scrims.some((r) => r.opponentId === club.id);
  return clamp(0.55 + (getRoom(state).trust - 60) * 0.007 - gap * 0.012 + (state.hltv.fanSupport - 50) * 0.002 + (known ? 0.08 : 0) + (answering ? 0.25 : 0), 0.05, 0.97);
}
/** Por que não: a frase diz o motivo que mais pesou. */
function refusal(state: FmCareerState, club: RealClub): 'CLOSED' | 'TRUST' | 'LEVEL' | 'BUSY' {
  if (club.id === state.nextOpponentId) return 'CLOSED';
  if (isCold(state, club.id) || getRoom(state).trust < 40) return 'TRUST';
  return rungOf(getUserClub(state).vrsRank) - rungOf(club.vrsRank) > 10 ? 'LEVEL' : 'BUSY';
}
const agrees = (state: FmCareerState, club: RealClub, topic: string, answering: boolean): boolean =>
  club.id !== state.nextOpponentId && !isCold(state, club.id) && makeRng(hashSeed(`${drawKey(state)}-${absWeek(state)}-${topic}-${club.id}`))() < yesChance(state, club, answering);

function book(state: FmCareerState, tier: ScrimTier, clubId: string, day: number, mapId: MapId, setup: ScrimSetup): FmCareerState {
  const dates = [...getRoom(state).dates, { absWeek: absWeek(state), day, clubId, tier, before: blockOn(state, day) }];
  return putBlock(patchRoom(state, { dates }), day, { kind: 'SCRIM', mapId, opponentId: clubId, scrim: setup });
}

/** As ofertas do grupo que ainda dá para fechar, dos outros e as respostas ao nosso pedido. */
export function openOffers(state: FmCareerState, tier: ScrimTier): ScrimMsg[] {
  if (!canEnter(state, tier)) return [];
  const days = openScrimDays(state);
  const feed = groupFeed(state, tier);
  const answered = new Set(feed.flatMap((m) => m.re ?? []));
  return feed.filter((m) => m.open && days.includes(m.on!) && !answered.has(m.id));
}

/** Fecha uma oferta. Quem respondeu ao nosso pedido já topou; quem só ofereceu ainda decide. */
export function takeOffer(state: FmCareerState, msgId: string, mapId: MapId, plan: Omit<ScrimSetup, 'hour' | 'calls'>): { state: FmCareerState; booked: boolean } {
  const offer = scrimGroups(state).flatMap((g) => openOffers(state, g.tier)).find((m) => m.id === msgId);
  const club = offer && clubById(state, offer.from);
  const setup: ScrimSetup = { ...plan, hour: offer?.hour ?? HOURS[3] };
  if (!offer || !club || !offer.maps!.includes(mapId) || !validSetup(state, mapId, setup)) return { state, booked: false };
  const about = { tier: offer.tier, on: offer.on, hour: offer.hour, maps: [mapId] };
  const ours = say(state, { ...about, from: state.userClubId, kind: 'DEAL', them: club.id, re: offer.id });
  if (offer.kind === 'OFFER' && !agrees(state, club, offer.id, true)) return { state: say(ours, { tier: offer.tier, from: club.id, kind: refusal(state, club) }), booked: false };
  const said = offer.kind === 'OFFER' ? say(ours, { ...about, from: club.id, kind: 'YES' }) : ours;
  return { state: book(said, offer.tier, club.id, offer.on!, mapId, setup), booked: true };
}

export const canAsk = (state: FmCareerState): boolean => getRoom(state).askedDay !== absDay(state) && openScrimDays(state).length > 0;

/** Publica um pedido no grupo. Até três clubes respondem: topam, propõem outro mapa ou hora, ou dizem por que não. */
export function askScrim(state: FmCareerState, tier: ScrimTier, ask: { day: number; hour: number; mapId: MapId; aim: ScrimAim }): FmCareerState {
  if (!canAsk(state) || !canEnter(state, tier) || !openScrimDays(state).includes(ask.day)) return state;
  const rng = makeRng(hashSeed(`${drawKey(state)}-${absDay(state)}-pedido-${tier}`));
  const about = { tier, on: ask.day, hour: ask.hour };
  let next = patchRoom(say(state, { ...about, from: state.userClubId, kind: 'ASK', maps: [ask.mapId], aim: ask.aim }), { askedDay: absDay(state) });
  for (const club of shuffle(rng, groupClubs(state, tier)).slice(0, 3)) {
    const roll = rng();
    if (!agrees(state, club, `pedido-${absDay(state)}`, false)) next = say(next, { tier, from: club.id, kind: refusal(state, club) });
    else if (roll < 0.65) next = say(next, { ...about, from: club.id, kind: 'YES', maps: [ask.mapId], open: true });
    else {
      const maps = MAP_IDS.filter((id) => id !== ask.mapId);
      next = say(next, { tier, from: club.id, kind: 'OTHER', on: ask.day, hour: HOURS.filter((h) => h !== ask.hour)[Math.floor(rng() * (HOURS.length - 1))], maps: [maps[Math.floor(rng() * maps.length)]], open: true });
    }
  }
  return next;
}

// ─── Desmarcar ───────────────────────────────────────────────────────────────

/** O que desmarcar custa hoje. Quem virou adversário da semana entende. */
export const cancelCost = (state: FmCareerState, date: Pick<ScrimDate, 'day' | 'clubId'>): number =>
  (date.clubId === state.nextOpponentId ? 0 : date.day <= getDiary(state).day ? TRUST.sameDay : TRUST.ahead);

function breakDate(state: FmCareerState, date: ScrimDate): FmCareerState {
  const cost = cancelCost(state, date);
  const next = say(shiftTrust(patchRoom(state, { dates: getRoom(state).dates.filter((d) => d !== date) }), cost), { tier: date.tier, from: state.userClubId, kind: 'WE_CANCEL', them: date.clubId, on: date.day });
  return cost ? setCold(next, date.clubId, COLD.cancel) : next;
}
/** Desmarca e devolve o treino que estava no dia. */
export function cancelScrim(state: FmCareerState, day: number): FmCareerState {
  const date = scrimDates(state).find((d) => d.day === day);
  return date && freeDays(state).includes(day) ? putBlock(breakDate(state, date), day, date.before) : state;
}
/** Trocar o treino do dia também desmarca: a data que a agenda não tem mais cai. */
export function dropBroken(state: FmCareerState): FmCareerState {
  const free = freeDays(state);
  return scrimDates(state).filter((d) => free.includes(d.day) && !(blockOn(state, d.day).scrim && blockOn(state, d.day).opponentId === d.clubId)).reduce(breakDate, state);
}

/** A data tomou o dia de uma semana só: a agenda que se repete volta. */
export function returnDays(state: FmCareerState): FmCareerState {
  const { dates } = getRoom(state), { back = [] } = getDepth(state).schedule;
  if (!dates.length && !back.length) return state;
  const now = back.reduce((s, b) => putBlock(s, b.day, b.block), dates.reduce((s, d) => (blockOn(s, d.day).scrim ? putBlock(s, d.day, d.before) : s), state));
  const schedule = { ...getDepth(now).schedule };
  delete schedule.back;
  return patchRoom(withDepth(now, { schedule }), { dates: [] });
}

/** Segunda: a lista de cada grupo fecha, e a conversa começa de novo. */
export function openScrimWeek(state: FmCareerState): FmCareerState {
  const own = tierOf(getUserClub(state).vrsRank), i = SCRIM_TIERS.indexOf(own), now = absWeek(state);
  const tiers = SCRIM_TIERS.filter((_, at) => Math.abs(at - i) <= 1);
  const { cold } = getRoom(state);
  return patchRoom(state, {
    week: { abs: now, own, clubs: Object.fromEntries(tiers.map((t) => [t, membersNow(state, t)])) }, talk: [],
    ...(cold && { cold: Object.fromEntries(Object.entries(cold).filter(([, until]) => until > now)) }),
  });
}

// ─── Depois ──────────────────────────────────────────────────────────────────

/** O treino aconteceu: o outro clube escreve, e a palavra cumprida conta. */
export function closeDate(state: FmCareerState, day: number, result: ScrimResult, open: boolean): FmCareerState {
  const date = scrimDates(state).find((d) => d.day === day && d.clubId === result.opponentId);
  if (!date) return state;
  return shiftTrust(say(state, { tier: date.tier, from: date.clubId, kind: 'AFTER', them: state.userClubId, maps: [result.mapId], score: [result.roundsOpponent, result.roundsUser] }), TRUST.done + (open ? 0 : TRUST.hidden));
}

const setReport = (state: FmCareerState, id: string, kept: 'KEPT' | 'SHARED'): FmCareerState =>
  withDepth(state, { scrims: getDepth(state).scrims.map((r) => (r.id === id && r.report ? { ...r, report: { ...r.report, kept } } : r)) });

/** Dá para trocar o que se viu deles por informação do próximo adversário? */
export const canShare = (state: FmCareerState, r: ScrimResult): boolean =>
  !!r.report && !r.report.kept && r.absWeek === absWeek(state) && !!state.nextOpponentId && state.nextOpponentId !== r.opponentId && state.lastMatchAbsWeek !== absWeek(state);

/** Guardar segredo, ou passar adiante o que se viu em troca do que sabem do próximo rival. O grupo descobre. */
export function answerScrim(state: FmCareerState, id: string, choice: 'KEPT' | 'SHARED'): FmCareerState {
  const r = getDepth(state).scrims.find((x) => x.id === id);
  if (!r || !canShare(state, r)) return state;
  const next = setReport(state, id, choice);
  if (choice === 'KEPT') return next;
  const rival = clubById(state, state.nextOpponentId!);
  const learned = rival ? raiseKnowledge(next, Object.fromEntries(startersOf(rival).map((p) => [p.id, SHARED_KNOWLEDGE]))) : next;
  return say(setCold(shiftTrust(learned, TRUST.shared), r.opponentId, COLD.shared), { tier: r.report!.tier ?? ownTier(state), from: r.opponentId, kind: 'LEAKED', them: state.userClubId });
}
