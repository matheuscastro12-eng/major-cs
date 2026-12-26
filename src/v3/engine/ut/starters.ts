// Com quem o clube começa: três colegas de um clube de verdade, que já chegam entrosados, e um técnico que joga do jeito de
// quem dá a cara ao trio.
import { makeRng, pick, shuffle } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { PLAYER_RATINGS, PLAYER_ROLES } from '../../data/realTeams.ts';
import type { PlayerRole, StyleHabit } from '../../types.ts';
import { HABIT_OF, HABITS } from '../coach.ts';
import { averageOverall, UT_CARD_CATALOG } from './cards.ts';
import { languagesOf, UT_COACHES } from './chemistry.ts';
import type { UtCoach } from './chemistry.ts';
import type { UtCardTemplate } from './types.ts';

export interface StarterCore {
  clubId: string;
  /** Na ordem de PLAYER_ROLES. */
  cards: UtCardTemplate[];
  /** O que um deles faz bem acima de quem joga na mesma função, por round, na estatística pública. */
  lead: { nick: string; habit: StyleHabit; value: number; usual: number };
  /** Livre, do estilo que vive desse hábito. */
  coach: UtCoach;
}

const BASE = UT_CARD_CATALOG.filter((t) => t.rarity === 'BASE');
/** De 70 para cima as trilhas de evolução aceitam: toda carta do clube novo tem para onde subir. */
const MODEST = BASE.filter((t) => t.overall >= 70 && t.overall <= 78);
/** Média de todo quinteto inicial: escolher um trio é escolher gente e estilo, não força. */
const LEVEL = 73;
/** Desvios acima do normal da função para o hábito dar a cara do trio. */
const STANDS_OUT = 0.8;

const nativeOf = (t: UtCardTemplate) => languagesOf(t)[0];
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/** Por função, o normal de cada hábito e quanto ele varia de um jogador para outro. */
const normals = () => Object.fromEntries(PLAYER_ROLES.map((role) => {
  const rows = BASE.flatMap((t) => { const own = PLAYER_RATINGS[t.playerId]?.h; return own && t.role === role ? [own] : []; });
  return [role, HABITS.map((_, h) => {
    const usual = mean(rows.map((own) => own[h]));
    return { usual, spread: Math.sqrt(mean(rows.map((own) => (own[h] - usual) ** 2))) };
  })];
})) as Record<PlayerRole, { usual: number; spread: number }[]>;

/** Os quintetos que o trio fecha com dois de outros clubes que falam a língua dele, na média de todo clube novo. */
function fivesOf(cards: UtCardTemplate[]): UtCardTemplate[][] {
  const [first, second] = PLAYER_ROLES.filter((role) => !cards.some((t) => t.role === role))
    .map((role) => MODEST.filter((t) => t.role === role && t.realClubId !== cards[0].realClubId && nativeOf(t) === nativeOf(cards[0])));
  return first.flatMap((a) => second.map((b) => [...cards, a, b])).filter((five) => averageOverall(five) === LEVEL);
}

/** Todo trio de colegas que fala a mesma língua, em três funções diferentes, com alguém que foge do normal. */
function findCores(): StarterCore[] {
  const usual = normals();
  const leadOf = (cards: UtCardTemplate[]) => cards.flatMap((t) => (PLAYER_RATINGS[t.playerId]?.h ?? []).map((value, h) => {
    const normal = usual[t.role][h];
    return { nick: t.nick, habit: HABITS[h], value: value / 1000, usual: normal.usual / 1000, above: (value - normal.usual) / normal.spread };
  })).sort((a, b) => b.above - a.above)[0];
  const clubs = new Set(MODEST.map((t) => t.realClubId));
  clubs.delete('free-agent');
  return [...clubs].flatMap((clubId) => {
    const list = PLAYER_ROLES.flatMap((role) => MODEST.filter((t) => t.role === role && t.realClubId === clubId));
    return list.flatMap((a, i) => list.slice(i + 1).flatMap((b, j) => list.slice(i + j + 2).flatMap((c) => {
      const cards = [a, b, c], language = nativeOf(a);
      if (a.role === b.role || b.role === c.role || cards.some((t) => nativeOf(t) !== language)) return [];
      const lead = leadOf(cards);
      if (!lead || lead.above < STANDS_OUT || !fivesOf(cards).length) return [];
      const coaches = UT_COACHES.filter((x) => HABIT_OF[x.style] === lead.habit);
      return [{ clubId, cards, lead, coach: coaches.find((x) => x.languages.includes(language)) ?? coaches[0] }];
    })));
  });
}
let known: StarterCore[] | undefined;

/**
 * Três trios de clubes diferentes, um por hábito: os estilos deles se vencem em círculo. O primeiro fala a língua de quem
 * joga (`speaks`, em duas letras), quando existe um assim. `shows` diz de quem há retrato: sem as três fotos, o trio só entra
 * se não houver outro.
 */
export function starterCores(seed: number, { speaks, shows = () => true }: { speaks?: string; shows?: (nick: string) => boolean } = {}): StarterCore[] {
  const all = shuffle(makeRng(seed), (known ??= findCores()));
  const seen = all.filter((x) => x.cards.every((t) => shows(t.nick)));
  const home = speaks && seen.find((x) => nativeOf(x.cards[0]).startsWith(speaks));
  const cores = home ? [home] : [];
  for (const habit of HABITS) {
    const free = (x: StarterCore) => x.lead.habit === habit && cores.every((c) => c.lead.habit !== habit && c.clubId !== x.clubId);
    const core = seen.find(free) ?? all.find(free);
    if (core) cores.push(core);
  }
  return cores;
}

/** As dez cartas do clube novo: o trio, quem completa o quinteto e uma reserva por função, que não passa do titular. */
export function starterCards({ cards }: StarterCore, rng: Rng): UtCardTemplate[] {
  const five = pick(rng, fivesOf(cards));
  return [...five, ...five.map((x) => pick(rng, MODEST.filter((t) => t.role === x.role && !five.includes(t) && t.overall <= x.overall)))];
}
