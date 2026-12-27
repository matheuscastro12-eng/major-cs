// O que as histórias deixam com prazo: em campo, no mercado, na evolução e no pedido de contrato.
import { clamp } from '../../career.ts';
import { getDepth, round1, withDepth } from '../depth/state.ts';
import { absWeek, getUserClub, startersOf } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import type { PrepCard } from '../../../types.ts';
import { bondAsk, bondOf, personOf, shiftBonds } from './people.ts';
import type { MoodCode, StoryEffect } from './types.ts';

/** Teto do vestiário inteiro, em pontos percentuais por round. */
export const STORY_CAP_PP = 4;
/** Semanas que um efeito vencido ainda fica no save, para o resumo citar. */
const KEEP_WEEKS = 2;

type FieldEffect = Extract<StoryEffect, { kind: 'CAMPO' }>;
type PersonalEffect = Exclude<StoryEffect, { kind: 'CAMPO' }>;
export type EffectDraft = Omit<FieldEffect, 'id' | 'from' | 'until' | 'rounds'> | Omit<PersonalEffect, 'id' | 'from' | 'until'>;

const isOn = (e: StoryEffect, now: number) => e.from <= now && now <= e.until;
const sameSlot = (a: EffectDraft | StoryEffect, b: StoryEffect) =>
  a.kind === b.kind && a.playerId === b.playerId && (a.kind !== 'CAMPO' || b.kind !== 'CAMPO' || a.code === b.code);

/** Vale a partir desta semana. O mesmo efeito na mesma pessoa troca o antigo, sem somar. */
export function addEffect(state: FmCareerState, draft: EffectDraft, weeks: number): FmCareerState {
  const now = absWeek(state);
  const effect = { ...draft, id: `efeito-${state.nextSerial}`, from: now, until: now + weeks - 1 } as StoryEffect;
  return withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { effects: [effect, ...getDepth(state).effects.filter((e) => !sameSlot(draft, e))] });
}
export const dropEffects = (state: FmCareerState, gone: (e: StoryEffect) => boolean): FmCareerState =>
  (getDepth(state).effects.some(gone) ? withDepth(state, { effects: getDepth(state).effects.filter((e) => !gone(e)) }) : state);
/** Vencido há mais de duas semanas ou de quem já saiu. */
export function pruneEffects(state: FmCareerState): FmCareerState {
  const squad = new Set(getUserClub(state).players.map((p) => p.id));
  const now = absWeek(state);
  return dropEffects(state, (e) => e.until < now - KEEP_WEEKS || (!!e.playerId && !squad.has(e.playerId)));
}

// ─── Em campo ────────────────────────────────────────────────────────────────

export interface StoryChip {
  id: string;
  code: MoodCode;
  playerId?: string;
  /** Pontos percentuais por round, para o time. */
  pp: number;
  /** Última semana absoluta. Sem ela, dura enquanto a relação durar. */
  until?: number;
  rounds?: [won: number, lost: number];
}

/** O nome que a tela dá a cada ficha, igual às chaves data.mood.* em pt-BR. */
const MOOD_NAME: Record<MoodCode, (nick: string) => string> = {
  CHAMADA: (n) => `Chamada com ${n}`, ESTRELA_CHAMA: (n) => `${n} chama o round`, PROTAGONISTA: (n) => `${n} com moral de protagonista`, VITRINE: (n) => `${n} joga na vitrine`,
  MAGOADO: (n) => `${n} guarda mágoa`, UNIDO: () => 'Vestiário fechado', RACHADO: () => 'Vestiário rachado', DUPLA: () => 'Dupla reconciliada', DOR: (n) => `${n} joga com dor`,
  DESPEDIDA: (n) => `Última temporada de ${n}`, FECHADO: (n) => `${n} do seu lado`, CONTRARIADO: (n) => `${n} joga de má vontade`,
  EMBALO: () => 'Time embalado', REVANCHE: () => 'Frase na parede', LIDO: () => 'Jogadas que vazaram',
};
export const moodName = (code: MoodCode, nick = ''): string => MOOD_NAME[code](nick);

const CLOSE_BOND = 78;
const BROKEN_BOND = 25;
const CLOSE_PP = 0.5;
const BROKEN_PP = -1;
const MAX_CLOSE = 3;
const MAX_BROKEN = 2;

/** Tudo que o vestiário leva para o servidor hoje, do que mais pesa ao que menos pesa. Efeito de quem está no banco não entra. */
export function storyChips(state: FmCareerState): StoryChip[] {
  const now = absWeek(state);
  const starters = startersOf(getUserClub(state));
  const plays = new Set(starters.map((p) => p.id));
  const told = getDepth(state).effects.flatMap((e): StoryChip[] => (e.kind === 'CAMPO' && isOn(e, now) && (!e.playerId || plays.has(e.playerId)) && (!e.clubId || e.clubId === state.nextOpponentId)
    ? [{ id: e.id, code: e.code, pp: e.value, until: e.until, ...(e.playerId && { playerId: e.playerId }), ...(e.rounds && { rounds: e.rounds }) }] : []));
  const bonds = starters.map((p) => ({ id: p.id, bond: bondOf(state, p.id) })).sort((a, b) => b.bond - a.bond);
  const close = bonds.filter((b) => b.bond >= CLOSE_BOND).slice(0, MAX_CLOSE).map((b): StoryChip => ({ id: `fechado-${b.id}`, code: 'FECHADO', playerId: b.id, pp: CLOSE_PP }));
  const upset = bonds.filter((b) => b.bond < BROKEN_BOND).slice(-MAX_BROKEN).map((b): StoryChip => ({ id: `contrariado-${b.id}`, code: 'CONTRARIADO', playerId: b.id, pp: BROKEN_PP }));
  return [...told, ...close, ...upset].sort((a, b) => Math.abs(b.pp) - Math.abs(a.pp) || (a.id < b.id ? -1 : 1));
}

/** Soma das fichas, com teto. */
export const storyPp = (state: FmCareerState): number => round1(clamp(storyChips(state).reduce((s, c) => s + c.pp, 0), -STORY_CAP_PP, STORY_CAP_PP));

/** As mesmas fichas como a partida ao vivo as lê: acendem com nome e contam os rounds. O teto do vestiário já vem descontado. */
export function storyCards(state: FmCareerState): PrepCard[] {
  const chips = storyChips(state);
  const room = Math.min(1, STORY_CAP_PP / Math.max(1, Math.abs(chips.reduce((s, c) => s + c.pp, 0))));
  const { players } = getUserClub(state);
  return chips.map(({ id, code, playerId, pp }) => ({ id, source: 'PEOPLE', when: 'ALWAYS', pp: Math.round(pp * room * 100) / 100, label: moodName(code, players.find((p) => p.id === playerId)?.nick) }));
}

const SHINE = 1.4;
const MAX_SHINE = 4;
/**
 * De quem é o momento: o dono da ficha rende acima do que rende, e os outros quatro cedem o mesmo tanto. O time não fica
 * mais forte por aqui; é o placar individual que mostra a história.
 */
export function storyShine(state: FmCareerState): Record<string, number> {
  const ids = startersOf(getUserClub(state)).map((p) => p.id);
  const own = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const c of storyChips(state)) if (c.playerId && c.playerId in own) own[c.playerId] += c.pp * SHINE;
  const capped = ids.map((id) => clamp(own[id], -MAX_SHINE, MAX_SHINE));
  const mean = capped.reduce((a, b) => a + b, 0) / Math.max(1, ids.length);
  return Object.fromEntries(ids.map((id, i) => [id, round1(capped[i] - mean)]));
}

/** Rounds jogados com cada ficha no ar, para o resumo contar o que ela rendeu. */
export function creditStoryRounds(state: FmCareerState, won: number, lost: number): FmCareerState {
  const live = new Set(storyChips(state).map((c) => c.id));
  if (!live.size || won + lost === 0) return state;
  return withDepth(state, {
    effects: getDepth(state).effects.map((e) => (e.kind === 'CAMPO' && live.has(e.id) ? { ...e, rounds: [(e.rounds?.[0] ?? 0) + won, (e.rounds?.[1] ?? 0) + lost] } : e)),
  });
}

const RATED_MAPS = 24;
/** Guarda o rating de cada um do elenco neste mapa. */
export function creditRatings(state: FmCareerState, lines: { playerId: string; rating: number }[]): FmCareerState {
  const now = absWeek(state);
  const { ratings } = getDepth(state);
  const mine = getUserClub(state).players.flatMap((p) => {
    const line = lines.find((l) => l.playerId === p.id);
    return line || ratings[p.id] ? [[p.id, [...(line ? [[now, line.rating] as [number, number]] : []), ...(ratings[p.id] ?? [])].slice(0, RATED_MAPS)] as const] : [];
  });
  return withDepth(state, { ratings: Object.fromEntries(mine) });
}
/** Rating médio nos últimos mapas, ou desde uma semana absoluta. */
export function ratingOf(state: FmCareerState, playerId: string, { since = -Infinity, last = RATED_MAPS }: { since?: number; last?: number } = {}): { rating: number; maps: number } {
  const seen = (getDepth(state).ratings[playerId] ?? []).filter(([week]) => week >= since).slice(0, last);
  return { rating: seen.length ? Math.round((seen.reduce((s, [, r]) => s + r, 0) / seen.length) * 100) / 100 : 0, maps: seen.length };
}

// ─── Fora do servidor ────────────────────────────────────────────────────────

const product = (state: FmCareerState, kind: 'MERCADO' | 'EVOLUCAO', playerId: string) => {
  const now = absWeek(state);
  return getDepth(state).effects.reduce((v, e) => (e.kind === kind && e.playerId === playerId && isOn(e, now) ? v * e.value : v), 1);
};
/** Quantas vezes mais (ou menos) este jogador é procurado agora. */
export const marketPull = (state: FmCareerState, playerId: string): number => product(state, 'MERCADO', playerId);
/** Quantas vezes mais rápido ele evolui agora. */
export const growthPull = (state: FmCareerState, playerId: string): number => product(state, 'EVOLUCAO', playerId);

/** O que a relação e as histórias fazem com o pedido de renovação: −0,08 = pede 8% a menos. */
export function askShift(state: FmCareerState, playerId: string): number {
  const now = absWeek(state);
  const told = getDepth(state).effects.reduce((s, e) => (e.kind === 'SALARIO' && e.playerId === playerId && isOn(e, now) ? s + e.value : s), 0);
  return clamp(bondAsk(state, playerId) + told, -0.2, 0.25);
}

const BENCHED_BOND = -7;
const PROMOTED_BOND = 5;
/** Ir para o banco mexe com qualquer um; com quem não suporta o banco, o dobro. */
export const shiftStarterBonds = (state: FmCareerState, up: RealPlayer, down: RealPlayer): FmCareerState =>
  shiftBonds(shiftBonds(state, { [up.id]: PROMOTED_BOND }, { code: 'TITULAR' }), { [down.id]: BENCHED_BOND * (personOf(down).nerve === 'BANCO' ? 2 : 1) }, { code: 'BANCO' });
