// O técnico durante a partida: forma de jogar, postura econômica, compra do próximo round e as decisões que o jogo pede.
// Regras e dados. Quem clona a partida e chama é liveMatch.ts; aqui as funções mexem no rascunho que recebem.
import type {
  BuyType, CoachChoice, CoachDecision, CoachDecisionKind, CoachEconomy, CoachPlan, CoachState, LiveMatchState, LiveUnit, PlayerRole, Side, TeamStyle,
} from '../types.ts';
import { hashSeed } from './career.ts';

export const TEAM_STYLES: readonly TeamStyle[] = ['PADRAO', 'AGRESSIVO', 'LENTO', 'ANTI_STRAT'];
export const COACH_ECONOMIES: readonly CoachEconomy[] = ['CONSERVADORA', 'EQUILIBRADA', 'AGRESSIVA'];

/**
 * Quem ganha de quem: a correria pega o time lento ainda se posicionando; o lento não mostra nada cedo e deixa o
 * anti-strat sem leitura; o anti-strat espera a correria no lugar certo. O padrão não ganha nem perde de ninguém.
 */
const BEATS: Record<TeamStyle, TeamStyle | null> = { PADRAO: null, AGRESSIVO: 'LENTO', LENTO: 'ANTI_STRAT', ANTI_STRAT: 'AGRESSIVO' };
/** Pontos percentuais por round que o estilo certo vale, e que o errado custa. */
export const MATCHUP_PP = 4;

export const matchupPp = (mine: TeamStyle, rival: TeamStyle): number =>
  (BEATS[mine] === rival ? MATCHUP_PP : BEATS[rival] === mine ? -MATCHUP_PP : 0);

/** O estilo que ganha deste. Contra o padrão não existe resposta pronta. */
export const counterOf = (style: TeamStyle): TeamStyle => TEAM_STYLES.find((s) => BEATS[s] === style) ?? 'PADRAO';

/** O que cada estilo muda no relógio: quanto antes o TR executa, em segundos, e quanto cada lado demora a abrir ângulo. */
export const STYLE_TEMPO: Record<TeamStyle, { execute: number; brave: number }> = {
  PADRAO: { execute: 0, brave: 1 }, AGRESSIVO: { execute: 14, brave: 0.6 }, LENTO: { execute: -12, brave: 1.35 }, ANTI_STRAT: { execute: 0, brave: 1 },
};

/** Quantos segundos a C4 cai antes (−) ou depois (+) do padrão. Medido em 120 partidas por ritmo: a mediana sai de 80 s para 72 e 88. */
export const PLANT_SHIFT: Record<TeamStyle, number> = { PADRAO: 0, AGRESSIVO: -8, LENTO: 8, ANTI_STRAT: 0 };

const HALF = 12;
const POINT = 12;
/** Rounds com o mesmo estilo até o IGL ler o rival. Jogando de anti-strat, a leitura vem do relatório e é imediata. */
const READ_ROUNDS = 2;
/** Folga entre duas decisões, fora as do intervalo e do match point. */
const DECISION_GAP = 3;
const TILTED = -55;

/** O que uma escolha faz. Tudo o que está aqui aparece para quem escolhe. */
export interface CoachEffect {
  /** Pontos percentuais por round, e por quantos rounds. */
  pp?: number;
  rounds?: number;
  /** Chance de dar errado, 0..1: os pontos viram `backfire`. */
  risk?: number;
  backfire?: number;
  morale?: number;
  /** CALMA zera quem está mal; COBRANCA sobe os experientes e pesa nos novatos; FOCO puxa os extremos para o meio. */
  tilt?: 'CALMA' | 'COBRANCA' | 'FOCO';
  /** Só o jogador da decisão. */
  star?: 'CALMA' | 'PROTEGE';
  style?: TeamStyle | 'RESPOSTA';
  buy?: BuyType;
  /** O plano que não pegou: LARGA volta ao jogo normal; INSISTE tenta de novo, e `risk` é a chance de continuar errado. */
  plan?: 'LARGA' | 'INSISTE';
}

/** As três saídas de cada decisão. A do assistente é a que vale quando ninguém escolhe. */
export const COACH_CHOICES: Record<CoachDecisionKind, { assistant: CoachChoice; options: readonly (readonly [CoachChoice, CoachEffect])[] }> = {
  SEQUENCIA: {
    assistant: 'ESFRIAR',
    options: [
      ['ESFRIAR', { tilt: 'CALMA', morale: 3, pp: 2, rounds: 2 }],
      ['VIRAR_CHAVE', { style: 'RESPOSTA', morale: -2, pp: 2, rounds: 2 }],
      ['COBRAR', { tilt: 'COBRANCA', morale: -4, pp: 7, rounds: 2, risk: 0.35, backfire: -4 }],
    ],
  },
  PISTOL_PERDIDO: {
    assistant: 'DEIXAR_IGL',
    options: [['FORCAR', { buy: 'FORCE' }], ['GUARDAR', { buy: 'ECO' }], ['DEIXAR_IGL', {}]],
  },
  INTERVALO: {
    assistant: 'CONTROLE',
    options: [
      ['DETALHE', { pp: 7, rounds: 3 }],
      ['CONTROLE', { pp: 2, rounds: 12 }],
      ['GRUPO', { morale: 10, tilt: 'FOCO' }],
    ],
  },
  POINT_CONTRA: {
    assistant: 'SIMPLES',
    options: [
      ['SIMPLES', { tilt: 'CALMA', pp: 3, rounds: 2 }],
      ['TUDO_OU_NADA', { style: 'AGRESSIVO', buy: 'FORCE', pp: 5, rounds: 1 }],
      ['SURPRESA', { pp: 12, rounds: 1, risk: 0.4, backfire: -6 }],
    ],
  },
  POINT_NOSSO: {
    assistant: 'FECHAR',
    options: [
      ['FECHAR', { pp: 3, rounds: 2 }],
      ['PRESSAO', { style: 'AGRESSIVO', pp: 8, rounds: 2, risk: 0.35, backfire: -4 }],
      ['ACALMAR', { tilt: 'CALMA', morale: 4 }],
    ],
  },
  ESTRELA: {
    assistant: 'CONVERSAR',
    options: [
      ['CONVERSAR', { star: 'CALMA' }],
      ['PROTEGER', { star: 'PROTEGE', pp: 2, rounds: 3 }],
      ['CONFIAR', { morale: 3 }],
    ],
  },
  APOSTA: {
    assistant: 'LARGAR',
    options: [
      ['LARGAR', { plan: 'LARGA', style: 'PADRAO' }],
      ['VIRAR_CHAVE', { plan: 'LARGA', style: 'RESPOSTA', morale: -4 }],
      ['INSISTIR', { plan: 'INSISTE', risk: 0.65 }],
    ],
  },
};

export const effectOf = (kind: CoachDecisionKind, choice: CoachChoice): CoachEffect | undefined =>
  COACH_CHOICES[kind].options.find(([id]) => id === choice)?.[1];

const DEFAULT_PLAN: CoachPlan = { style: 'PADRAO', economy: 'EQUILIBRADA' };

/** Sorteio estável do técnico: não gasta o rng da partida e dá o mesmo valor em toda gravação do round. */
const roll = (m: Pick<LiveMatchState, 'id'>, key: string): number => (hashSeed(`${m.id}-coach-${key}`) % 1000) / 1000;

/** O que a escalação mostra de cada um. */
export interface StyleSource { nick: string; role: PlayerRole; skill: number; age?: number }
export interface StyleRead {
  style: TeamStyle;
  /** Quem dá a cara do time. null quando ninguém puxa e o time joga o padrão. */
  lead: StyleSource | null;
  /** Idade média do quinteto. */
  age: number;
}

/** Idade média e distância comum de um quinteto do circuito, e quanto um titular costuma ficar acima ou abaixo dos colegas. */
const USUAL_AGE = 24.3, AGE_SPREAD = 1.7, USUAL_IGL_AGE = 26.4, IGL_AGE_SPREAD = 4, SKILL_SPREAD = 2.4;
/** Nível normal de cada função perto da média do próprio time: o AWP costuma ser a estrela, a âncora não. */
const USUAL_GAP: Record<PlayerRole, number> = { IGL: -0.9, AWP: 2.3, ENTRY: -0.3, LURKER: 0.3, ANCHOR: -1.4 };
/** Parte da idade na leitura, e o tanto que alguém precisa se destacar para o time ter cara própria. */
const AGE_PART = 0.6, OWN_STYLE = 0.3;

/**
 * O estilo sai do quinteto, e dá para ler na escalação: entry forte em grupo novo corre; lurker ou âncora forte em grupo
 * rodado espera; IGL forte e experiente vem com o jogo estudado. Quando ninguém puxa, o time joga o padrão.
 */
export function readLineupStyle(five: StyleSource[]): StyleRead {
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const level = mean(five.map((p) => p.skill));
  const age = mean(five.map((p) => p.age ?? USUAL_AGE));
  const young = ((USUAL_AGE - age) / AGE_SPREAD) * AGE_PART;
  /** O melhor daquelas funções e o quanto ele passa do normal. */
  const best = (...roles: PlayerRole[]) => five.filter((p) => roles.includes(p.role))
    .map((p): [StyleSource, number] => [p, (p.skill - level - USUAL_GAP[p.role]) / SKILL_SPREAD]).sort((a, b) => b[1] - a[1])[0];
  const entry = best('ENTRY'), holder = best('LURKER', 'ANCHOR'), igl = best('IGL');
  const reads: [TeamStyle, StyleSource, number][] = [];
  if (entry) reads.push(['AGRESSIVO', entry[0], entry[1] + young]);
  // Dois candidatos à vaga: o melhor dos dois quase sempre passa do normal.
  if (holder) reads.push(['LENTO', holder[0], holder[1] - 0.45 - young]);
  if (igl) reads.push(['ANTI_STRAT', igl[0], igl[1] + (((igl[0].age ?? USUAL_IGL_AGE) - USUAL_IGL_AGE) / IGL_AGE_SPREAD) * AGE_PART]);
  const [top] = reads.sort((a, b) => b[2] - a[2]);
  return top && top[2] >= OWN_STYLE ? { style: top[0], lead: top[1], age } : { style: 'PADRAO', lead: null, age };
}

/** Estilo de quem não tem escalação para ler: metade joga o padrão, o resto tem cara própria. */
export function rivalHomeStyle(seedKey: string): TeamStyle {
  const r = (hashSeed(`${seedKey}-estilo`) % 1000) / 1000;
  return r < 0.34 ? 'PADRAO' : r < 0.58 ? 'AGRESSIVO' : r < 0.8 ? 'LENTO' : 'ANTI_STRAT';
}

/** O banco de uma partida. Com o quinteto do rival, o estilo sai dele; sem, do id. */
export function createCoach(rivalKey: string, plans: Partial<Record<Side, CoachPlan>> = {}, rival?: StyleSource[]): CoachState {
  return {
    plans: { TR: plans.TR ?? DEFAULT_PLAN, CT: plans.CT ?? DEFAULT_PLAN },
    rivalStyle: rival?.length ? readLineupStyle(rival).style : rivalHomeStyle(rivalKey),
    rivalSince: 1, buy: null, boosts: [], record: {}, log: [], pending: null, due: null, lastRound: 0,
  };
}

export const cloneCoach = (c: CoachState): CoachState => ({
  ...c, plans: { TR: { ...c.plans.TR }, CT: { ...c.plans.CT } }, boosts: c.boosts.map((b) => ({ ...b })), record: { ...c.record }, log: [...c.log],
});

/** O lado que o usuário vai jogar: entre os rounds 12 e 13 já é o outro. */
export const planSide = (m: LiveMatchState): Side =>
  (m.roundPhase === 'ended' && m.round === HALF ? (m.userSide === 'TR' ? 'CT' : 'TR') : m.userSide);

/** O round em que uma ordem dada agora começa a valer. */
const nextRoundOf = (m: LiveMatchState): number => m.round + (m.roundPhase === 'ended' ? 1 : 0);

export const styleOf = (m: LiveMatchState, side: Side): TeamStyle =>
  (!m.coach ? 'PADRAO' : side === m.userSide ? m.coach.plans[side].style : m.coach.rivalStyle);

/** O estilo do rival, se o IGL já leu. null = ainda lendo. */
export function rivalRead(m: LiveMatchState): TeamStyle | null {
  if (!m.coach) return null;
  const known = m.round - m.coach.rivalSince >= READ_ROUNDS || (m.round - m.coach.rivalSince === READ_ROUNDS - 1 && m.roundPhase === 'ended');
  const studied = m.antiStratBonus > 0 || m.prep?.some((c) => c.source === 'STUDY' || c.source === 'HABIT') === true;
  return known || studied || m.coach.plans[planSide(m)].style === 'ANTI_STRAT' ? m.coach.rivalStyle : null;
}

/** Pontos percentuais do técnico neste round: confronto de estilos mais o que as decisões deixaram valendo. */
export function coachPp(m: LiveMatchState): number {
  if (!m.coach) return 0;
  const { coach, round } = m;
  return matchupPp(coach.plans[m.userSide].style, coach.rivalStyle)
    + coach.boosts.reduce((sum, b) => sum + (round >= b.from && round <= b.until ? b.pp : 0), 0);
}

const setPlan = (m: LiveMatchState, change: Partial<CoachPlan>): void => {
  const side = planSide(m);
  m.coach!.plans[side] = { ...m.coach!.plans[side], ...change };
  // O jogo sem controle é a correria dos dois lados: mudar o ritmo é largar o plano.
  if (change.style && change.style !== 'AGRESSIVO' && m.plan?.path === 'CHAOS') dropPlan(m);
};

/** O técnico larga o plano contra o favorito: o próximo round já é sem ele, dos dois lados e na compra. */
function dropPlan(m: LiveMatchState): void {
  if (!m.plan || m.plan.dropped !== undefined) return;
  m.plan = { ...m.plan, dropped: nextRoundOf(m) };
  const other = planSide(m) === 'TR' ? 'CT' : 'TR';
  const { plans } = m.coach!;
  if (plans[other].style === 'AGRESSIVO') plans[other] = { ...plans[other], style: 'PADRAO' };
  for (const side of ['TR', 'CT'] as const) if (plans[side].economy === 'AGRESSIVA') plans[side] = { ...plans[side], economy: 'EQUILIBRADA' };
}

export type CoachOrder = { style: TeamStyle } | { economy: CoachEconomy } | { buy: BuyType | null };

/** Ordem do banco, a qualquer hora. Estilo novo no meio do round vale na hora para a trocação e no próximo para o ritmo. */
export function giveOrder(m: LiveMatchState, order: CoachOrder): void {
  if ('buy' in order) m.coach!.buy = order.buy;
  else setPlan(m, order);
}

/** Rounds até o time entender se a aposta do plano pegou. */
export const TELLS_AFTER = 4;
/** A aposta se mostra agora. */
export const planTells = ({ plan, round, finished }: LiveMatchState): boolean =>
  !finished && plan?.hit !== undefined && plan.told === undefined && plan.dropped === undefined && round >= TELLS_AFTER;

type SetTilt = (unit: LiveUnit, tilt: number) => void;

/** Humor de um jogador depois do efeito. É a conta da regra e a da tela que mostra o antes e o depois. */
export function tiltAfter(u: Pick<LiveUnit, 'id' | 'tilt' | 'age'>, effect: CoachEffect, starId?: string): number {
  let { tilt } = u;
  if (effect.tilt === 'CALMA') tilt = tilt < 0 ? tilt * 0.35 : tilt;
  else if (effect.tilt === 'FOCO') tilt *= 0.4;
  else if (effect.tilt === 'COBRANCA') tilt += (u.age ?? 23) <= 20 ? -14 : 20;
  if (effect.star && u.id === starId) tilt *= effect.star === 'CALMA' ? 0.2 : 0.6;
  return Math.min(100, Math.max(-100, tilt));
}

/** Aplica a escolha da decisão pendente. `by` diz se foi a pessoa ou o assistente. false = não havia o que decidir. */
export function resolveDecision(m: LiveMatchState, choice: CoachChoice, by: 'TECNICO' | 'ASSISTENTE', setTilt: SetTilt): boolean {
  const coach = m.coach, pending = coach?.pending;
  const effect = pending && effectOf(pending.kind, choice);
  if (!coach || !pending || !effect) return false;
  coach.pending = null;
  const failed = !!effect.risk && roll(m, `${pending.kind}-${pending.round}-${choice}`) < effect.risk;
  const pp = failed ? effect.backfire ?? 0 : effect.pp ?? 0;
  const from = nextRoundOf(m);
  if (pp) coach.boosts.push({ pp, from, until: from + (effect.rounds ?? 1) - 1, choice });
  if (effect.morale) m.userMorale = Math.min(100, Math.max(0, m.userMorale + effect.morale));
  if (effect.tilt || effect.star) for (const u of m.units.slice(0, 5)) setTilt(u, tiltAfter(u, effect, pending.unitId));
  if (effect.style) setPlan(m, { style: effect.style === 'RESPOSTA' ? counterOf(coach.rivalStyle) : effect.style });
  if (effect.buy) coach.buy = effect.buy;
  if (effect.plan === 'LARGA') dropPlan(m);
  if (effect.plan === 'INSISTE' && m.plan) m.plan = { ...m.plan, hit: !failed };
  coach.log.push({ round: pending.round, kind: pending.kind, choice, by, pp, failed });
  return true;
}

/** O que o jogo pede ao técnico depois deste round, se é que pede. */
function pickDecision(m: LiveMatchState): CoachDecision | null {
  const coach = m.coach!;
  const seen = (kind: CoachDecisionKind) => coach.log.some((d) => d.kind === kind);
  const [mine, theirs] = m.userSide === 'TR' ? [m.scoreTR, m.scoreCT] : [m.scoreCT, m.scoreTR];
  const ask = (kind: CoachDecisionKind, unitId?: string): CoachDecision => ({ kind, round: m.round, ...(unitId && { unitId }) });
  if (m.plan?.hit === false && m.plan.told === m.round) return ask('APOSTA');
  if (theirs === POINT && !seen('POINT_CONTRA')) return ask('POINT_CONTRA');
  if (mine === POINT && !seen('POINT_NOSSO')) return ask('POINT_NOSSO');
  if (m.round === HALF) return ask('INTERVALO');
  const lost = m.roundLog[m.roundLog.length - 1]?.winner === 'OPPONENT';
  if (lost && (m.round === 1 || m.round === HALF + 1)) return ask('PISTOL_PERDIDO');
  // Com a aposta ainda por se mostrar, a conversa espera por ela.
  if (m.round - coach.lastRound < DECISION_GAP || (m.plan?.hit !== undefined && m.round < TELLS_AFTER)) return null;
  if (m.userLossStreak >= 3) return ask('SEQUENCIA');
  const star = m.units.slice(0, 5).filter((u) => u.tilt <= TILTED).sort((a, b) => a.tilt - b.tilt)[0];
  return star && !coach.log.some((d) => d.kind === 'ESTRELA' && d.round > m.round - 8) ? ask('ESTRELA', star.id) : null;
}

/** Rounds seguidos perdidos até o rival mexer no próprio jogo. */
const RIVAL_PATIENCE = 3;

/** Chance de o outro banco achar a resposta ao nosso estilo quando muda. Quem não acha volta ao padrão. */
const RIVAL_FINDS = 0.35;

/** O outro banco também joga: apanhando, larga o próprio estilo e às vezes acha a resposta ao nosso; no intervalo, muda se está atrás. */
function rivalAdapts(m: LiveMatchState): TeamStyle | null {
  const coach = m.coach!;
  const [mine, theirs] = m.userSide === 'TR' ? [m.scoreTR, m.scoreCT] : [m.scoreCT, m.scoreTR];
  const beaten = m.opponentLossStreak >= RIVAL_PATIENCE && m.round - coach.rivalSince >= RIVAL_PATIENCE - 1;
  if (!beaten && !(m.round === HALF && theirs < mine)) return null;
  // Sem isto, escolher o estilo certo antes do jogo valia zero: três rounds depois o rival sempre tinha a resposta exata.
  const next = roll(m, `rival-${m.round}`) < RIVAL_FINDS ? counterOf(coach.plans[planSide(m)].style) : 'PADRAO';
  return next === coach.rivalStyle ? null : next;
}

/** Fecha as contas do round: placar por estilo, efeitos vencidos, adaptação do rival e a próxima decisão. true = o rival mudou. */
export function coachAfterRound(m: LiveMatchState): boolean {
  const coach = m.coach;
  if (!coach) return false;
  const style = coach.plans[m.userSide].style;
  const won = m.roundLog[m.roundLog.length - 1]?.winner === 'USER';
  const [w, l] = coach.record[style] ?? [0, 0];
  coach.record[style] = won ? [w + 1, l] : [w, l + 1];
  coach.boosts = coach.boosts.filter((b) => b.until > m.round);
  if (m.finished) return false;
  const next = rivalAdapts(m);
  if (next) {
    coach.rivalStyle = next;
    coach.rivalSince = m.round + 1;
  }
  coach.due = pickDecision(m);
  if (coach.due) coach.lastRound = m.round;
  return !!next;
}

/** A decisão aparece com o round já encerrado na tela, e não em cima do último abate. */
export const DECISION_AT_SEC = 2;
export function coachIntermission(m: LiveMatchState): void {
  if (!m.coach?.due || m.intermissionSec > DECISION_AT_SEC) return;
  m.coach.pending = m.coach.due;
  m.coach.due = null;
}

/** Compra do usuário para o round que começa. Vale uma vez e não mexe no pistol. */
export function takeBuyOrder(m: LiveMatchState): BuyType | null {
  const buy = m.coach?.buy ?? null;
  if (m.coach) m.coach.buy = null;
  return buy;
}

/** Chance de forçar sem ter a compra cheia, pela postura de quem compra. */
const FORCE_BY_ECONOMY: Record<CoachEconomy, number> = { CONSERVADORA: 0, EQUILIBRADA: 0.18, AGRESSIVA: 0.6 };
export const forceChance = (m: LiveMatchState, side: Side): number =>
  FORCE_BY_ECONOMY[m.coach && side === m.userSide ? m.coach.plans[side].economy : 'EQUILIBRADA'];
