// Como um time costuma jogar, lido de quem está nele. É a mesma leitura na Carreira, no Solo e no Ultimate: a pessoa leva
// os números dela para qualquer camisa. Tudo o que decide o estilo aparece para quem vai escolher a resposta.
import { PLAYER_RATINGS, PLAYER_ROLES, REAL_CLUBS } from '../data/realTeams.ts';
import type { PlayerAttributes, PlayerRole, StyleNumbers, TeamStyle } from '../types.ts';
import { ATTR } from './career.ts';
import { HABITS, HABIT_OF, TEAM_STYLES } from './coach.ts';
import * as exact from './exact.ts';

/** Um titular, do jeito que qualquer modo o conhece. `id` é a chave do jogador real, quando ele é um. */
export interface StyleSource { id: string; nick: string; role: PlayerRole; attributes: PlayerAttributes }

export interface StyleRead {
  style: TeamStyle;
  /** Quem mais faz o que dá a cara do time. null quando nada foge do normal: o time joga o padrão. */
  lead: Pick<StyleSource, 'id' | 'nick' | 'role'> | null;
  /** null com menos de quatro titulares com estatística pública: aí o estilo vem da ficha, e a tela diz isso. */
  numbers: StyleNumbers | null;
}

/** Onde cada hábito aparece na ficha: mira; posição e sangue-frio; granada e comando. */
const SHEET: readonly (readonly number[])[] = [
  [ATTR.AIM, ATTR.REFLEXO], [ATTR.POSICIONAMENTO, ATTR.CLUTCH, ATTR.MENTAL], [ATTR.UTILITARIO, ATTR.COMUNICACAO, ATTR.LIDERANCA],
];
/** Titulares com estatística para o time ter número. Com menos, quase metade da conta seria palpite. */
const ENOUGH = 4;
/** Desvios acima do normal para o time ter cara própria. */
const OWN_STYLE = 0.35;

const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const spread = (list: number[]) => Math.sqrt(mean(list.map((v) => exact.pow(v - mean(list), 2))));
const byRole = <T>(make: (role: PlayerRole) => T) => Object.fromEntries(PLAYER_ROLES.map((r) => [r, make(r)])) as Record<PlayerRole, T>;

/** Os titulares do circuito, e quanto cada um está acima da média do próprio time. */
const TEAMS = REAL_CLUBS.map(({ players }) => {
  const five = players.filter((p) => p.isStarter), level = mean(five.map((p) => p.overall));
  return five.map((p) => ({ ...p, above: p.overall - level, own: PLAYER_RATINGS[p.id]?.h }));
});

/**
 * Os três números de cada jogador e o normal de quem faz aquela função e pesa aquilo no próprio time, a cada mil rounds.
 * A estrela abre mais rounds que o quinto homem em qualquer lugar: sem descontar isso, todo quinteto de estrelas correria.
 */
const NUMBERS = new Map(PLAYER_ROLES.flatMap((role) => {
  const same = TEAMS.flat().flatMap(({ id, role: r, above, own }) => (own && r === role ? [{ id, above, own }] : []));
  const above = mean(same.map((p) => p.above));
  const lines = HABITS.map((_, h) => {
    const usual = mean(same.map((p) => p.own[h]));
    return { usual, slope: mean(same.map((p) => (p.above - above) * (p.own[h] - usual))) / mean(same.map((p) => exact.pow(p.above - above, 2))) };
  });
  // Inteiro, como a estatística: a soma dos cinco dá o mesmo número em qualquer ordem.
  return same.map((p) => [p.id, lines.map(({ usual, slope }, h) => ({ value: p.own[h], usual: Math.round(usual + slope * (p.above - above)) }))] as const);
}));

/** Por round, somando os cinco. */
function numbersOf(five: Pick<StyleSource, 'id'>[]): StyleNumbers | null {
  const known = five.flatMap((p) => { const own = NUMBERS.get(p.id); return own ? [own] : []; });
  if (known.length < ENOUGH) return null;
  const sum = (h: number, of: 'value' | 'usual') => (mean(known.map((own) => own[h][of])) * five.length) / 1000;
  return Object.fromEntries(HABITS.map((habit, h) => [habit, { value: sum(h, 'value'), usual: sum(h, 'usual') }])) as StyleNumbers;
}
const off = (numbers: StyleNumbers) => HABITS.map((h) => numbers[h].value - numbers[h].usual);

type Sheet = Pick<StyleSource, 'role' | 'attributes'>;
/** Para onde a ficha pende, sem o nível: nota alta em tudo não é estilo. */
const lean = (a: PlayerAttributes) => SHEET.map((at) => mean(at.map((i) => a[i])) - mean(a));
/** Para onde pende a ficha normal de cada função, dentro de um grupo. */
export const usualLean = (group: Sheet[]) => byRole((role) => {
  const same = group.filter((p) => p.role === role).map((p) => lean(p.attributes));
  return HABITS.map((_, h) => mean(same.map((l) => l[h])));
});
const PRO_LEAN = usualLean(TEAMS.flat());
const leanOf = (five: Sheet[], usual = PRO_LEAN) => HABITS.map((_, h) => mean(five.map((p) => lean(p.attributes)[h] - usual[p.role][h])));

/** O quanto os times do circuito variam em cada conta. É o que deixa as três na mesma régua. */
const NUMBER_SPREAD = HABITS.map((_, h) => spread(TEAMS.flatMap((five) => { const n = numbersOf(five); return n ? [off(n)[h]] : []; })));
const LEAN_SPREAD = HABITS.map((_, h) => spread(TEAMS.map((five) => leanOf(five)[h])));

/** O jeito de jogar do quinteto: o hábito que mais passa do normal, se passar o bastante. `usual` é a ficha normal do grupo de onde ele saiu. */
export function readTeam(five: StyleSource[], usual = PRO_LEAN): StyleRead {
  const numbers = numbersOf(five);
  const edges = numbers ? off(numbers).map((v, h) => v / NUMBER_SPREAD[h]) : leanOf(five, usual).map((v, h) => v / LEAN_SPREAD[h]);
  const top = edges.indexOf(Math.max(...edges));
  if (!(edges[top] >= OWN_STYLE)) return { style: 'PADRAO', lead: null, numbers };
  const does = (p: StyleSource) => (numbers ? NUMBERS.get(p.id)?.[top].value ?? 0 : mean(SHEET[top].map((i) => p.attributes[i])));
  const [{ id, nick, role }] = [...five].sort((a, b) => does(b) - does(a) || (a.id < b.id ? -1 : 1));
  return { style: TEAM_STYLES.find((s) => HABIT_OF[s] === HABITS[top])!, lead: { id, nick, role }, numbers };
}
