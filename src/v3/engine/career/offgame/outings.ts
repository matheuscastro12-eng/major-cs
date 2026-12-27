// Sair junto: marcar, quem gosta de quê, o que a noite rende e o que pode dar errado. Nunca é obrigatório.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { clamp } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { postFan } from '../../immersion/backstagePhone.ts';
import ptBR from '../../../i18n/locales/pt-BR.ts';
import { chemOf, USUAL_CHEMISTRY, withChem, WORKED_CHEMISTRY } from '../chem/chem.ts';
import { affinityOf, getLanguageAdaptation, growPairs, pairKey, pairsOf } from '../depth/lockerRoom.ts';
import { getWeeklySchedule } from '../depth/staff.ts';
import { getDepth, hash01, pct, round1, withDepth } from '../depth/state.ts';
import { addNote, getDiary, MATCH_DAY } from '../diary.ts';
import { absWeek, book, drawKey, getUserClub, isBuilding, rngFor, shiftChemistry, startersOf, updateUserPlayers } from '../shared.ts';
import { frictionOf, personOf, shiftBonds } from '../story/people.ts';
import type { FmCareerState } from '../types.ts';
import { OUTING_IDS, OUTINGS, outingSpec } from './catalog.ts';
import type { GameResult, GameSetup } from './games/types.ts';
import type { OutingDay, OutingId, OutingNight, OutingPlan, OutingTwist, Taste, TwistCode } from './types.ts';

/** Atividades por semana, cada uma uma vez só. */
export const MAX_OUTINGS = 2;
/** Nota da comissão, na escala dos minigames. */
export const STAFF_SCORE = 0.5;
const NIGHT_LOG = 24;

// ─── Gosto ───────────────────────────────────────────────────────────────────

/** 0..1. É da pessoa: o mesmo em qualquer save. */
export const tasteScore = (p: RealPlayer, what: OutingId): number => round1(clamp(hash01(`${p.id}-gosto-${what}`) + (OUTINGS[what].leans[personOf(p).temper] ?? 0), 0, 1) * 10) / 10;
export const tasteOf = (p: RealPlayer, what: OutingId): Taste => { const v = tasteScore(p, what); return v >= 0.62 ? 'GOSTA' : v < 0.24 ? 'NAO_GOSTA' : 'TANTO_FAZ'; };
/** O que o técnico já sabe. null: só convivendo. */
export const knownTaste = (state: FmCareerState, p: RealPlayer, what: OutingId): Taste | null => (chemOf(state).known[p.id]?.includes(what) ? tasteOf(p, what) : null);
const ENJOY: Record<Taste, number> = { GOSTA: 1.3, TANTO_FAZ: 1, NAO_GOSTA: 0.5 };
const CHEER: Record<Taste, number> = { GOSTA: 2, TANTO_FAZ: 0, NAO_GOSTA: -1 };

// ─── Marcar ──────────────────────────────────────────────────────────────────

const ofWeek = (state: FmCareerState) => {
  const { plans, nights } = chemOf(state), now = absWeek(state);
  return { plans: plans.filter((p) => p.absWeek === now), nights: nights.filter((n) => n.absWeek === now) };
};
export const weekOutings = ofWeek;
/** Dias que ainda dá para usar nesta semana. */
export const outingDays = (state: FmCareerState): OutingDay[] => {
  const today = getDiary(state).day, { plans, nights } = ofWeek(state), taken = [...plans, ...nights].map((x) => x.day);
  return ([0, 1, 2, 3, 4, 6] as OutingDay[]).filter((d) => d >= today && !taken.includes(d));
};
export interface OutingToll { costK: number; fatigue: number; place: 'FOLGA' | 'NOITE' | 'VESPERA' | 'DOMINGO' }
/** O preço e o cansaço de uma noite. Folga cansa menos e rende mais; véspera de jogo cansa mais. */
export function outingToll(state: FmCareerState, what: OutingId, heads: number, day: OutingDay): OutingToll {
  const { baseK, headK, tires = 0 } = OUTINGS[what];
  const place = day === 6 ? 'DOMINGO' : getWeeklySchedule(state).blocks[day].kind === 'DESCANSO' ? 'FOLGA' : day === MATCH_DAY - 1 ? 'VESPERA' : 'NOITE';
  return { costK: Math.max(1, Math.round(baseK + headK * heads)), fatigue: { FOLGA: 3, DOMINGO: 3, NOITE: 4, VESPERA: 7 }[place] + tires, place };
}
export type OutingBlock = 'BUILDING' | 'LIVE' | 'SAME' | 'LIMIT' | 'DAY' | 'FEW' | 'MANY' | 'CASH';
/** Por que não dá. null: pode marcar. */
export function outingBlock(state: FmCareerState, what: OutingId, ids: readonly string[], day: OutingDay): OutingBlock | null {
  const { plans, nights } = ofWeek(state), all = [...plans, ...nights], spec = OUTINGS[what];
  if (isBuilding(state)) return 'BUILDING';
  if (state.liveMatch) return 'LIVE';
  if (all.some((x) => x.what === what)) return 'SAME';
  if (all.length >= MAX_OUTINGS) return 'LIMIT';
  if (!outingDays(state).includes(day)) return 'DAY';
  if (ids.length < spec.min) return 'FEW';
  if (ids.length > spec.max) return 'MANY';
  return getUserClub(state).balanceK < outingToll(state, what, ids.length, day).costK ? 'CASH' : null;
}
export function planOuting(state: FmCareerState, what: OutingId, ids: string[], day: OutingDay): FmCareerState {
  if (outingBlock(state, what, ids, day)) return state;
  return withChem(state, { plans: [...chemOf(state).plans, { absWeek: absWeek(state), day, what, ids }] });
}
export const dropOuting = (state: FmCareerState, what: OutingId): FmCareerState =>
  withChem(state, { plans: chemOf(state).plans.filter((p) => p.what !== what || p.absWeek !== absWeek(state)) });
const cleared = (state: FmCareerState, plan: OutingPlan) => withChem(state, { plans: chemOf(state).plans.filter((p) => p.what !== plan.what || p.absWeek !== plan.absWeek) });
/** Por que a noite marcada não vai acontecer: alguém saiu do elenco, ou o dinheiro acabou. null: está de pé. */
export const planBlock = (state: FmCareerState, plan: OutingPlan): OutingBlock | null =>
  outingSpec(plan.what) ? outingBlock(cleared(state, plan), plan.what, guestsOf(state, plan.ids).map((p) => p.id), plan.day) : null;
/** Marcada para hoje e ainda por fazer. */
export const outingToday = (state: FmCareerState): OutingPlan | undefined => ofWeek(state).plans.find((p) => p.day === getDiary(state).day);
export const setOutingAuto = (state: FmCareerState, on: boolean): FmCareerState => {
  const chem = { ...chemOf(state) };
  delete chem.auto;
  return withDepth(state, { chem: { ...chem, ...(on && { auto: true as const }) } });
};
/** Quem já foi menos vai primeiro: a sugestão de lista para uma atividade. A de dois junta quem menos se dá. */
export function suggestGuests(state: FmCareerState, what: OutingId): string[] {
  const five = startersOf(getUserClub(state)), { max } = OUTINGS[what];
  if (max > 2) return five.slice(0, max).map((p) => p.id);
  const [cold] = pairsOf(five).sort((x, y) => affinityOf(state, ...x) - affinityOf(state, ...y));
  return cold?.map((p) => p.id) ?? [];
}

// ─── O que rende ─────────────────────────────────────────────────────────────

/** A nota vira rendimento: meio é o da comissão; a nota cheia passa de três vezes isso. */
const workOf = (score: number): number => (score <= STAFF_SCORE ? 0.9 * score : 0.45 + (score - STAFF_SCORE) * 1.9);
const FADE_WEEKS = 8;
/** Repetir o programa com a mesma gente rende menos por oito semanas. */
export function outingFade(state: FmCareerState, what: OutingId, ids: readonly string[]): number {
  const now = absWeek(state);
  const again = chemOf(state).nights.filter((n) => n.what === what && now - n.absWeek < FADE_WEEKS && n.ids.filter((id) => ids.includes(id)).length >= 2).length;
  return Math.max(0.4, 0.8 ** again);
}
const CLASH = 0.6;
type Lights = Pick<GameResult, 'stars' | 'cold'>;
function pairGain(state: FmCareerState, plan: OutingPlan, a: RealPlayer, b: RealPlayer, score: number, { stars = [], cold = [] }: Lights = {}): number {
  const { pull, caller = 1 } = OUTINGS[plan.what], { place } = outingToll(state, plan.what, plan.ids.length, plan.day);
  const lit = (p: RealPlayer) => (stars.includes(p.id) ? 1.1 : cold.includes(p.id) ? 0.85 : 1);
  return pull * workOf(score) * ((ENJOY[tasteOf(a, plan.what)] + ENJOY[tasteOf(b, plan.what)]) / 2) * outingFade(state, plan.what, plan.ids) * (place === 'FOLGA' || place === 'DOMINGO' ? 1.15 : 1)
    * (a.role === 'IGL' || b.role === 'IGL' ? caller : 1) * (frictionOf(a, b) >= CLASH ? 0.8 : 1) * lit(a) * lit(b);
}
/** O time inteiro só sente quando quase todo mundo foi. A comissão leva até o normal; dali em diante, só quem conduz bem. */
function groupGain(state: FmCareerState, ids: readonly string[], score: number, played: boolean): number {
  const crowd = ids.length >= 4;
  if (state.chemistry >= (played ? WORKED_CHEMISTRY : USUAL_CHEMISTRY)) return 0;
  return crowd ? 1 + Number(played && score >= 0.8) : Number(played && score >= 0.8);
}
const guestsOf = (state: FmCareerState, ids: readonly string[]) => getUserClub(state).players.filter((p) => ids.includes(p.id));

/** Quanto cada dupla ganha com a comissão e com nota cheia. Não conta o gosto que o técnico ainda não viu. */
export function outingForecast(state: FmCareerState, plan: OutingPlan): { staff: number; best: number } {
  const pairs = pairsOf(guestsOf(state, plan.ids));
  if (!pairs.length) return { staff: 0, best: 0 };
  const blind = (score: number) => round1(pairs.reduce((sum, [a, b]) => {
    const seen = (p: RealPlayer) => ENJOY[knownTaste(state, p, plan.what) ?? 'TANTO_FAZ'], real = (ENJOY[tasteOf(a, plan.what)] + ENJOY[tasteOf(b, plan.what)]) / 2;
    return sum + (pairGain(state, plan, a, b, score) / real) * ((seen(a) + seen(b)) / 2) * (1 - affinityOf(state, a, b) / 125);
  }, 0) / pairs.length);
  return { staff: blind(STAFF_SCORE), best: blind(1) };
}

// ─── A noite ─────────────────────────────────────────────────────────────────

function drawTwist(state: FmCareerState, plan: OutingPlan, guests: RealPlayer[]): OutingTwist | undefined {
  const rng = rngFor(state, `saida-${plan.what}-${plan.day}`);
  let roll = rng();
  for (const [code, odds] of Object.entries(OUTINGS[plan.what].risk) as [TwistCode, number][]) {
    if ((roll -= odds) >= 0) continue;
    if (code !== 'TRETA') return { code };
    const [hot] = pairsOf(guests).sort((x, y) => frictionOf(...y) - frictionOf(...x));
    return { code, pair: [hot[0].id, hot[1].id] };
  }
  return undefined;
}
export const TWIST_TOLL = { late: 4, row: -4, leakBoard: 0, leakFans: 1 } as const;

const POSTS = ['data.chem.post.1', 'data.chem.post.2', 'data.chem.post.3'] as const;
/** Faz a atividade marcada. `result` null: a comissão tocou. */
export function runOuting(input: FmCareerState, plan: OutingPlan, result: GameResult | null): FmCareerState {
  const spec = outingSpec(plan.what), guests = guestsOf(input, plan.ids);
  const free = cleared(input, plan);
  if (!spec || planBlock(input, plan)) return free;
  const settled: OutingPlan = { ...plan, ids: guests.map((p) => p.id) };
  const score = clamp(result?.score ?? STAFF_SCORE, 0, 1), toll = outingToll(free, plan.what, guests.length, plan.day), pairs = pairsOf(guests);
  const twist = drawTwist(free, settled, guests), chemistry = groupGain(free, settled.ids, score, !!result);
  let state = book(free, `Atividade do elenco: ${ptBR[`chem.out.${plan.what}`]}`, -toll.costK, 'FOLHA');
  for (const [a, b] of pairs) state = growPairs(state, [a.id, b.id], pairGain(free, settled, a, b, score, result ?? {}));
  if (chemistry) state = shiftChemistry(state, chemistry, 'ATIVIDADE', plan.what);
  if (twist?.pair) state = shiftChemistry(growPairs(state, twist.pair, TWIST_TOLL.row), -1, 'TRETA', guests.filter((p) => twist.pair!.includes(p.id)).map((p) => p.nick).join(' × '));
  const tired = toll.fatigue + (twist?.code === 'ATRASO' ? TWIST_TOLL.late : 0);
  state = updateUserPlayers(state, (p) => (settled.ids.includes(p.id) ? { ...p, fatigue: pct(p.fatigue + tired), morale: pct(p.morale + CHEER[tasteOf(p, plan.what)] + (spec.morale ?? 0)) } : p));
  if (spec.relief) {
    const { condition } = getDepth(state);
    state = withDepth(state, { condition: { ...condition, ...Object.fromEntries(settled.ids.flatMap((id) => (condition[id] ? [[id, { ...condition[id], burnoutRisk: pct(condition[id].burnoutRisk - spec.relief!) }]] : []))) } });
  }
  if (spec.bond) state = shiftBonds(state, Object.fromEntries(settled.ids.map((id) => [id, spec.bond!])));
  if (spec.language) {
    const { languageAdaptation } = getDepth(state);
    const pupils = guests.filter((p) => getLanguageAdaptation(free, p) < 100);
    state = withDepth(state, { languageAdaptation: { ...languageAdaptation, ...Object.fromEntries(pupils.map((p) => [p.id, round1(pct(getLanguageAdaptation(free, p) + spec.language! * workOf(score) / 0.9))])) } });
  }
  if (twist?.code === 'VAZOU') state = { ...state, hltv: shiftFans(state.hltv, TWIST_TOLL.leakFans) };
  if (twist?.code === 'VAZOU') {
    const rng = rngFor(free, `saida-post-${plan.what}`);
    const text = ptBR[POSTS[Math.floor(rng() * POSTS.length)]].replace('{club}', getUserClub(state).name);
    state = { ...state, immersion: { ...state.immersion, phone: postFan(state.immersion.phone, state, text, rng) } };
  }
  const learned = learn(free, settled, guests, score, !!result);
  const { known, nights } = chemOf(state);
  const night: OutingNight = {
    ...settled, score: result ? round1(score * 100) / 100 : null, chemistry, learned,
    pairs: pairs.map(([a, b]) => [pairKey(a.id, b.id), Math.round(affinityOf(free, a, b)), Math.round(affinityOf(state, a, b))]), ...(twist && { twist }), ...(result?.story && { story: result.story }),
  };
  const now = { ...known };
  for (const x of learned) now[x.id] = [...(now[x.id] ?? []), x.what];
  return addNote(withChem(state, { known: now, nights: [night, ...nights].slice(0, NIGHT_LOG) }), { code: 'OUTING', refId: plan.what });
}
/** Quem foi mostra se gostou. A conversa boa ainda conta do que mais alguém gosta. */
function learn(state: FmCareerState, plan: OutingPlan, guests: RealPlayer[], score: number, played: boolean): OutingNight['learned'] {
  const { known } = chemOf(state), news = guests.filter((p) => !known[p.id]?.includes(plan.what)).map((p) => ({ id: p.id, what: plan.what }));
  const { reveals = 0 } = OUTINGS[plan.what];
  const rng = rngFor(state, `gostos-${plan.what}`);
  const hidden = guests.flatMap((p) => OUTING_IDS.filter((w) => w !== plan.what && !known[p.id]?.includes(w)).map((what) => ({ id: p.id, what })));
  const count = Math.min(hidden.length, reveals * (played ? 1 + Number(score >= 0.8) : 1) - Number(!played && reveals > 0));
  for (let i = 0; i < count; i++) news.push(...hidden.splice(Math.floor(rng() * hidden.length), 1));
  return news;
}

// ─── No relógio ──────────────────────────────────────────────────────────────

/** O dia em que a comissão marca: a primeira folga da semana ou, sem folga, quarta. */
function staffDay(state: FmCareerState): OutingDay {
  const rest = getWeeklySchedule(state).blocks.findIndex((b) => b.kind === 'DESCANSO');
  return (rest < 0 ? 2 : rest) as OutingDay;
}
/** A comissão roda as atividades de grupo, da que faz mais tempo que não sai à mais recente, e foge do que já viu dar errado. */
function staffPlan(state: FmCareerState, day: OutingDay): OutingPlan | null {
  const { nights } = chemOf(state), five = startersOf(getUserClub(state));
  const last = (what: OutingId) => nights.find((n) => n.what === what)?.absWeek ?? -1;
  const dull = (what: OutingId) => five.filter((p) => knownTaste(state, p, what) === 'NAO_GOSTA').length;
  const [what] = OUTING_IDS.filter((w) => OUTINGS[w].min <= 5 && OUTINGS[w].max >= 5).sort((a, b) => last(a) - last(b) || dull(a) - dull(b) || hash01(`${drawKey(state)}-${a}`) - hash01(`${drawKey(state)}-${b}`));
  const plan: OutingPlan = { absWeek: absWeek(state), day, what, ids: five.map((p) => p.id) };
  return getUserClub(state).balanceK >= STAFF_MIN_K && !outingBlock(state, what, plan.ids, day) ? plan : null;
}
/** Com o caixa abaixo disto a comissão não gasta por conta própria. */
const STAFF_MIN_K = 60;

/** Fim do dia: o que estava marcado e ninguém conduziu, a comissão toca. */
export function closeOutingDay(state: FmCareerState, day: number): FmCareerState {
  if (!getDepth(state).chem || day === MATCH_DAY) return state;
  const { plans, nights } = ofWeek(state), booked = plans.find((p) => p.day === day);
  if (booked) return runOuting(state, booked, null);
  const own = chemOf(state).auto && !plans.length && !nights.length && day === staffDay(state) ? staffPlan(state, day as OutingDay) : null;
  return own ? runOuting(state, own, null) : state;
}
/** A semana virada de uma vez: o que ficou marcado sai com a comissão. */
export const closeOutingWeek = (state: FmCareerState): FmCareerState => {
  const from = getDiary(state).day;
  return [0, 1, 2, 3, 4, 6].filter((d) => d >= from).reduce((s, day) => closeOutingDay(s, day), state);
};

// ─── Para o minigame ─────────────────────────────────────────────────────────

/** Cada vez que o técnico conduz a mesma atividade ela fica um pouco mais difícil. */
export const outingLevel = (state: FmCareerState, what: OutingId): number => Math.min(0.9, 0.25 + chemOf(state).nights.filter((n) => n.what === what && n.score !== null).length * 0.2);
export function gameSetup(state: FmCareerState, plan: OutingPlan): GameSetup {
  const guests = guestsOf(state, plan.ids), start = state.depth?.start;
  // Quem brigou nas primeiras semanas já chega como a dupla da noite.
  const feud = start?.open === 'BRIGA' && !start.off && start.pair.every((id) => guests.some((g) => g.id === id)) ? start.pair : null;
  const pair = feud ?? (guests.length === 2 ? [guests[0].id, guests[1].id] : null);
  return {
    seed: `${drawKey(state)}-${plan.absWeek}-${plan.what}`, difficulty: outingLevel(state, plan.what),
    guests: guests.map((p) => ({ id: p.id, nick: p.nick, nation: p.nationality, role: p.role, taste: knownTaste(state, p, plan.what) ? tasteScore(p, plan.what) : null })),
    ...(pair && { pair: [pair[0], pair[1]] as [string, string] }),
  };
}
