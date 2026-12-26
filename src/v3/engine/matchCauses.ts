// Por que a partida foi do jeito que foi: conta cada situação do jogo e separa as que custaram rounds.
import { playRun } from './plays.ts';
import type { LiveMatchState, MatchTopic, PrepWhen, RoundFacts, RoundResult, Side, TeamBuy, TopicTallies, TopicTally } from '../types.ts';

export const MATCH_TOPICS: MatchTopic[] = ['RETAKE', 'POSTPLANT', 'EXECUTE', 'SITE_A', 'SITE_B', 'OPENING', 'TRADES', 'ANTI_ECO'];

/** Quanto dois times iguais convertem de cada situação, medido em 98 partidas do motor, 0..1. */
export const TOPIC_PAR: Record<MatchTopic, number> = {
  RETAKE: 0.24, POSTPLANT: 0.75, EXECUTE: 0.62, SITE_A: 0.5, SITE_B: 0.53, OPENING: 0.5, TRADES: 0.2, ANTI_ECO: 0.84,
};
/** Parte dos rounds que dois times iguais ganham na hora em que uma ficha vale. Fora destas situações, meio a meio. */
export const roundPar = (when: PrepWhen): number => (when === 'RETAKE' || when === 'POSTPLANT' || when === 'ANTI_ECO' ? TOPIC_PAR[when] : 0.5);
/** Quanto uma conversão vale em rounds: a troca é um duelo, a retomada é o round inteiro. */
const ROUNDS_EACH: Record<MatchTopic, number> = {
  RETAKE: 1, POSTPLANT: 1, EXECUTE: 0.6, SITE_A: 0.6, SITE_B: 0.6, OPENING: 0.45, TRADES: 0.25, ANTI_ECO: 1,
};
/** Com menos casos do que isto não dá para falar em tendência. */
const MIN_CASES: Record<MatchTopic, number> = {
  RETAKE: 3, POSTPLANT: 3, EXECUTE: 5, SITE_A: 4, SITE_B: 4, OPENING: 8, TRADES: 15, ANTI_ECO: 3,
};
/** Rounds abaixo do normal a partir dos quais a situação vira causa, num mapa. */
const CAUSE_ROUNDS = 0.7;
const MAP_ROUNDS = 22;
/** O acaso cresce com a raiz do número de mapas: numa série ou numa semana cheia, a régua sobe junto. */
const causeBar = (tallies: TopicTallies) => CAUSE_ROUNDS * Math.sqrt(Math.max(1, (tallies.OPENING?.total ?? 0) / MAP_ROUNDS));

export interface MatchCause extends TopicTally {
  topic: MatchTopic;
  /** Rounds perdidos (positivo) ou ganhos (negativo) em relação a um jogo normal. */
  cost: number;
}

const POOR: readonly TeamBuy[] = ['eco', 'force'];
/**
 * O lado que entrou de arma barata contra compra cheia: na eco e na compra forçada. O jogo contra as duas é o mesmo,
 * segurar a distância e não entregar arma. null com os dois lados parecidos.
 */
export function cheapSide({ ecoSide, roundBuy }: Pick<LiveMatchState, 'ecoSide' | 'roundBuy'>): Side | null {
  if (ecoSide || !roundBuy) return ecoSide;
  return roundBuy.CT === 'gun' && POOR.includes(roundBuy.TR) ? 'TR' : roundBuy.TR === 'gun' && POOR.includes(roundBuy.CT) ? 'CT' : null;
}

/** O que o round teve, na hora em que ele acaba. */
export function readRoundFacts(m: LiveMatchState): RoundFacts {
  const cheap = cheapSide(m);
  const run = playRun(m);
  const mine = new Set(m.units.filter((u) => u.side === m.userSide).map((u) => u.id));
  const [first] = m.roundKills;
  const fallen = m.roundKills.filter((k) => mine.has(k.victimId));
  return {
    side: m.userSide, site: m.c4Site ?? m.targetSite, planted: m.c4State !== 'carried',
    ...(first && { opener: { killerId: first.killerId, victimId: first.victimId, mine: mine.has(first.killerId) } }),
    fallen: fallen.length, avenged: fallen.filter((k) => k.traded).length,
    ...(cheap && { eco: cheap }),
    ...(m.play && { play: m.play.id }), ...(m.play?.picked && { picked: true }), ...(run && { run }),
    ...(m.userSide === 'TR' && m.expected?.men && { waited: { site: m.expected.site, men: m.expected.men } }),
  };
}

/** Situações de um round do ponto de vista do usuário: [assunto, convertidas, casos]. */
function readTopics({ side, site, planted, opener, fallen, avenged, eco }: RoundFacts, won: boolean): [MatchTopic, number, number][] {
  const topics: [MatchTopic, number, number][] = side === 'CT'
    ? [[site === 'A' ? 'SITE_A' : 'SITE_B', Number(!planted), 1], ...(planted ? [['RETAKE', Number(won), 1] as [MatchTopic, number, number]] : [])]
    : [['EXECUTE', Number(planted || won), 1], ...(planted ? [['POSTPLANT', Number(won), 1] as [MatchTopic, number, number]] : [])];
  if (opener) topics.push(['OPENING', Number(opener.mine), 1]);
  if (fallen) topics.push(['TRADES', avenged, fallen]);
  if (eco && eco !== side) topics.push(['ANTI_ECO', Number(won), 1]);
  return topics;
}

/** null em partida de save antigo, sem o registro do que aconteceu em cada round. */
export function tallyRounds(log: readonly Pick<RoundResult, 'winner' | 'facts'>[]): TopicTallies | null {
  const known = log.filter((r) => r.facts);
  if (!known.length) return null;
  return mergeTallies(known.map((r) => Object.fromEntries(readTopics(r.facts!, r.winner === 'USER').map(([topic, won, total]) => [topic, { won, total }]))));
}

export function mergeTallies(list: readonly TopicTallies[]): TopicTallies {
  const sum: TopicTallies = {};
  for (const tallies of list) {
    for (const topic of MATCH_TOPICS) {
      const add = tallies[topic];
      if (add) sum[topic] = { won: (sum[topic]?.won ?? 0) + add.won, total: (sum[topic]?.total ?? 0) + add.total };
    }
  }
  return sum;
}

const readAll = (tallies: TopicTallies): MatchCause[] => MATCH_TOPICS.flatMap((topic) => {
  const tally = tallies[topic];
  return tally && tally.total >= MIN_CASES[topic] ? [{ topic, ...tally, cost: (tally.total * TOPIC_PAR[topic] - tally.won) * ROUNDS_EACH[topic] }] : [];
});

/** O que mais custou, do pior ao menos ruim. Vazio quando o time jogou dentro do normal em tudo. */
export const matchCauses = (tallies: TopicTallies): MatchCause[] =>
  readAll(tallies).filter((c) => c.cost >= causeBar(tallies)).sort((a, b) => b.cost - a.cost);

/** O que mais rendeu, do melhor ao menos bom. */
export const matchStrengths = (tallies: TopicTallies): MatchCause[] =>
  readAll(tallies).filter((c) => c.cost <= -causeBar(tallies)).sort((a, b) => a.cost - b.cost);

const PISTOL_ROUNDS = new Set([1, 13]);

/**
 * Partida resolvida sem 3D: o que aconteceu em cada round, coerente com quem o venceu. `focus` é o que o time treinou
 * para este jogo: aparece mais nas situações que ele ganhou e menos nas que perdeu. `rivalA` é a parte dos ataques que o rival leva ao A.
 */
export function imagineFacts(rounds: readonly { mine: boolean; userSide: Side }[], rng: () => number, focus?: MatchTopic, rivalA?: number): Pick<RoundResult, 'winner' | 'facts'>[] {
  const lean = (topic: MatchTopic, chance: number, good: boolean) => (rng() < chance + (topic === focus ? (good ? 0.15 : -0.15) : 0));
  const favorite = rng() < 0.5 ? 'A' : 'B';
  let brokeUser = false;
  let brokeRival = false;
  return rounds.map(({ mine, userSide: side }, i) => {
    const roll = rng();
    const site = side === 'CT' && rivalA !== undefined ? (roll < rivalA ? 'A' : 'B') : roll < 0.6 ? favorite : favorite === 'A' ? 'B' : 'A';
    const hold = site === 'A' ? 'SITE_A' as const : 'SITE_B' as const;
    const attackWon = (side === 'TR') === mine;
    // Quem ataca e vence quase sempre plantou; quem ataca e perde plantou num terço das vezes.
    const planted = side === 'TR'
      ? (attackWon ? rng() < 0.82 : !lean('POSTPLANT', 0.66, true))
      : (attackWon ? !lean(hold, 0.14, true) : lean('RETAKE', 0.33, true));
    const fallen = mine ? 2 + Math.floor(rng() * 2) : 4 + Math.floor(rng() * 2);
    const avenged = Array.from({ length: fallen }, () => lean('TRADES', mine ? 0.26 : 0.17, true)).filter(Boolean).length;
    // Depois do pistol, quem perdeu joga de pistola na mão.
    const eco: Side | undefined = brokeRival ? (side === 'TR' ? 'CT' : 'TR') : brokeUser ? side : undefined;
    brokeUser = PISTOL_ROUNDS.has(i + 1) && !mine;
    brokeRival = PISTOL_ROUNDS.has(i + 1) && mine;
    return {
      winner: mine ? 'USER' as const : 'OPPONENT' as const,
      facts: { side, site, planted, opener: { killerId: '', victimId: '', mine: lean('OPENING', mine ? 0.69 : 0.31, true) }, fallen, avenged, ...(eco && { eco }) },
    };
  });
}
