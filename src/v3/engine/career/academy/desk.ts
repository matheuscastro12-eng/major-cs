// O academy do clube da pessoa. Sozinho, o técnico dele cuida de tudo; cada hora investida acelera, e cada uma tem um preço.
import { ACADEMY_SIZE, kidAt, originOf } from '../../../data/academies.ts';
import type { AcademyProspect, RealPlayer } from '../../../data/realTeams.ts';
import { SEASON_WEEKS } from '../../../data/tournaments.ts';
import type { MapId } from '../../../types.ts';
import { clamp } from '../../career.ts';
import { GROW_TOPICS } from '../depth/growPlan.ts';
import { getDepth } from '../depth/state.ts';
import type { GrowTopic } from '../depth/types.ts';
import { absWeek, changeOverall, getUserClub, mean, staffLevel, startersOf, toFreeAgent, updateUserPlayers } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import type { AcademyDesk, AcademyKid, AcademyWorld } from './types.ts';
import { coachFive, createWorld, nextKid, paceOf, rivalKid, setSlot, slotOf, takenKids, weekRng } from './world.ts';

/** Cópia sem um dos campos. */
export function omit<T extends object, K extends keyof T>(from: T, key: K): Omit<T, K> {
  const copy: Partial<T> = { ...from };
  delete copy[key];
  return copy as Omit<T, K>;
}

// ─── Abrir ───────────────────────────────────────────────────────────────────

const newKid = (p: RealPlayer, abs: number): AcademyKid => ({ from: p.overall, since: abs, mine: 0, maps: 0, sum: 0 });
const emptyDesk = (clubId: string): AcademyDesk => ({ clubId, kids: {}, maps: {}, guests: [], talks: { abs: 0, n: 0 }, games: [], offers: [], listed: [], bids: {}, grads: {}, sold: {}, first: {} });

/** Quem não está emprestado e pode jogar pelo academy. */
export const atAcademy = (state: FmCareerState): AcademyProspect[] => { const away = new Set(getDepth(state).academyLoans.map((l) => l.prospectId)); return state.academy.filter((p) => !away.has(p.id)); };

/** Chama gente até haver cinco para jogar. Na abertura e na peneira do ano vêm garotos de verdade; no aperto, só quem completa. */
export function fillAcademy(state: FmCareerState, world: AcademyWorld, abs: number, extra = 0, cover = false): { state: FmCareerState; world: AcademyWorld; came: AcademyProspect[] } {
  const club = getUserClub(state), taken = takenKids(state), came: AcademyProspect[] = [];
  let next = world;
  for (let i = 0; atAcademy(state).length + came.length < ACADEMY_SIZE || came.length < extra; i++) {
    const have = [...atAcademy(state), ...came];
    const slots = Array.from({ length: ACADEMY_SIZE }, (_, slot) => ({ slot, kid: kidAt(club, slot, slotOf(next, club.id, slot)[0], cover) }));
    // Primeiro a função que falta.
    const { slot } = slots.find((x) => !have.some((p) => p.role === x.kid.role)) ?? slots[i % ACADEMY_SIZE];
    const kid = cover ? structuredClone(slots[slot].kid) : rivalKid(next, club, slot, abs);
    next = nextKid(next, club.id, slot, abs);
    if (!taken.has(kid.id)) came.push(kid);
  }
  return { state: came.length ? { ...state, academy: [...state.academy, ...came] } : state, world: next, came };
}

/**
 * O academy pronto para uso: o circuito e a mesa deste clube. A base que o save já tinha vira o time, e quem falta chega.
 * Save em dia volta na mesma referência.
 */
export function openAcademies(state: FmCareerState): FmCareerState {
  if (state.academies?.desk?.clubId === state.userClubId) return state;
  const abs = absWeek(state), club = getUserClub(state);
  let world = state.academies ?? createWorld(state), next = state;
  // Os reais do clube vêm todos, mesmo com a base cheia.
  for (let slot = 0; slot < ACADEMY_SIZE; slot++) {
    const [gen] = slotOf(world, club.id, slot), kid = kidAt(club, slot, gen);
    if (!kid.name || takenKids(next).has(kid.id)) continue;
    next = { ...next, academy: [...next.academy, rivalKid(world, club, slot, abs)] };
    world = nextKid(world, club.id, slot, abs);
  }
  const filled = fillAcademy(next, world, abs);
  const desk: AcademyDesk = { ...emptyDesk(club.id), kids: Object.fromEntries(filled.state.academy.map((p) => [p.id, newKid(p, abs)])) };
  return { ...filled.state, academies: { ...filled.world, desk } };
}

/** O time nunca fica com menos de cinco. */
export function coverAcademy(state: FmCareerState): FmCareerState {
  if (atAcademy(state).length >= ACADEMY_SIZE) return state;
  const filled = fillAcademy(state, academyWorld(state), absWeek(state), 0, true);
  // Quem chega cobre o empréstimo mais novo ainda sem substituto. Sem empréstimo em aberto, a vaga é dele.
  const open = getDepth(state).academyLoans.map((l) => l.prospectId).filter((id) => !coverOf(state, id));
  return filled.came.reduce<FmCareerState>((s, p) => { const cover = open.pop(); return setKid(s, p, { ...(cover && { cover }) }); }, { ...filled.state, academies: filled.world });
}
/** Quem está no academy só enquanto este garoto não volta. */
export const coverOf = (state: FmCareerState, loanedId: string): AcademyProspect | undefined => state.academy.find((p) => state.academies?.desk?.kids[p.id]?.cover === loanedId);
/** Vagas ocupadas. Substituto de emprestado não ocupa. */
export const academySize = (state: FmCareerState): number => state.academy.length - getDepth(state).academyLoans.filter((l) => coverOf(state, l.prospectId)).length;

/** O técnico foi embora: os garotos ficam no academy do clube antigo, que segue como o dos outros. */
export function leaveAcademies(state: FmCareerState): { world?: AcademyWorld; free: RealPlayer[] } {
  if (!state.academies) return { free: [] };
  const free: RealPlayer[] = [];
  const abs = absWeek(state);
  let world: AcademyWorld = { ...state.academies };
  for (const p of state.academy) {
    const from = originOf(p.id);
    // A vaga dele já rodou, ou ele veio de fora: quem existe de verdade segue no mercado.
    if (from?.clubId !== state.userClubId || slotOf(world, from.clubId, from.slot)[0] !== from.gen + 1) {
      if (p.name) free.push(toFreeAgent(omit(p, 'region')));
      continue;
    }
    // A semana de largada é a que devolve o nível em que ele está.
    const grown = p.overall - kidAt(getUserClub(state), from.slot, from.gen).overall;
    world = setSlot(world, from.clubId, from.slot, [from.gen, Math.max(1, abs - Math.floor(grown / paceOf(p)))]);
  }
  delete world.desk;
  return { world, free };
}

export const academyWorld = (state: FmCareerState): AcademyWorld => openAcademies(state).academies!;
export const academyDesk = (state: FmCareerState): AcademyDesk => academyWorld(state).desk!;
/** Toda mudança na mesa passa por aqui. Num save que ainda não tinha academy, ele nasce junto. */
export function withDesk(input: FmCareerState, change: Partial<AcademyDesk>): FmCareerState {
  const state = openAcademies(input);
  return { ...state, academies: { ...state.academies!, desk: { ...state.academies!.desk!, ...change } } };
}
export const kidLog = (state: FmCareerState, p: RealPlayer): AcademyKid => academyDesk(state).kids[p.id] ?? newKid(p, absWeek(state));
export const setKid = (state: FmCareerState, p: RealPlayer, change: Partial<AcademyKid>): FmCareerState => withDesk(state, { kids: { ...academyDesk(state).kids, [p.id]: { ...kidLog(state, p), ...change } } });
export const patchKid = (state: FmCareerState, id: string, change: (p: AcademyProspect) => AcademyProspect): FmCareerState => ({ ...state, academy: state.academy.map((p) => (p.id === id ? change(p) : p)) });

// ─── Horas da comissão ───────────────────────────────────────────────────────

/** Semanas que uma escolha dura antes de o técnico do academy voltar ao normal dele. */
export const CARE_WEEKS = 4;
export const MAX_GUESTS = 2;
export const TALK_GAP = 3;
export const TALK_MORALE = 10;
/** Cansaço que cada garoto no treino do principal deixa em cada titular, por semana. */
export const GUEST_FATIGUE = 1;
export const MAP_TOP = 20;
const MAP_STEP = 2;

export const academyHours = (state: FmCareerState): number => (staffLevel(state, 'ASSISTENTE_TATICO') >= 3 ? 4 : 3);
export function hoursUsed(state: FmCareerState): number {
  const { focus, guests, talks } = academyDesk(state), now = absWeek(state);
  return Number(!!focus && focus.until >= now) + guests.filter((g) => g.until >= now).length + (talks.abs === now ? talks.n : 0);
}
export const hoursLeft = (state: FmCareerState): number => Math.max(0, academyHours(state) - hoursUsed(state));

/** O foco da semana do time inteiro. O mesmo de novo renova o prazo; null devolve ao técnico do academy. */
export function setAcademyFocus(state: FmCareerState, topic: GrowTopic | null): FmCareerState {
  const { focus } = academyDesk(state), now = absWeek(state), on = !!focus && focus.until >= now;
  if (topic === null) return on ? withDesk(state, { focus: undefined }) : state;
  if ((!on && !hoursLeft(state)) || (on && focus.topic === topic && focus.until === now + CARE_WEEKS - 1)) return state;
  return withDesk(state, { focus: { topic, until: now + CARE_WEEKS - 1 } });
}
export const isGuest = (state: FmCareerState, id: string): boolean => academyDesk(state).guests.some((g) => g.id === id && g.until >= absWeek(state));
/** Põe um garoto para treinar com o principal, ou tira. */
export function toggleGuest(state: FmCareerState, id: string): FmCareerState {
  const now = absWeek(state), guests = academyDesk(state).guests.filter((g) => g.until >= now);
  if (guests.some((g) => g.id === id)) return withDesk(state, { guests: guests.filter((g) => g.id !== id) });
  if (guests.length >= MAX_GUESTS || !hoursLeft(state) || !atAcademy(state).some((p) => p.id === id)) return state;
  return withDesk(state, { guests: [...guests, { id, until: now + CARE_WEEKS - 1 }] });
}
export const canTalk = (state: FmCareerState, p: AcademyProspect): boolean => absWeek(state) - (kidLog(state, p).talk ?? -99) >= TALK_GAP;
/** Uma conversa: a moral dele sobe, e quem está animado aprende mais rápido. */
export function talkToKid(state: FmCareerState, id: string): FmCareerState {
  const p = state.academy.find((x) => x.id === id), now = absWeek(state);
  if (!p || !canTalk(state, p) || !hoursLeft(state)) return state;
  const { talks } = academyDesk(state);
  return withDesk(setKid(patchKid(state, id, (x) => ({ ...x, morale: clamp(x.morale + TALK_MORALE, 0, 100) })), p, { talk: now }), { talks: { abs: now, n: (talks.abs === now ? talks.n : 0) + 1 } });
}

// ─── Escalação ───────────────────────────────────────────────────────────────

/** Os cinco de hoje: os escolhidos que podem jogar e, no lugar de quem falta, os do técnico do academy. */
export function academyFive(state: FmCareerState): AcademyProspect[] {
  const kids = atAcademy(state), chosen = academyDesk(state).five;
  if (!chosen) return coachFive(kids);
  const five = kids.filter((p) => chosen.includes(p.id));
  return [...five, ...coachFive(kids.filter((p) => !five.includes(p)))].slice(0, ACADEMY_SIZE);
}
/** Troca um titular do academy por quem está no banco dele. */
export function swapAcademyFive(state: FmCareerState, inId: string, outId: string): FmCareerState {
  const five = academyFive(state).map((p) => p.id);
  if (five.includes(inId) || !five.includes(outId) || !atAcademy(state).some((p) => p.id === inId)) return state;
  return withDesk(state, { five: five.map((id) => (id === outId ? inId : id)) });
}
/** Garante minutos: ele entra no lugar de quem tem a mesma função, ou do mais fraco. */
export function giveMinutes(state: FmCareerState, id: string): FmCareerState {
  const p = state.academy.find((x) => x.id === id), five = academyFive(state);
  if (!p || five.some((x) => x.id === id)) return state;
  const out = five.find((x) => x.role === p.role) ?? [...five].sort((a, b) => a.overall - b.overall)[0];
  return out ? swapAcademyFive(state, id, out.id) : state;
}
export const letCoachPick = (state: FmCareerState): FmCareerState => (academyDesk(state).five ? withDesk(state, { five: undefined }) : state);
export const setAcademyMap = (state: FmCareerState, map: MapId | null): FmCareerState => withDesk(state, { map: map ?? undefined });

/** Pontos de força que o mapa trabalhado dá quando a escolha dele é nossa. */
export const mapEdge = (state: FmCareerState, map: MapId | undefined): number => ((map && academyDesk(state).maps[map]) || 0) / 5;
export const fivePower = (five: readonly RealPlayer[]): number => mean(five.map((p) => p.overall + (p.morale - 70) / 25));

// ─── Evolução ────────────────────────────────────────────────────────────────

/** O que cada investimento soma ao ritmo normal. */
export const CARE = { focus: 0.5, guest: 1, chosen: 0.25 } as const;
const BENCH = 0.6;
export interface KidOdds { /** Chance de subir um ponto nesta semana sem ninguém mexer em nada. */ alone: number; /** E com o que está valendo agora. */ now: number }

/** A chance da semana dos dois jeitos. Garoto emprestado evolui pelo clube em que está. */
export function kidOdds(state: FmCareerState, p: AcademyProspect): KidOdds {
  if (p.overall >= p.potential) return { alone: 0, now: 0 };
  const { focus, five } = academyDesk(state), now = absWeek(state), base = paceOf(p);
  const inOf = (list: readonly RealPlayer[]) => list.some((x) => x.id === p.id);
  const plays = inOf(academyFive(state));
  // A moral conta nos dois ritmos. O que uma conversa recente somou a ela é da pessoa.
  const mood = (value: number) => clamp((value - 70) / 100, -0.3, 0.3), talked = canTalk(state, p) ? 0 : TALK_MORALE;
  const care = (focus && focus.until >= now ? CARE.focus : 0) + (isGuest(state, p.id) ? CARE.guest : 0) + (five && plays ? CARE.chosen : 0) ;
  return { alone: base * (inOf(coachFive(atAcademy(state))) ? 1 : BENCH) * (1 + mood(p.morale - talked)), now: base * (plays ? 1 : BENCH) * (1 + mood(p.morale) + care) };
}

/** Pontos esperados numa temporada inteira nos dois ritmos, até o teto. */
export const seasonGain = (p: RealPlayer, chance: number): number => Math.min(p.potential - p.overall, chance * SEASON_WEEKS);

/** Uma semana de evolução. O mesmo sorteio serve aos dois ritmos: o que caiu entre um e outro veio do tempo investido. */
export function growKids(state: FmCareerState): FmCareerState {
  const { focus, guests } = academyDesk(state), now = absWeek(state);
  let next = state;
  for (const p of atAcademy(state)) {
    const { alone, now: chance } = kidOdds(state, p), rng = weekRng(state, `sobe-${p.id}`), roll = rng();
    if (roll >= chance) continue;
    next = patchKid(next, p.id, (x) => ({ ...x, ...changeOverall(x, 1, rng, focus && focus.until >= now ? GROW_TOPICS[focus.topic] : undefined) }));
    if (roll >= alone) next = setKid(next, p, { mine: kidLog(next, p).mine + 1 });
  }
  const tired = guests.filter((g) => g.until >= now && state.academy.some((p) => p.id === g.id)).length * GUEST_FATIGUE;
  return tired ? updateUserPlayers(next, (p) => (p.isStarter ? { ...p, fatigue: clamp(p.fatigue + tired, 0, 100) } : p)) : next;
}
/** O mapa escolhido rende; os outros esfriam. */
export function trainMap(state: FmCareerState): FmCareerState {
  const { map, maps } = academyDesk(state);
  if (!map && !Object.keys(maps).length) return state;
  const after = Object.fromEntries(Object.entries({ ...maps, ...(map && { [map]: maps[map] ?? 0 }) }).map(([id, v]) => [id, id === map ? Math.min(MAP_TOP, v! + MAP_STEP) : Math.max(0, v! - 1)]).filter(([, v]) => v));
  return withDesk(state, { maps: after });
}

/** O que falta para subir: distância até o titular mais fraco do principal. Zero ou menos: já briga por vaga. */
export function gapToMain(state: FmCareerState, p: RealPlayer): { gap: number; rival: RealPlayer } | null {
  const [rival] = [...startersOf(getUserClub(state))].sort((a, b) => a.overall - b.overall);
  return rival ? { gap: rival.overall - p.overall, rival } : null;
}
/** Perto o bastante para ser reserva útil e entrar em jogo. */
export const READY_GAP = 2;
export const isReady = (state: FmCareerState, p: RealPlayer): boolean => (gapToMain(state, p)?.gap ?? 99) <= READY_GAP;
