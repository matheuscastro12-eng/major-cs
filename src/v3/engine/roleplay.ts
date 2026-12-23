// O que cada jogador faz de diferente dentro da partida: atributos por situação e a função em campo.
import type { CtSetup, LiveMatchState, LiveUnit, MatchTopic, PlayerAttributes, PlayerRole, Side, TeamBoard } from '../types.ts';
import { isEntering } from './playStyles.ts';
import type { Zone } from './tactics/demoPlaybooks.ts';

/** Índices de PlayerAttributes. */
const ATTR = { AIM: 0, REFLEX: 1, POSITION: 2, UTILITY: 3, CLUTCH: 4, COMMS: 5, LEAD: 6, STEADY: 7, MENTAL: 8 } as const;
type AttrId = keyof typeof ATTR;

export type Situation = 'CLUTCH' | 'TRADE' | 'ENTER' | 'HOLD' | 'OPEN';

/** O que pesa em cada situação. As somas dão 1. */
export const SITUATION_WEIGHTS: Record<Situation, Partial<Record<AttrId, number>>> = {
  CLUTCH: { CLUTCH: 0.7, MENTAL: 0.3 },
  TRADE: { REFLEX: 0.5, COMMS: 0.5 },
  ENTER: { UTILITY: 0.4, AIM: 0.4, REFLEX: 0.2 },
  HOLD: { POSITION: 0.65, AIM: 0.35 },
  OPEN: { AIM: 0.55, REFLEX: 0.45 },
};

/** Pontos de atributo que valem um logit no duelo. O overall continua mandando: isto só desloca a força entre situações. */
const ATTR_PER_LOGIT = 45;
/** Acima ou abaixo da própria média, ninguém passa disto. */
const MAX_ATTR_LOGIT = 0.35;
/** Diferença de 100 pontos entre o treino da situação e a média dos treinos, em logit. */
const DRILL_LOGIT = 0.8;

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Média do que pesa em alguma situação: é contra ela que cada situação é medida, para o jogador não ganhar força de graça. */
const SITUATIONS = Object.keys(SITUATION_WEIGHTS) as Situation[];
const mixOf = (attributes: PlayerAttributes, situation: Situation) =>
  Object.entries(SITUATION_WEIGHTS[situation]).reduce((sum, [id, w]) => sum + attributes[ATTR[id as AttrId]] * w, 0);

/** Logit a favor deste jogador nesta situação. Sem atributos, zero. */
export function attributeEdge(attributes: PlayerAttributes | undefined, situation: Situation): number {
  if (!attributes) return 0;
  const usual = mean(SITUATIONS.map((s) => mixOf(attributes, s)));
  return clamp((mixOf(attributes, situation) - usual) / ATTR_PER_LOGIT, -MAX_ATTR_LOGIT, MAX_ATTR_LOGIT);
}

/** Em que situação este jogador entra no duelo. `avenging` = o outro acabou de matar um companheiro dele. */
export function situationOf(m: LiveMatchState, unit: LiveUnit, avenging: boolean): Situation {
  if (m.clutch?.unitId === unit.id) return 'CLUTCH';
  if (avenging) return 'TRADE';
  if (isEntering(m, unit.side)) return 'ENTER';
  return unit.progress >= 1 ? 'HOLD' : 'OPEN';
}

/** O treino da semana em campo: retomada, granada na entrada e contra eco. Soma zero entre os três. */
export function drillEdge(m: LiveMatchState): number {
  const drills = m.board?.drills;
  if (!drills) return 0;
  const usual = mean([drills.utility, drills.retake, drills.antiEco]);
  const worth = (value: number) => ((value - usual) / 100) * DRILL_LOGIT;
  let edge = 0;
  if (m.userSide === 'CT' && m.c4State === 'planted') edge += worth(drills.retake);
  if (m.userSide === 'TR' && m.roundPhase === 'execute') edge += worth(drills.utility);
  if (m.ecoSide && m.ecoSide !== m.userSide) edge += worth(drills.antiEco);
  return edge;
}

/** Segundos em que uma morte ainda pode ser vingada. */
const AVENGE_SECONDS = 5;

/** O que o time preparou para hoje, só enquanto a situação está acontecendo. Logit a favor do usuário. */
export function focusEdge(m: LiveMatchState): number {
  const focus = m.board?.focus;
  if (!focus) return 0;
  const planted = m.c4State === 'planted';
  const attack = m.userSide === 'TR';
  const last = m.roundKills[m.roundKills.length - 1];
  const now: Record<MatchTopic, boolean> = {
    RETAKE: !attack && planted, POSTPLANT: attack && planted, EXECUTE: attack && m.roundPhase === 'execute',
    SITE_A: !attack && !planted && m.roundPhase === 'execute' && m.targetSite === 'A', SITE_B: !attack && !planted && m.roundPhase === 'execute' && m.targetSite === 'B',
    OPENING: !m.roundKills.length,
    TRADES: !!last && m.roundElapsedSec - last.t <= AVENGE_SECONDS && m.units.some((u) => u.id === last.victimId && u.side === m.userSide),
    ANTI_ECO: !!m.ecoSide && m.ecoSide !== m.userSide,
  };
  return now[focus.topic] ? focus.logit : 0;
}

/** Quem é constante varia menos de um dia para o outro. 1 = normal. */
export const formSwing = (attributes: PlayerAttributes | undefined): number =>
  (attributes ? clamp(1 - (attributes[ATTR.STEADY] - 78) / 50, 0.6, 1.5) : 1);

/** O time avisa e troca mais quando se fala bem. Chance de alguém buscar a troca, 0..1. */
export const tradeChance = (attributes: PlayerAttributes | undefined, base: number): number =>
  (attributes ? clamp(base + (attributes[ATTR.COMMS] - 78) / 100, 0.4, 0.98) : base);

/** O IGL que lidera lê o ataque antes: fração da demora normal da rotação. */
export function readSpeed(units: LiveUnit[], side: Side): number {
  const igl = units.find((u) => u.alive && u.side === side && u.role === 'IGL');
  return igl?.attributes ? clamp(1 - (igl.attributes[ATTR.LEAD] - 80) / 80, 0.75, 1.25) : 1;
}

// ─── Lugar em campo ──────────────────────────────────────────────────────────

export interface Hold { zone: Zone; landmark: string }

/** Ordem de escolha: quem tem o lugar mais específico escolhe antes. */
const PICK_ORDER: PlayerRole[] = ['ANCHOR', 'AWP', 'ENTRY', 'LURKER', 'IGL'];

/**
 * Distribui as posições do setup pelas funções. A âncora fica no bomb com menos gente, o AWP pega o meio, o entry joga
 * na frente, o lurker no canto mais vazio e o IGL no que sobrar. Dono de bomb escolhido no livro passa na frente.
 */
export function castHolds(
  units: { id: string; role: PlayerRole }[], holds: Hold[], far: { bomb: (h: Hold) => number; enemy: (h: Hold) => number },
  anchors?: TeamBoard['anchors'],
): Map<string, string> {
  const free = [...holds];
  const crowd = (zone: Zone) => holds.filter((h) => h.zone === zone).length;
  const cost: Record<PlayerRole, (h: Hold) => number> = {
    ANCHOR: (h) => (h.zone === 'M' ? 500 : 0) + crowd(h.zone) * 60 + far.bomb(h),
    AWP: (h) => (h.zone === 'M' ? 0 : 60) + far.enemy(h) * 0.2,
    ENTRY: (h) => far.enemy(h),
    LURKER: (h) => crowd(h.zone) * 60 + far.enemy(h) * 0.2,
    IGL: (h) => far.bomb(h),
  };
  const placed = new Map<string, string>();
  const take = (id: string, price: (h: Hold) => number, from = free) => {
    if (!from.length) return;
    const best = from.reduce((a, b) => (price(b) < price(a) ? b : a));
    free.splice(free.indexOf(best), 1);
    placed.set(id, best.landmark);
  };
  for (const zone of ['A', 'B'] as const) {
    const id = anchors?.[zone];
    if (id && units.some((u) => u.id === id) && !placed.has(id)) take(id, far.bomb, free.filter((h) => h.zone === zone));
  }
  for (const u of [...units].sort((a, b) => PICK_ORDER.indexOf(a.role) - PICK_ORDER.indexOf(b.role))) {
    if (!placed.has(u.id)) take(u.id, cost[u.role]);
  }
  return placed;
}

/** Quanto um setup das demos combina com o do livro. Multiplica a frequência dele no sorteio. */
export function setupWeight(book: CtSetup | undefined, counts: Record<Zone, number>): number {
  if (book === '1-3-1') return counts.M >= 2 ? 5 : 1;
  if (book === 'RETAKE_HEAVY') return counts.M === 0 ? 4 : 1;
  if (book === '2-1-2') return counts.M <= 1 && Math.abs(counts.A - counts.B) <= 1 ? 3 : 1;
  return 1;
}

/** Quem abre o round. Metros de desconto (negativo) ou de multa na escolha de quem busca a primeira briga. */
export const OPENER_METRES: Record<PlayerRole, number> = { ENTRY: -30, AWP: -4, LURKER: 14, IGL: 14, ANCHOR: 18 };
