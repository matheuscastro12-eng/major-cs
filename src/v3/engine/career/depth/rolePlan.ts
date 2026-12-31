// Treino de função: um jogador do elenco aprende a jogar em outra. A função muda uma vez só, no fim. Até lá ele rende menos
// em campo, e prazo, queda, risco e resultado são os que a tela mostrou antes de começar.
import { marketBuyoutK, PLAYER_ROLES } from '../../../data/realTeams.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import type { PlayerAttributes, PlayerRole } from '../../../types.ts';
import { ATTR, clamp, roleScore } from '../../career.ts';
import { addNote, getDiary } from '../diary.ts';
import { teaches } from '../growth.ts';
import { absWeek, computeFmTeamRating, drawKey, getUserClub, mean, pushInbox, pushNews, shiftChemistry, staffLevel, startersOf, updateUserPlayers } from '../shared.ts';
import { growthPull } from '../story/effects.ts';
import { bondOf, personOf, shiftBonds } from '../story/people.ts';
import type { FmCareerState, InboxChoice } from '../types.ts';
import { GROW_SESSION, growPlanOf, plansFull, rolePlanOf, rolePlans } from './growPlan.ts';
import { activePromises, promiseBlocker } from './lockerRoom.ts';
import { shiftBooks } from './playbook.ts';
import { getPersonalityTraits } from './scouting.ts';
import { hasLeft } from './shelf.ts';
import { getDepth, hash01, pct, round1, withDepth } from './state.ts';
import type { RoleMove, RolePlan, TrainingBlock } from './types.ts';

/** O que cada função mais usa, em ordem de peso: é o que o treino dela sobe. */
export const ROLE_CORE: Record<PlayerRole, readonly [number, number, number]> = {
  IGL: [ATTR.LIDERANCA, ATTR.COMUNICACAO, ATTR.UTILITARIO],
  AWP: [ATTR.AIM, ATTR.REFLEXO, ATTR.CLUTCH],
  ENTRY: [ATTR.REFLEXO, ATTR.AIM, ATTR.MENTAL],
  LURKER: [ATTR.POSICIONAMENTO, ATTR.CLUTCH, ATTR.MENTAL],
  ANCHOR: [ATTR.POSICIONAMENTO, ATTR.UTILITARIO, ATTR.CONSISTENCIA],
};
const LEARNS = 2, RUSTS = 2;
/** Os atributos mal separam o AWP do entry, e a AWP não se aprende numa semana. Puxar a call, menos ainda. */
const HARD: Record<PlayerRole, number> = { AWP: 14, IGL: 12, ENTRY: 6, LURKER: 4, ANCHOR: 0 };
/** Até onde o overall anda na troca. */
const SWING = { down: -8, up: 2 };

export type RoleFit = 'COMBINA' | 'APRENDE' | 'LONGE';
const FIT: Record<RoleFit, { from: number; weeks: number; dip: number }> = {
  COMBINA: { from: 65, weeks: 4, dip: 1.5 }, APRENDE: { from: 40, weeks: 7, dip: 2.5 }, LONGE: { from: 0, weeks: 11, dip: 4 },
};
/** No fim do treino ainda resta esta parte da queda. */
const DIP_LEFT = 0.3;
/** Cansaço de cada semana, o que cada dia que ensina a função adianta e as semanas até poder treinar outra. */
export const ROLE_FATIGUE = 4;
const ROLE_DAY = 0.15;
export const ROLE_REST = 12;
const KEPT_MOVES = 30;

export type RoleStance = 'TOPA' | 'ACEITA' | 'CONTRARIADO' | 'RECUSA';
/** O que ele sente ao ouvir o plano. */
export const ROLE_TOLL: Record<RoleStance, { morale: number; bond: number }> = {
  TOPA: { morale: 2, bond: 0 }, ACEITA: { morale: -3, bond: 0 }, CONTRARIADO: { morale: -8, bond: -6 }, RECUSA: { morale: 0, bond: 0 },
};
export const ROLE_END = { done: { morale: 5, bond: 4, chemistry: -3, book: -4 }, failed: { morale: -8 }, stopped: { morale: -3 } } as const;

/** 5..98: o quanto o jogo dele já serve para a função. */
export function roleAffinity(player: RealPlayer, to: PlayerRole): number {
  const lost = roleScore(player.role, player.attributes) - roleScore(to, player.attributes);
  return Math.round(clamp(78 - lost * 8 - HARD[to] - Math.max(0, player.age - 22) * 1.6 + (getPersonalityTraits(player.id).workEthic - 50) * 0.2, 5, 98));
}
export const roleFit = (affinity: number): RoleFit => (affinity >= FIT.COMBINA.from ? 'COMBINA' : affinity >= FIT.APRENDE.from ? 'APRENDE' : 'LONGE');

/** Como ele fica se der certo. A tela mostra este jogador, e o treino entrega este. */
export function roleResult(player: RealPlayer, to: PlayerRole): RealPlayer {
  const core = ROLE_CORE[to];
  const rusty = ROLE_CORE[player.role].slice(0, 2).find((i) => !core.includes(i));
  const attributes = player.attributes.map((v, i) => clamp(v + (core.includes(i) ? LEARNS : i === rusty ? -RUSTS : 0), 30, 99)) as PlayerAttributes;
  const swing = clamp(roleScore(to, attributes) - roleScore(player.role, player.attributes), SWING.down, SWING.up);
  const overall = clamp(player.overall + swing, 55, 97), potential = Math.max(overall, player.potential);
  return { ...player, role: to, attributes, overall, potential, buyoutK: marketBuyoutK(overall, potential, player.contractMonths, player.salaryK) };
}

// ─── O que ele acha ──────────────────────────────────────────────────────────

export type RoleWhy = 'RELACAO_BOA' | 'RELACAO_RUIM' | 'PERFIL_BOM' | 'PERFIL_RUIM' | 'VAGA' | 'DESTAQUE' | 'LARGA' | 'CALL' | 'IDADE' | 'INTERFERENCIA' | 'EVOLUIR';
/** A reação dele e o que mais pesou nela. Sem nada puxando para aquele lado, não há motivo a dizer. */
export function roleStance(state: FmCareerState, player: RealPlayer, to: PlayerRole): { stance: RoleStance; why: RoleWhy | null } {
  const { temper, ambition, nerve } = personOf(player);
  const five = startersOf(getUserClub(state));
  const bond = (bondOf(state, player.id) - 50) * 0.5, fit = (roleAffinity(player, to) - 50) * 0.4;
  const pulls: [RoleWhy, number][] = [
    [bond >= 0 ? 'RELACAO_BOA' : 'RELACAO_RUIM', bond], [fit >= 0 ? 'PERFIL_BOM' : 'PERFIL_RUIM', fit],
    ['VAGA', (player.isStarter ? 0 : 12) + (five.some((p) => p.role === to) ? 0 : 8)],
    ['DESTAQUE', player.isStarter && player.overall >= mean(five.map((p) => p.overall)) + 4 ? -12 : 0],
    ['LARGA', player.role === 'IGL' ? (ambition === 'CHAMADA' ? -30 : -14) : player.role === 'AWP' ? -12 : 0],
    ['CALL', to !== 'IGL' ? 0 : ambition === 'CHAMADA' ? 25 : temper === 'LIDER' ? 10 : 0],
    ['IDADE', player.age >= 28 ? -8 : 0], ['EVOLUIR', (ambition === 'EVOLUIR' ? 8 : 0) + (player.age <= 21 ? 6 : 0)],
    ['INTERFERENCIA', nerve === 'INTERFERENCIA' ? -10 : 0],
  ];
  const sum = pulls.reduce((s, [, by]) => s + by, 0);
  const stance: RoleStance = sum >= 8 ? 'TOPA' : sum >= -14 ? 'ACEITA' : sum >= -34 ? 'CONTRARIADO' : 'RECUSA';
  const sign = stance === 'TOPA' ? 1 : -1;
  const [why, by] = pulls.reduce((a, b) => (b[1] * sign > a[1] * sign ? b : a));
  return { stance, why: by * sign > 0 ? why : null };
}

// ─── Antes de começar ────────────────────────────────────────────────────────

export type RoleBlocker = 'GONE' | 'LOANED' | 'SAME' | 'RUNNING' | 'GROWING' | 'REST' | 'PROMISE' | 'BUSY' | 'REFUSES';
const mine = (state: FmCareerState, playerId: string) => getUserClub(state).players.find((p) => p.id === playerId);

export const roleMoves = (state: FmCareerState): readonly RoleMove[] => getDepth(state).roleMoves ?? [];
/** O último treino de função que este jogador terminou. */
export const lastRoleMove = (state: FmCareerState, playerId: string): RoleMove | undefined => roleMoves(state).find((m) => m.playerId === playerId);
/** Semanas até ele poder treinar outra função. */
export const roleWait = (state: FmCareerState, playerId: string): number => {
  const last = lastRoleMove(state, playerId);
  return last ? Math.max(0, last.absWeek + ROLE_REST - absWeek(state)) : 0;
};

export function roleBlocker(state: FmCareerState, playerId: string, to: PlayerRole): RoleBlocker | null {
  const player = mine(state, playerId);
  if (!player || hasLeft(player)) return 'GONE';
  if (player.loan) return 'LOANED';
  if (player.role === to) return 'SAME';
  if (rolePlanOf(state, playerId)) return 'RUNNING';
  if (roleWait(state, playerId)) return 'REST';
  if (growPlanOf(state, playerId)) return 'GROWING';
  if (player.role === 'AWP' && activePromises(state, playerId).some((p) => p.kind === 'TITULAR_AWP')) return 'PROMISE';
  if (plansFull(state)) return 'BUSY';
  return roleStance(state, player, to).stance === 'RECUSA' ? 'REFUSES' : null;
}

export interface RoleOffer {
  affinity: number;
  fit: RoleFit;
  /** Semanas de trabalho, antes do que a agenda adianta. */
  weeks: number;
  /** Pontos de força que ele perde em campo no começo. */
  dip: number;
  /** Chance de não dar certo, em %. */
  risk: number;
  stance: RoleStance;
  why: RoleWhy | null;
  result: RealPlayer;
  /** Força do time hoje e com ele já na função nova. */
  strength: [now: number, then: number];
  /** A função que o quinteto deixa de ter. */
  gap: PlayerRole | null;
}
export function roleOffer(state: FmCareerState, player: RealPlayer, to: PlayerRole): RoleOffer {
  const affinity = roleAffinity(player, to), fit = roleFit(affinity), result = roleResult(player, to);
  const then = updateUserPlayers(state, (p) => (p.id === player.id ? result : p));
  return {
    affinity, fit, dip: FIT[fit].dip, weeks: FIT[fit].weeks - (getPersonalityTraits(player.id).workEthic > 62 ? 1 : 0),
    risk: Math.round(clamp((100 - affinity) * 0.4 - staffLevel(state, 'ASSISTENTE_TATICO') * 3, 3, 40)),
    ...roleStance(state, player, to), result, strength: [computeFmTeamRating(state), computeFmTeamRating(then)],
    gap: player.isStarter && !startersOf(getUserClub(then)).some((p) => p.role === player.role) ? player.role : null,
  };
}

const LABEL: Record<PlayerRole, string> = { IGL: 'IGL', AWP: 'AWP', ENTRY: 'Entry', LURKER: 'Lurker', ANCHOR: 'Support' };
const feel = (state: FmCareerState, playerId: string, morale: number): FmCareerState =>
  updateUserPlayers(state, (p) => (p.id === playerId ? { ...p, morale: pct(p.morale + morale) } : p));

/** Começa o treino. Com algo no caminho, devolve o mesmo estado. */
export function startRolePlan(state: FmCareerState, playerId: string, to: PlayerRole): FmCareerState {
  if (!PLAYER_ROLES.includes(to) || roleBlocker(state, playerId, to)) return state;
  const player = mine(state, playerId)!;
  const { weeks, dip, risk, stance } = roleOffer(state, player, to), toll = ROLE_TOLL[stance];
  const plan: RolePlan = { playerId, from: player.role, to, weeks, done: 0, dip, risk, startedAbsWeek: absWeek(state) };
  const next = shiftBonds(feel(withDepth(state, { rolePlans: [...rolePlans(state), plan] }), playerId, toll.morale), { [playerId]: toll.bond }, { code: 'FUNCAO' });
  return pushNews(next, {
    category: 'Equipe', title: `Treino de função: ${player.nick} aprende ${LABEL[to]}`, body: `Até o fim do treino, ele segue de ${LABEL[player.role]}.`,
  });
}
/** Larga no meio: o que ele treinou se perde. */
export const stopRolePlan = (state: FmCareerState, playerId: string): FmCareerState =>
  (rolePlanOf(state, playerId) ? feel(withDepth(state, { rolePlans: rolePlans(state).filter((p) => p.playerId !== playerId) }), playerId, ROLE_END.stopped.morale) : state);

// ─── Enquanto treina ─────────────────────────────────────────────────────────

/** Pontos de força que a função em treino tira dele hoje. Zero para quem não está treinando. */
export function roleDip(state: FmCareerState, playerId: string): number {
  const plan = rolePlanOf(state, playerId);
  return plan ? round1(plan.dip * (1 - (1 - DIP_LEFT) * Math.min(1, plan.done / plan.weeks))) : 0;
}

/** O dia da agenda adianta o treino de função dele? */
export const roleDay = (block: TrainingBlock, playerId: string, to: PlayerRole): boolean => (block.playerId ? block.playerId === playerId : teaches(block.kind, to));

/** Quanto o treino anda numa semana com estes dias: as sessões só dele e os dias que ensinam a função. */
export const rolePace = (state: FmCareerState, playerId: string, to: PlayerRole, blocks: readonly TrainingBlock[]): number =>
  growthPull(state, playerId) + blocks.reduce((sum, b) => sum + (!roleDay(b, playerId, to) ? 0 : b.playerId ? GROW_SESSION : ROLE_DAY), 0);

/** Semanas que faltam se a agenda seguir assim. */
export const roleWeeksLeft = (state: FmCareerState, playerId: string, to: PlayerRole, weeks: number, blocks: readonly TrainingBlock[]): number =>
  Math.max(1, Math.ceil((weeks - (rolePlanOf(state, playerId)?.done ?? 0)) / rolePace(state, playerId, to, blocks) - 1e-9));

/** Recarregar o save não muda o que vai acontecer. */
const works = (state: FmCareerState, plan: RolePlan): boolean => hash01(`${drawKey(state)}-${plan.playerId}-${plan.to}-${plan.startedAbsWeek}-funcao`) >= plan.risk / 100;

function finish(state: FmCareerState, plan: RolePlan, player: RealPlayer): FmCareerState {
  const ok = works(state, plan), { playerId, from, to } = plan, { nick } = player;
  const move: RoleMove = { playerId, from, to, absWeek: absWeek(state), ok };
  let next = withDepth(state, { roleMoves: [move, ...roleMoves(state)].slice(0, KEPT_MOVES) });
  if (!ok) {
    next = addNote(feel(next, playerId, ROLE_END.failed.morale), { code: `ROLE_FAILED_${to}`, refId: playerId });
    next = pushNews(next, { category: 'Equipe', title: `Função mantida: ${nick} segue de ${LABEL[from]}`, body: `O treino de ${LABEL[to]} não deu certo.` });
    return pushInbox(next, {
      from: 'JOGADOR', senderName: nick, playerId, subject: 'A função nova não encaixou', link: 'ELENCO', choices: [],
      body: `Treinei o que você pediu, mas não rendi de ${LABEL[to]}. Prefiro voltar ao que sei fazer.`,
    });
  }
  const { done } = ROLE_END;
  next = updateUserPlayers(next, (p) => (p.id === playerId ? roleResult(p, to) : p));
  next = shiftBonds(feel(next, playerId, done.morale), { [playerId]: done.bond }, { code: 'FUNCAO' });
  // As jogadas mudam de mãos: quem é titular leva o time inteiro a reaprender o lugar.
  if (player.isStarter) next = shiftBooks(shiftChemistry(next, done.chemistry, 'FUNCAO', nick), done.book);
  next = addNote(next, { code: `ROLE_DONE_${to}`, refId: playerId });
  next = pushNews(next, { category: 'Equipe', title: `Função nova: ${nick} agora joga de ${LABEL[to]}`, body: `Antes, ele jogava de ${LABEL[from]}.` });
  return pushInbox(next, {
    from: 'TECNICO', senderName: state.staff.find((m) => m.role === 'ASSISTENTE_TATICO')?.name ?? 'Assistente técnico', playerId, link: 'TATICA', choices: [],
    subject: `Função nova: ${nick} agora joga de ${LABEL[to]}`,
    body: player.isStarter ? 'O treino terminou. As jogadas mudaram de mãos: vale reservar dias para ensaiar de novo.' : 'O treino terminou. Ele está pronto para disputar a vaga.',
  });
}

/** No meio do caminho ele pede ajuda. Prometer sessões individuais é palavra dada, com prazo. */
function askForHelp(state: FmCareerState, plan: RolePlan, player: RealPlayer): FmCareerState {
  const answer = (id: string, label: string, moraleDelta: number, responseSummary: string): InboxChoice => ({ id, label, moraleDelta, chemistryDelta: 0, boardDelta: 0, responseSummary });
  return pushInbox(state, {
    from: 'JOGADOR', senderName: player.nick, playerId: player.id, subject: 'Estou na metade do treino de função',
    body: `Já entendo o papel de ${LABEL[plan.to]}, mas no round rápido ainda volto ao jogo antigo. Consegue um treino só comigo?`,
    choices: [
      ...(promiseBlocker(state, player.id, 'TREINO_INDIVIDUAL') ? [] : [{ ...answer('PROMETE', 'Vai ter treino só seu', 4, 'Treino individual prometido.'), promise: 'TREINO_INDIVIDUAL' as const }]),
      answer('SEGUE', 'Siga no ritmo do time', -2, 'Ele segue no ritmo do time.'),
    ],
  });
}

/** Uma semana de treino de função. Quem saiu do clube leva o dele junto. */
export function advanceRolePlans(state: FmCareerState): FmCareerState {
  const plans = rolePlans(state);
  if (!plans.length) return state;
  const { weekTraining } = getDiary(state);
  const blocks = weekTraining?.weekAbs === absWeek(state) ? weekTraining.applied : [];
  const left: RolePlan[] = [];
  let next = state;
  for (const plan of plans) {
    const player = mine(state, plan.playerId);
    if (!player) continue;
    const done = round2(plan.done + rolePace(state, plan.playerId, plan.to, blocks)), half = plan.weeks / 2;
    next = updateUserPlayers(next, (p) => (p.id === player.id ? { ...p, fatigue: Math.min(100, p.fatigue + ROLE_FATIGUE) } : p));
    if (done >= plan.weeks) next = finish(next, plan, player);
    else {
      left.push({ ...plan, done });
      if (plan.done < half && done >= half) next = askForHelp(next, plan, player);
    }
  }
  return withDepth(next, { rolePlans: left });
}
const round2 = (v: number) => Math.round(v * 100) / 100;
