// Um treino de 24 rounds, sem 3D: doze de cada lado, até o fim, mesmo com treze feitos. Empate existe e não há prorrogação.
// Cada round tem o próprio sorteio: a intervenção do técnico muda só o que vem depois dela.
import { makeRng, shuffle, weightedIndex } from '../../../../engine/rng.ts';
import type { Rng } from '../../../../engine/rng.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import type { Side } from '../../../types.ts';
import { hashSeed } from '../../career.ts';
import { HALFTIME_AFTER_ROUND, REGULATION_ROUNDS } from '../../overtime.ts';
import { rateLine } from '../scoreboard.ts';
import { mean } from '../shared.ts';
import type { ScrimEnd, ScrimKill, ScrimLine, ScrimRound, ScrimSetup, ScrimSpot } from './types.ts';

export type ScrimPlayer = Pick<RealPlayer, 'id' | 'nick' | 'stats' | 'overall'>;
export interface ScrimInput {
  seed: string;
  us: readonly ScrimPlayer[];
  them: readonly ScrimPlayer[];
  setup: ScrimSetup;
  /** O livro do mapa: as jogadas de cada lado, com o domínio e o bomb. */
  book: Record<Side, { id: string; level: number; site: 'A' | 'B' | null }[]>;
  /** Parte das entradas deles que vai no A. */
  attackA: number;
}
export interface ScrimSim { start: Side; rounds: ScrimRound[]; score: [us: number, them: number]; lines: ScrimLine[] }

/** Pontos de força por unidade de logit num round: seis pontos dão 73% do mapa, como nos jogos do circuito. */
const PER_LOGIT = 24;
const FORM = 0.35;
const CT_EDGE = 0.08;
const RICH = 1;
/** Com a bomba plantada quem é CT sai atrás; sem ela, sai na frente. */
const PLANTED = 0.7;
/** Parar e corrigir ajusta os rounds seguintes. Repetir avisa o rival do que vem. */
const FIXED = 0.22;
const WARNED = -0.3;
export const REPEATS = 2;

const other = (side: Side): Side => (side === 'TR' ? 'CT' : 'TR');
/** O round dentro da metade, de 1 a 12. */
const inHalf = (round: number) => ((round - 1) % HALFTIME_AFTER_ROUND) + 1;
/** Rounds de pistol: os dois de sempre, ou os que os times combinam repetir. */
const isPistol = (aim: ScrimSetup['aim'], round: number) => (aim === 'PISTOL' ? inHalf(round) % 3 === 1 : inHalf(round) === 1);
/** No treino de eco, eles economizam no 4 e no 5 de cada metade, e nós no 8 e no 9. */
const agreedPoor = (aim: ScrimSetup['aim'], round: number): 'US' | 'THEM' | null => (aim !== 'ECO' ? null : [4, 5].includes(inHalf(round)) ? 'THEM' : [8, 9].includes(inHalf(round)) ? 'US' : null);

/** Quem cai e quem derruba. O último a cair num round limpo é sempre do lado que perdeu. */
function duel(rng: Rng, us: readonly ScrimPlayer[], them: readonly ScrimPlayer[], won: boolean, close: boolean): ScrimKill[] {
  const [winners, losers] = won ? [us, them] : [them, us];
  const wiped = rng() < 0.74;
  const lost = wiped ? losers.length : 2 + Math.floor(rng() * 3);
  const paid = Math.min(winners.length - 1, Math.floor(rng() * (close ? 5 : 3.6)));
  const order = shuffle(rng, [...Array.from({ length: lost - 1 }, () => false), ...Array.from({ length: paid }, () => true)]);
  const alive = { w: [...winners], l: [...losers] };
  return [...order, false].map((onWinner): ScrimKill => {
    const [victims, killers] = onWinner ? [alive.w, alive.l] : [alive.l, alive.w];
    const [dead] = victims.splice(Math.floor(rng() * victims.length), 1);
    const by = killers[weightedIndex(rng, killers.map((p) => Math.max(0.3, p.stats.rating) ** 2))];
    const helpers = killers.filter((p) => p !== by);
    const helped = helpers.length > 0 && rng() < 0.2;
    return { by: by.id, on: dead.id, mine: onWinner !== won, hs: rng() < 0.46, ...(helped && { assist: helpers[Math.floor(rng() * helpers.length)].id }) };
  });
}

function endOf(rng: Rng, winner: Side, planted: boolean, wiped: boolean): ScrimEnd {
  if (winner === 'TR') return wiped && (!planted || rng() < 0.7) ? 'ELIM' : 'BOMB';
  return planted ? 'DEFUSE' : wiped ? 'ELIM' : 'TIME';
}

export function simulateScrim({ seed, us, them, setup, book, attackA }: ScrimInput): ScrimSim {
  const { aim, calls = [] } = setup;
  const rngOf = (topic: string | number) => makeRng(hashSeed(`${seed}-${topic}`));
  const whole = rngOf('dia');
  const start: Side = whole() < 0.5 ? 'CT' : 'TR';
  const form = (whole() + whole() - 1) * FORM;
  const gap = mean(us.map((p) => p.overall)) - mean(them.map((p) => p.overall));
  const rounds: ScrimRound[] = [];
  /** Quem está sem dinheiro no próximo round. */
  let poor: 'US' | 'THEM' | null = null;
  for (let round = 1; round <= REGULATION_ROUNDS; round++) {
    const rng = rngOf(round);
    const side = round <= HALFTIME_AFTER_ROUND ? start : other(start);
    const again = calls.some((c) => c.kind === 'REPEAT' && round > c.after && round <= c.after + REPEATS);
    const fixes = calls.filter((c) => c.kind === 'STOP' && round > c.after).length;
    const pistol = (again && aim === 'PISTOL') || (isPistol(aim, round) && !(again && (aim === 'RETAKE' || aim === 'ECO')));
    if (pistol || inHalf(round) === 1) poor = null;
    const broke: 'US' | 'THEM' | null = pistol ? null : again && aim === 'ECO' ? 'THEM' : again ? null : agreedPoor(aim, round) ?? poor;
    // Sempre os mesmos sorteios, na mesma ordem: a intervenção não embaralha o resto do round.
    const [plantRoll, siteRoll, playRoll, pickRoll, winRoll, okRoll] = Array.from({ length: 6 }, rng);
    const list = book[side];
    const chosen = list.find((p) => p.id === setup.playId);
    const play = pistol || broke === 'US' || !setup.open ? undefined
      : chosen && (again || playRoll < 0.6) ? chosen : list[Math.floor(pickRoll * list.length)];
    const site = side === 'TR' && play?.site ? play.site : siteRoll < (side === 'CT' ? attackA : 0.5) ? 'A' : 'B';
    const planted = side === 'CT' && ((again && aim === 'RETAKE') || plantRoll < (aim === 'RETAKE' ? 0.7 : 0.5));
    const spot: ScrimSpot = pistol ? 'PISTOL' : broke === 'THEM' ? 'ANTI_ECO' : broke === 'US' ? 'SAVE' : side === 'TR' ? 'EXECUTE' : planted ? 'RETAKE' : 'HOLD';
    const rep = aim === 'BOOK' ? !!play : aim === 'PLAY' ? !!play && play.id === setup.playId
      : aim === 'PISTOL' ? spot === 'PISTOL' : aim === 'RETAKE' ? spot === 'RETAKE' : aim === 'ECO' ? spot === 'ANTI_ECO' : spot !== 'SAVE';
    const logit: number = gap / PER_LOGIT + form + (side === 'CT' ? CT_EDGE : -CT_EDGE)
      + (broke === 'THEM' ? RICH : broke === 'US' ? -RICH : 0) + (side === 'CT' && !pistol ? (planted ? -PLANTED : PLANTED) : 0)
      + (play ? (play.level - 50) / 200 : 0) + (rep ? fixes * FIXED : 0) + (again ? WARNED : 0);
    const chance: number = 1 / (1 + Math.exp(-logit));
    const won: boolean = winRoll < chance;
    const kills = duel(rng, us, them, won, Math.abs(winRoll - chance) < 0.2);
    const wiped = kills.filter((k) => k.mine === won).length === 5;
    rounds.push({
      round, side, won, spot, site, end: endOf(rng, won ? side : other(side), side === 'CT' ? planted : true, wiped),
      ...(play && { playId: play.id }), rep, ok: rep && okRoll < (won ? 0.86 : 0.34), kills,
    });
    // Quem perde o pistol joga o seguinte pobre. Depois, duas derrotas seguidas esvaziam o caixa.
    const last = rounds.at(-2);
    const loser: 'US' | 'THEM' = won ? 'THEM' : 'US';
    poor = pistol ? loser : !broke && last && last.won === won && last.spot !== 'PISTOL' && inHalf(round) > 2 && rng() < 0.45 ? loser : null;
  }
  const mine = rounds.filter((r) => r.won).length;
  return { start, rounds, score: [mine, REGULATION_ROUNDS - mine], lines: tabOf(rounds, us, them, rngOf('dano')) };
}

/** O TAB de um pedaço do treino, somado round a round: o que está na tela é sempre o que já aconteceu. */
export function tabOf(rounds: readonly ScrimRound[], us: readonly ScrimPlayer[], them: readonly ScrimPlayer[], rng: Rng): ScrimLine[] {
  const rows = new Map([...us.map((p) => [p, true] as const), ...them.map((p) => [p, false] as const)].map(([p, mine]) =>
    [p.id, { id: p.id, nick: p.nick, mine, kills: 0, assists: 0, deaths: 0, heads: 0, damage: 0, kast: 0 }]));
  const five = { true: us.map((p) => p.id), false: them.map((p) => p.id) };
  for (const { kills } of rounds) {
    const good = new Set(rows.keys());
    for (const k of kills) good.delete(k.on);
    kills.forEach((k, i) => {
      const [by, on] = [rows.get(k.by)!, rows.get(k.on)!];
      by.kills++;
      by.heads += Number(k.hs);
      on.deaths++;
      good.add(k.by);
      const done = 72 + Math.floor(rng() * 29);
      by.damage += done;
      const mates = five[`${by.mine}`].filter((id) => id !== k.by);
      const helper = k.assist ?? mates[Math.floor(rng() * mates.length)];
      if (helper) rows.get(helper)!.damage += 100 - done;
      if (k.assist) {
        rows.get(k.assist)!.assists++;
        good.add(k.assist);
      }
      // Trocado: quem o matou caiu logo depois.
      if (kills[i + 1]?.on === k.by || kills[i + 2]?.on === k.by) good.add(k.on);
    });
    for (const id of good) rows.get(id)!.kast++;
    for (const id of rows.keys()) if (!kills.some((k) => k.on === id)) {
      const foes = five[`${!rows.get(id)!.mine}`];
      rows.get(foes[Math.floor(rng() * foes.length)])!.damage += Math.floor(rng() * 45);
    }
  }
  return [...rows.values()].map(({ heads, damage, kast, ...r }) => ({
    ...r, hs: r.kills ? Math.round((100 * heads) / r.kills) : 0, ...rateLine({ kills: r.kills, assists: r.assists, deaths: r.deaths, damage, kastRounds: kast }, rounds.length),
  }));
}

/** O TAB depois de `n` rounds, com o mesmo dano do placar final. */
export const tabAt = (input: Pick<ScrimInput, 'seed' | 'us' | 'them'>, sim: ScrimSim, n: number): ScrimLine[] =>
  tabOf(sim.rounds.slice(0, n), input.us, input.them, makeRng(hashSeed(`${input.seed}-dano`)));

/** Ganhos e jogados em cada situação. */
export function spotsOf(rounds: readonly ScrimRound[]): Partial<Record<ScrimSpot, [number, number]>> {
  const out: Partial<Record<ScrimSpot, [number, number]>> = {};
  for (const { spot, won } of rounds) out[spot] = [(out[spot]?.[0] ?? 0) + Number(won), (out[spot]?.[1] ?? 0) + 1];
  return out;
}
export const repsOf = (rounds: readonly ScrimRound[]): [ok: number, total: number] => [rounds.filter((r) => r.ok).length, rounds.filter((r) => r.rep).length];
