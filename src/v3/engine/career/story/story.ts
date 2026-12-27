// As histórias do elenco: quem abre, quando a carta sai, o que a resposta faz e como a conta volta semanas depois.
// Uma conversa por semana, no máximo. O roteiro está em scenes.ts; aqui fica só o motor.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { clamp } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { addPledgedGoal, expectedRankNow, isSplitStart, splitDeadline, winsGoal } from '../board.ts';
import { bringSaleOffer, forgetPlayer, isPaused, saleBlocker } from '../depth/deals.ts';
import type { SaleBlocker } from '../depth/deals.ts';
import { retirePlayer } from '../depthMechanics.ts';
import { activePromises, breakWord, getInfluence, getPairChemistry, growPairs, pledge, PROMISE_TOLL } from '../depth/lockerRoom.ts';
import { shiftBooks } from '../depth/playbook.ts';
import { shiftRivalry } from '../depth/press.ts';
import { getDepth, hash01, pct, withDepth } from '../depth/state.ts';
import type { PlayerPromise } from '../depth/types.ts';
import { deskLock } from '../depth/window.ts';
import { absDay, CLOSING_DAY, firstDayOf, freeDays, getDiary, onCooldown, openDecision, setCooldown, trainedDays, wasShown, withDiary } from '../diary.ts';
import { negotiateContractRenewal } from '../market.ts';
import { absWeek, benchOf, book, drawKey, getUserClub, pushInbox, pushNews, rngFor, rungOf, shiftBoard, startersOf, updateUserPlayers } from '../shared.ts';
import type { FmCareerState, InboxMessage, SponsorGoal } from '../types.ts';
import { easeMove } from '../base/rules.ts';
import { addEffect, pruneEffects, ratingOf } from './effects.ts';
import { bondOf, frictionOf, personOf, shiftBonds } from './people.ts';
import { tellPaper } from './papers.ts';
import { momentOf, takesTheRoom, tauntBefore } from './aftermath.ts';
import type { Moment } from './aftermath.ts';
import { ARCS, fromOutside, HOT_MAPS } from './scenes.ts';
import type { Cast } from './scenes.ts';
import type { ArcKind, Deed, Ending, Reaction, SaidLine, SceneChoice, StoryArc, StoryLetter, StoryParams, Trait, Who } from './types.ts';

/** O que cada um do elenco sente por ouvir algo de que gosta ou não gosta. */
const TRAIT_BOND = 4;
/** Deixar a carta sem resposta também é resposta. */
const SILENCE_BOND = -6;
const SILENCE_BOARD = -3;
/** Quanto da mudança na relação vira moral na hora. */
const BOND_TO_MORALE = 0.5;
const ARC_LIMIT = 48;
const SAID_LIMIT = 60;
/** Cena de lembrete: sem resposta, só a cobrança de uma promessa perto de vencer. */
export const WARNING = 'COBRA';
/** Histórias do elenco ao mesmo tempo, contando as que só esperam uma promessa vencer. */
const MAX_OPEN = 4;
/** Semanas em que a mesma pessoa não puxa outra história. */
const PERSON_GAP = 5;
/** Chance de um assunto novo aparecer em cada dia de conversa. */
const OPEN_CHANCE = 0.55;
/** Sem nada pendente no clube, sobra o dia a dia, que aparece menos. */
const EVERYDAY_CHANCE = 0.2;
/** Semanas em que uma frase ainda é lembrada. */
const RECALL_WEEKS = 30;

// ─── Leitura ─────────────────────────────────────────────────────────────────

export const activeArcs = (state: FmCareerState): StoryArc[] => getDepth(state).arcs.filter((a) => a.status === 'ATIVA');
const mine = (state: FmCareerState, id: string | undefined): RealPlayer | undefined => (id ? getUserClub(state).players.find((p) => p.id === id) : undefined);
const castOf = (state: FmCareerState, arc: StoryArc): Cast => ({ state, arc, self: mine(state, arc.playerId), other: mine(state, arc.otherId) });
/** O que acabou com a conversa: saiu o dono da história, saiu o outro lado, ou a escalação já resolveu a cena sobre os dois. */
function goneFrom(cast: Cast): StoryLetter['gone'] | null {
  const { arc, self, other } = cast;
  if (arc.playerId && !self) return 'SELF';
  const scene = arc.scene && ARCS[arc.kind].scenes[arc.scene];
  if (!scene || !scene.pair) return null;
  return !other ? 'OTHER' : scene.facts?.(cast) === null ? 'LINEUP' : null;
}
const canPlay = (cast: Cast) => !goneFrom(cast);
/** Por que a carta perdeu o sentido antes da resposta. */
export function storyGone(state: FmCareerState, message: InboxMessage): StoryLetter['gone'] | null {
  const arc = message.story && getDepth(state).arcs.find((a) => a.id === message.story!.arcId && a.asked === message.id);
  return message.story?.gone ?? (arc ? goneFrom(castOf(state, arc)) : null);
}
/** O melhor reserva, para quem vai parar um pouco. */
const bestBench = (state: FmCareerState, role: RealPlayer['role'] | undefined) =>
  [...benchOf(getUserClub(state))].sort((a, b) => Number(b.role === role) - Number(a.role === role) || b.overall - a.overall)[0];

/** De quem o efeito fala. */
export function whoOf(state: FmCareerState, arc: StoryArc, who: Who | undefined): RealPlayer | undefined {
  const { self, other } = castOf(state, arc);
  return who === 'SELF' ? self : who === 'OTHER' ? other : who === 'BENCH' ? bestBench(state, self?.role) : undefined;
}

/** Quem no elenco reage a uma resposta, do que mais muda ao que menos muda. */
function reactionsTo({ state, arc, self, other }: Cast, choice: SceneChoice, silent = false): Reaction[] {
  return getUserClub(state).players.flatMap((p): Reaction[] => {
    const told = p.id === self?.id ? (choice.self ?? 0) + (silent ? SILENCE_BOND : 0) : p.id === other?.id ? choice.other ?? 0 : 0;
    if (told) return [{ playerId: p.id, nick: p.nick, delta: told }];
    // Quem está na conversa responde por ela; o resto do elenco responde pelo próprio jeito.
    if (p.id === arc.playerId) return [];
    const { temper, ambition, nerve } = personOf(p);
    const traits: Trait[] = [temper, ambition, nerve];
    const liked = traits.find((x) => choice.likes?.includes(x));
    const hated = traits.find((x) => choice.hates?.includes(x));
    if (!!liked === !!hated) return [];
    return [{ playerId: p.id, nick: p.nick, delta: liked ? TRAIT_BOND : -TRAIT_BOND, trait: (liked ?? hated)! }];
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || b.delta - a.delta);
}

/** Promessas de pé que esta resposta quebra: quem vai para o banco tinha a palavra do técnico. */
const brokenBy = (state: FmCareerState, arc: StoryArc, deeds: Deed[]): PlayerPromise[] => deeds.flatMap((d) => {
  const down = d.do === 'SWAP' ? whoOf(state, arc, d.down) : undefined;
  return down ? activePromises(state, down.id).filter((p) => p.kind === 'SEM_BANCO' || p.kind === 'TITULAR_FIXO' || p.kind === 'TITULAR_AWP') : [];
});

/** Resposta que promete uma venda só vale se a venda puder acontecer, e a que renova, com a mesa aberta. null = pode. */
const blockerOf = (state: FmCareerState, arc: StoryArc, deeds: Deed[]): SaleBlocker | null => {
  if (deeds.some((d) => d.do === 'RENEW') && deskLock(state)) return 'CLOSED';
  const offer = deeds.find((d) => d.do === 'OFFER');
  const blocker = offer ? saleBlocker(state, { playerId: arc.playerId, buyerId: offer.clubId, priceK: offer.priceK }) : null;
  // Com um campeonato no meio, a proposta combinada chega depois dele.
  return blocker !== 'LIVE' && isPaused(blocker) ? null : blocker;
};

export interface StoryOption {
  id: string;
  choice: SceneChoice;
  /** Por que ela não pode ser dada agora. */
  blocker: SaleBlocker | null;
  reactions: Reaction[];
  breaks: PlayerPromise[];
  /** É a que vale para quem deixa a carta sem resposta. */
  silent: boolean;
  /** Aposta ou reencontro: o que cada final faz, quando ele já é o fim da conversa. */
  fates?: { good?: Deed[]; bad?: Deed[] };
}

const fatesOf = (cast: Cast, { next }: SceneChoice): StoryOption['fates'] => {
  const ends = next && ('roll' in next ? next.roll : 'rematch' in next ? next.rematch : null);
  if (!ends) return undefined;
  const [good, bad] = ends.map((id) => ARCS[cast.arc.kind].endings[id]?.(cast)?.deeds);
  return { good, bad };
};

/** Tudo que a tela mostra antes do clique: as respostas de agora, o que cada uma faz e quem reage. É a mesma lista que o motor aplica. */
export function storyOptions(state: FmCareerState, message: InboxMessage): StoryOption[] {
  const arc = message.story && getDepth(state).arcs.find((a) => a.id === message.story!.arcId);
  if (!arc || message.answered || arc.asked !== message.id || !arc.scene) return [];
  const cast = castOf(state, arc);
  if (!canPlay(cast)) return [];
  const silent = silentChoice(state, arc);
  return Object.entries(ARCS[arc.kind].scenes[arc.scene].choices(cast))
    .map(([id, choice]) => ({ id, choice, blocker: blockerOf(state, arc, choice.deeds), reactions: reactionsTo(cast, choice), breaks: brokenBy(state, arc, choice.deeds), silent: id === silent, fates: fatesOf(cast, choice) }));
}

// ─── Efeitos ─────────────────────────────────────────────────────────────────

const patchArc = (state: FmCareerState, id: string, change: Partial<StoryArc>): FmCareerState =>
  withDepth(state, { arcs: getDepth(state).arcs.map((a) => (a.id === id ? { ...a, ...change } : a)) });

function swapPlayers(state: FmCareerState, up: RealPlayer | undefined, down: RealPlayer | undefined): FmCareerState {
  if (!up || !down || up.isStarter || !down.isStarter) return state;
  const next = updateUserPlayers(state, (p) => (p.id === up.id ? { ...p, isStarter: true } : p.id === down.id ? { ...p, isStarter: false } : p));
  return pushNews(next, { category: 'Equipe', title: `${up.nick} entra no time titular`, body: `${down.nick} vai para o banco.` });
}

/** Folga nos próximos dias úteis ainda por treinar: o bloco deles não roda, e a agenda das outras semanas fica como está. */
function restDays(state: FmCareerState, days: number): FmCareerState {
  const done = trainedDays(state);
  const free = freeDays(state).slice(0, days);
  if (!free.length) return state;
  const { applied, gains } = done ? getDiary(state).weekTraining! : { applied: [] };
  return withDiary(state, {
    weekTraining: { weekAbs: absWeek(state), ...(gains && { gains }), doneMask: free.reduce((m, d) => m | (1 << d), done), applied: [...applied, ...free.map(() => ({ kind: 'DESCANSO' as const }))] },
  });
}

function applyDeed(state: FmCareerState, arc: StoryArc, deed: Deed): FmCareerState {
  const who = 'who' in deed ? whoOf(state, arc, deed.who) : undefined;
  switch (deed.do) {
    case 'PLEDGE': return who ? pledge(state, who.id, deed.kind, deed.weeks, arc.id, deed.target) : state;
    case 'BREAK': return who ? breakWord(state, who.id, deed.kind, arc.id) : state;
    case 'GOAL': return addPledgedGoal(state, {
      kind: deed.kind, target: deed.target, rewardK: deed.moneyK, confidenceReward: deed.reward, confidencePenalty: deed.penalty, arcId: arc.id,
      deadlineAbsWeek: deed.weeks ? absWeek(state) + deed.weeks - 1 : splitDeadline(state), ...(deed.young && { young: deed.young }),
    });
    case 'STRETCH': {
      const goal = winsGoal(state);
      const change = (g: SponsorGoal): SponsorGoal => ({
        ...g, target: deed.to, label: `Vencer ${deed.to} séries ${g.kind === 'VITORIAS_LAN' ? 'em LAN' : 'oficiais'}`, rewardK: Math.round(g.rewardK * deed.money),
        confidenceReward: Math.round(g.confidenceReward * (deed.money > 1 ? 1.5 : 0.6)), confidencePenalty: Math.round(g.confidencePenalty * (deed.money > 1 ? 1.8 : 0.6)),
      });
      return goal ? { ...state, boardroom: { ...state.boardroom, goals: state.boardroom.goals.map((g) => (g.id === goal.id ? change(g) : g)) } } : state;
    }
    case 'FIELD': return addEffect(state, { kind: 'CAMPO', code: deed.code, value: deed.pp, arcId: arc.id, ...(who && { playerId: who.id }), ...(deed.vs && { clubId: String(arc.facts.clubId) }) }, deed.weeks);
    case 'MARKET': return who ? addEffect(state, { kind: 'MERCADO', playerId: who.id, value: deed.factor, arcId: arc.id }, deed.weeks) : state;
    case 'GROWTH': return who ? addEffect(state, { kind: 'EVOLUCAO', playerId: who.id, value: deed.factor, arcId: arc.id }, deed.weeks) : state;
    case 'ASK': return who ? addEffect(state, { kind: 'SALARIO', playerId: who.id, value: deed.pct, arcId: arc.id }, deed.weeks) : state;
    case 'SWAP': return swapPlayers(state, whoOf(state, arc, deed.up), whoOf(state, arc, deed.down));
    case 'RENEW': return who ? negotiateContractRenewal(state, who.id, deed.salaryK, deed.months) : state;
    case 'OFFER': return who ? bringSaleOffer(state, { playerId: who.id, buyerId: deed.clubId, priceK: deed.priceK }) : state;
    case 'PAIR': return arc.otherId ? growPairs(state, [arc.playerId, arc.otherId], deed.by) : state;
    case 'BOND': return who ? shiftBonds(state, { [who.id]: deed.by }, { code: 'CONVERSA', about: arc.kind }) : state;
    case 'MORALE': return who ? updateUserPlayers(state, (p) => (p.id === who.id ? { ...p, morale: pct(p.morale + deed.by) } : p)) : state;
    case 'BOOK': return shiftBooks(state, deed.by);
    case 'REST': return restDays(state, deed.days);
    case 'BODY': {
      const ids = new Set(deed.who === 'SQUAD' ? getUserClub(state).players.map((p) => p.id) : who ? [who.id] : []);
      const { condition } = getDepth(state);
      const next = updateUserPlayers(state, (p) => (ids.has(p.id) ? { ...p, fatigue: pct(p.fatigue + deed.fatigue) } : p));
      return withDepth(next, {
        condition: { ...condition, ...Object.fromEntries([...ids].map((id) => [id, { jetlag: condition[id]?.jetlag ?? 0, burnoutRisk: pct((condition[id]?.burnoutRisk ?? 0) + deed.burnout) }])) },
      });
    }
    case 'BOARD': return shiftBoard(state, deed.by);
    case 'FANS': return { ...state, hltv: shiftFans(state.hltv, deed.by) };
    case 'RIVAL': return shiftRivalry(state, String(arc.facts.clubId), deed.by, getDepth(state).clubRivalries[String(arc.facts.clubId)]?.reason ?? `${arc.facts.score} no ${arc.facts.event}.`);
    case 'RETIRE': return who ? forgetPlayer(retirePlayer(state, who.id, deed.staff), who.id) : state;
    case 'ADAPT': return who ? easeMove(state, who.id, deed.weeks) : state;
    case 'MONEY': return arc.kind === 'MUDANCA' ? book(state, `Ajuda de custo: ${arc.facts.nick}`, deed.k, 'SEDE') : book(state, arc.kind === 'DESPEDIDA' ? 'Jogo de despedida' : `Campanha com ${arc.facts.nick}`, deed.k, 'TORCIDA');
    case 'RISK': case 'FORM': return state;
  }
}
const applyDeeds = (state: FmCareerState, arc: StoryArc, deeds: Deed[] = []) => deeds.reduce((s, d) => applyDeed(s, arc, d), state);

/** Relação e, na hora, um pouco de moral. */
function applyReactions(state: FmCareerState, arc: StoryArc, reactions: Reaction[]): FmCareerState {
  const delta = Object.fromEntries(reactions.map((r) => [r.playerId, r.delta]));
  return shiftBonds(updateUserPlayers(state, (p) => (delta[p.id] ? { ...p, morale: clamp(p.morale + Math.round(delta[p.id] * BOND_TO_MORALE), 0, 100) } : p)), delta, { code: 'CONVERSA', about: arc.kind });
}

// ─── Cartas ──────────────────────────────────────────────────────────────────

const BOARD_NAME = 'Conselho do clube';
/** Assunto na lista. É o mesmo texto de story.<história>.nome em pt-BR: a tela traduz pela frase. */
export const ARC_NAME: Record<ArcKind, string> = {
  CHAMADA: 'Quem chama o round', VAGA: 'A vaga no time', CONTRATO: 'O contrato', META: 'O que esperar de nós', SAIDA: 'Pensando em sair', CRISE: 'O time travou',
  BRIGA: 'Os dois não se falam', CORPO: 'O corpo pediu', DESPEDIDA: 'A última temporada', MOMENTO: 'A melhor fase',
  TITULO: 'Entrevista de campeão', QUEDA: 'Entrevista depois da queda', PROVOCA: 'O outro lado falou',
  TRETA: 'Gritaria no treino', VAZOU: 'Vazou jogada nossa', POST: 'O post da noite', TORCIDA: 'A torcida na porta', MANIA: 'A mania da sorte',
  MADRUGADA: 'Live até de madrugada', MESTRE: 'Uma hora a mais', CONVITE: 'Convite para um evento', MUDANCA: 'A mudança',
};

const letterFrom = (state: FmCareerState, arc: StoryArc) => {
  const self = mine(state, arc.playerId);
  if (fromOutside(arc.kind)) return { from: 'IMPRENSA' as const, senderName: String(arc.facts.rival ?? arc.facts.event), link: 'HLTV' as const, opponentId: String(arc.facts.clubId) };
  return arc.playerId
    ? { from: 'JOGADOR' as const, senderName: self?.nick ?? String(arc.facts.nick), ...(self && { playerId: self.id }), link: 'ELENCO' as const }
    : { from: 'DIRETORIA' as const, senderName: BOARD_NAME, link: 'FINANCAS' as const };
};

/** A última frase do técnico a esta pessoa que já teve desfecho, de outra história. */
const lastWordTo = (state: FmCareerState, arc: StoryArc): SaidLine | undefined => (fromOutside(arc.kind) ? [] : getDepth(state).said)
  .find((l) => l.playerId === arc.playerId && !fromOutside(l.kind) && l.outcome && l.arcId !== arc.id && l.choice !== 'SILENCIO' && absWeek(state) - l.absWeek <= RECALL_WEEKS);
const asRecall = ({ kind, scene, choice, absWeek: week, outcome }: SaidLine) => ({ kind, scene, choice, absWeek: week, ...(outcome && { outcome }) });

/** Escreve a carta da cena que venceu. Sem sentido hoje, a história termina ali. */
function askScene(state: FmCareerState, arc: StoryArc): FmCareerState {
  const cast = castOf(state, arc);
  const spec = ARCS[arc.kind].scenes[arc.scene!];
  if (!canPlay(cast)) return leave(state, arc);
  const facts = spec.facts ? spec.facts(cast) : {};
  if (!facts) return spec.lapse && ARCS[arc.kind].endings[spec.lapse] ? finish(state, arc, spec.lapse) : close(state, arc);
  const params: StoryParams = { ...arc.facts, ...facts };
  const ready: StoryArc = { ...arc, facts: params };
  const word = lastWordTo(state, arc);
  const next = pushInbox(state, {
    ...letterFrom(state, arc), subject: ARC_NAME[arc.kind], body: '',
    choices: Object.keys(spec.choices({ ...cast, arc: ready })).map((id) => ({ id, label: '', moraleDelta: 0, chemistryDelta: 0, boardDelta: 0, responseSummary: '' })),
    story: { arcId: arc.id, kind: arc.kind, scene: arc.scene!, params, ...(word && { recall: asRecall(word) }) },
  });
  return tellPaper(patchArc(next, arc.id, { asked: next.inbox[0].id, facts: params }), ready, arc.scene!);
}

const markLetter = (state: FmCareerState, id: string, change: (m: InboxMessage) => InboxMessage): FmCareerState =>
  ({ ...state, inbox: state.inbox.map((m) => (m.id === id ? change(m) : m)) });

/** A resposta: quem reage, o que muda agora e para onde a história vai. */
function reply(state: FmCareerState, arc: StoryArc, choiceId: string, silent: boolean): FmCareerState {
  const cast = castOf(state, arc);
  const choice = ARCS[arc.kind].scenes[arc.scene!].choices(cast)[choiceId];
  if (!choice) return state;
  const now = absWeek(state);
  const reactions = reactionsTo(cast, choice, silent);
  const scene = arc.scene!;
  let next = applyDeeds(applyReactions(state, arc, reactions), arc, choice.deeds);
  if (silent && ARCS[arc.kind].from === 'DIRETORIA') next = shiftBoard(next, SILENCE_BOARD);
  const line: SaidLine = { id: `dito-${next.nextSerial}`, absWeek: now, arcId: arc.id, playerId: arc.playerId, kind: arc.kind, scene, choice: silent ? 'SILENCIO' : choiceId };
  next = withDepth({ ...next, nextSerial: next.nextSerial + 1 }, { said: [line, ...getDepth(next).said].slice(0, SAID_LIMIT) });
  if (arc.asked) {
    const bench = choice.deeds.some((d) => d.do === 'SWAP' && d.up === 'BENCH') ? whoOf(state, arc, 'BENCH')?.nick : undefined;
    next = markLetter(next, arc.asked, (m) => ({
      ...m, read: m.read || !silent, answered: true,
      story: { ...m.story!, reply: { choice: choiceId, reactions, deeds: choice.deeds, ...(silent && { silent }), ...(bench && { bench }) } },
    }));
  }
  next = tellPaper(next, arc, `${scene}.${choiceId}`, silent);
  const path = [...arc.path, `${scene}.${choiceId}`];
  const step = choice.next;
  const base: Partial<StoryArc> = { path, asked: undefined, scene: null };
  if ('end' in step) return patchArc(next, arc.id, { ...base, status: 'FIM', ending: step.end, endedAbsWeek: now });
  if ('scene' in step) return patchArc(next, arc.id, { ...base, scene: step.scene, dueAbsWeek: now + step.weeks });
  if ('later' in step) return land(patchArc(next, arc.id, base), arc.id, step.later, step.weeks);
  if ('rematch' in step) return patchArc(next, arc.id, { ...base, duel: { clubId: String(arc.facts.clubId), until: now + step.weeks, won: step.rematch[0], lost: step.rematch[1] } });
  if ('form' in step) {
    const asked = choice.deeds.find((d) => d.do === 'FORM')!;
    const [good, bad] = step.form;
    return patchArc(next, arc.id, { ...base, dueAbsWeek: now + asked.weeks, check: { rating: asked.rating, since: now, good, bad } });
  }
  if ('roll' in step) {
    const risk = choice.deeds.find((d) => d.do === 'RISK');
    const [good, bad] = step.roll;
    const fell = rngFor(state, `historia-${arc.id}-${path.length}`)() * 100 < (risk?.do === 'RISK' ? risk.pct : 50);
    return land(patchArc(next, arc.id, base), arc.id, fell ? bad : good, step.weeks);
  }
  const refId = step.wait === 'PLEDGE' ? getDepth(next).promises.find((p) => p.arcId === arc.id && p.status === 'ATIVA')?.id
    : (next.boardroom.goals.find((g) => g.arcId === arc.id && g.status === 'ATIVA') ?? winsGoal(next))?.id;
  // Sem o que esperar, a conversa acabou ali.
  if (!refId) return patchArc(next, arc.id, { ...base, status: 'FIM', endedAbsWeek: now });
  return patchArc(next, arc.id, { ...base, wait: { on: step.wait, refId, kept: step.kept, broken: step.broken } });
}

/** O próximo passo pode ser outra cena ou um final com data. */
const land = (state: FmCareerState, arcId: string, step: string, weeks: number): FmCareerState => {
  const arc = getDepth(state).arcs.find((a) => a.id === arcId)!;
  const due = { dueAbsWeek: absWeek(state) + weeks, wait: undefined };
  return patchArc(state, arcId, step in ARCS[arc.kind].scenes ? { ...due, scene: step } : { ...due, scene: null, ending: step });
};

/** Responde uma vez à carta de uma história. */
export function answerStory(state: FmCareerState, messageId: string, choiceId: string): FmCareerState {
  const message = state.inbox.find((m) => m.id === messageId);
  const arc = message?.story && getDepth(state).arcs.find((a) => a.id === message.story!.arcId);
  if (!arc || storyOptions(state, message!).find((o) => o.id === choiceId)?.blocker !== null) return state;
  return reply(state, arc, choiceId, false);
}

// ─── Finais ──────────────────────────────────────────────────────────────────

const close = (state: FmCareerState, arc: StoryArc, ending?: string): FmCareerState =>
  patchArc(state, arc.id, { status: 'FIM', scene: null, asked: undefined, wait: undefined, duel: undefined, endedAbsWeek: absWeek(state), ...(ending && { ending }) });
/** Alguém da conversa foi embora: a carta aberta fecha dizendo quem. Quem ouviu "se vier proposta, eu libero" ainda escreve. */
function leave(state: FmCareerState, arc: StoryArc): FmCareerState {
  const gone = goneFrom(castOf(state, arc));
  const told = arc.asked && gone ? markLetter(state, arc.asked, (m) => ({ ...m, answered: true, story: { ...m.story!, gone } })) : state;
  return arc.wait?.on === 'PLEDGE' && ARCS[arc.kind].endings.FOI && getDepth(told).promises.some((p) => p.id === arc.wait!.refId && p.kind === 'LIBERAR') ? finish(told, arc, 'FOI', 'CUMPRIU') : close(told, arc);
}
/** Venda, troca, fim de contrato ou escalação nova no meio da conversa: a carta fecha na hora. */
export function dropGoneStories(state: FmCareerState): FmCareerState {
  const next = activeArcs(state).reduce((s, a) => (a.asked && !canPlay(castOf(s, a)) ? leave(s, a) : s), state);
  // Save antigo: a conversa acabou com quem saiu, e a carta ficou esperando uma resposta que não existe mais.
  const asked = new Set(getDepth(next).arcs.map((a) => a.asked));
  return next.inbox.filter((m) => m.story && !m.answered && m.choices.length > 0 && !asked.has(m.id)).reduce((s, { id }) => markLetter(s, id, (m) => ({
    ...m, answered: true, story: { ...m.story!, ...(m.playerId && !mine(s, m.playerId) && { gone: 'SELF' as const }) },
  })), next);
}

/** A conta que já foi cobrada quando a promessa ou a meta fechou, mais o que este final faz com cada um: só para a carta mostrar. */
function tollOf(state: FmCareerState, { wait, playerId }: StoryArc, { self = 0, other = 0 }: Ending, outcome?: SaidLine['outcome']): Deed[] {
  const kept = outcome === 'CUMPRIU';
  const goal = wait?.on === 'GOAL' ? state.boardroom.goals.find((g) => g.id === wait.refId) : undefined;
  const { bond, morale } = wait?.on === 'PLEDGE' && outcome && mine(state, playerId) ? PROMISE_TOLL[kept ? 'CUMPRIDA' : 'QUEBRADA'] : { bond: 0, morale: 0 };
  const list: Deed[] = [
    ...(goal ? [{ do: 'BOARD', by: kept ? goal.confidenceReward : -goal.confidencePenalty } as const, ...(kept ? [{ do: 'MONEY', k: goal.rewardK } as const] : [])] : []),
    { do: 'BOND', who: 'SELF', by: bond + self }, { do: 'MORALE', who: 'SELF', by: morale + Math.round(self * BOND_TO_MORALE) }, { do: 'BOND', who: 'OTHER', by: other },
  ];
  return list.filter((d) => !('by' in d) || d.by !== 0);
}

/** Fecha a história com a carta que conta como acabou, citando o que foi dito. */
function finish(state: FmCareerState, arc: StoryArc, ending: string, outcome?: SaidLine['outcome']): FmCareerState {
  const cast = castOf(state, arc);
  const spec = ARCS[arc.kind].endings[ending]?.(cast);
  if (!spec) return close(state, arc, ending);
  let next = applyDeeds(applyReactions(state, arc, reactionsTo(cast, { deeds: [], next: { end: ending }, ...(spec.self && { self: spec.self }), ...(spec.other && { other: spec.other }) })), arc, spec.deeds);
  const said = getDepth(next).said.find((l) => l.arcId === arc.id);
  if (said && outcome) next = withDepth(next, { said: getDepth(next).said.map((l) => (l.id === said.id ? { ...l, outcome } : l)) });
  const deeds = [...tollOf(state, arc, spec, outcome), ...(spec.deeds ?? [])];
  next = pushInbox(next, {
    ...letterFrom(next, arc), subject: ARC_NAME[arc.kind], body: '', choices: [],
    story: {
      arcId: arc.id, kind: arc.kind, scene: ending, end: spec.good ? 'BOM' : 'RUIM', params: arc.facts,
      ...(said && said.choice !== 'SILENCIO' && { recall: asRecall({ ...said, ...(outcome && { outcome }) }) }), ...(deeds.length && { deeds }),
    },
  });
  return close(tellPaper(next, arc, `fim.${ending}`), arc, ending);
}

/** O reencontro decide a provocação que estava no ar. A conta sai uma vez, com o placar de agora. */
export function settleDuels(state: FmCareerState): FmCareerState {
  const [last] = state.matchHistory;
  return activeArcs(state).filter((a) => a.duel && a.duel.clubId === last?.opponentId).reduce((s, arc) => {
    const won = last.result === 'V';
    const facts = { ...arc.facts, before: arc.facts.score, score: `${last.scoreUser}–${last.scoreOpponent}` };
    const next = arc.kind === 'PROVOCA' ? withDepth(s, { effects: getDepth(s).effects.filter((e) => e.arcId !== arc.id) }) : s;
    return finish(patchArc(next, arc.id, { facts }), { ...arc, facts }, won ? arc.duel!.won : arc.duel!.lost, won ? 'CUMPRIU' : 'QUEBROU');
  }, state);
}

/** Cobra promessas e metas que já fecharam. `facts` é o que a carta cita do que acabou de acontecer. */
export function settleStories(state: FmCareerState, facts: StoryParams = {}): FmCareerState {
  return activeArcs(state).reduce((s, seen) => {
    if (seen.playerId && !mine(s, seen.playerId)) return leave(s, seen);
    if (!seen.wait) return s;
    const { on, refId, kept, broken } = seen.wait;
    const status = on === 'PLEDGE' ? getDepth(s).promises.find((p) => p.id === refId)?.status : s.boardroom.goals.find((g) => g.id === refId)?.status;
    if (status === 'ATIVA') return s;
    if (status !== 'CUMPRIDA' && status !== 'QUEBRADA' && status !== 'FALHOU') return close(s, seen);
    const done = status === 'CUMPRIDA';
    const step = done ? kept : broken;
    const arc: StoryArc = { ...seen, facts: { ...seen.facts, ...facts } };
    if (step in ARCS[arc.kind].scenes) return land(patchArc(s, arc.id, { facts: arc.facts }), arc.id, step, 1);
    return finish(patchArc(s, arc.id, { facts: arc.facts }), arc, step, done ? 'CUMPRIU' : 'QUEBROU');
  }, state);
}

// ─── Semana ──────────────────────────────────────────────────────────────────

/** Começo da semana: o que venceu vira carta, e o que perdeu o prazo sai do save. */
export function openStoryWeek(state: FmCareerState): FmCareerState {
  const now = absWeek(state);
  const settled = settleStories(state);
  const told = activeArcs(settled).filter((a) => (a.ending || a.check) && !a.wait && a.dueAbsWeek <= now)
    .reduce((s, a) => (a.check ? weigh(s, a, a.check) : finish(s, a, a.ending!)), settled);
  const cold = activeArcs(told).filter((a) => a.duel && a.duel.until <= now).reduce((s, a) => close(s, a, 'ESFRIOU'), told);
  return pruneEffects(warn(cold));
}
/** O que ele fez no servidor desde a conversa. Sem mapa jogado, não há o que cobrar. */
function weigh(state: FmCareerState, arc: StoryArc, { rating, since, good, bad }: NonNullable<StoryArc['check']>): FmCareerState {
  const made = ratingOf(state, arc.playerId, { since });
  if (!made.maps) return close(state, arc);
  const kept = made.rating >= rating;
  const facts = { ...arc.facts, ...made, asked: rating };
  return finish(patchArc(state, arc.id, { facts }), { ...arc, facts }, kept ? good : bad, kept ? 'CUMPRIU' : 'QUEBROU');
}

/** Prazo no fim e nada feito: quem ouviu a promessa cobra antes de ela vencer, com a frase que foi dita. */
const warn = (state: FmCareerState): FmCareerState => activeArcs(state).reduce((s, arc) => {
  const promise = arc.wait?.on === 'PLEDGE' && !arc.warned && getDepth(s).promises.find((p) => p.id === arc.wait!.refId && p.status === 'ATIVA' && p.reminded);
  if (!promise) return s;
  const said = getDepth(s).said.find((l) => l.arcId === arc.id);
  const params: StoryParams = { ...arc.facts, pledge: promise.kind, weeks: Math.max(1, promise.deadlineAbsWeek - absWeek(s) + 1), done: promise.progress, target: promise.target };
  const next = pushInbox(s, {
    ...letterFrom(s, arc), subject: ARC_NAME[arc.kind], body: '', choices: [],
    story: { arcId: arc.id, kind: arc.kind, scene: WARNING, params, ...(said && { recall: asRecall(said) }) },
  });
  return patchArc(next, arc.id, { warned: true });
}, state);

/** Só se resolve com a mesa aberta: no meio de um campeonato ninguém puxa esse assunto, e a carta que já chegou espera. */
const needsDesk = ({ kind }: Pick<StoryArc, 'kind'>) => kind === 'CONTRATO';

/** Fim da semana, no calendário dela: carta sem resposta vale como resposta, e a relação esfria sem conversa. */
export function closeStoryWeek(state: FmCareerState): FmCareerState {
  const closed = !!deskLock(state, undefined, CLOSING_DAY);
  const ignored = activeArcs(state).filter((a) => a.asked && a.scene && !(closed && needsDesk(a)));
  const next = ignored.reduce((s, a) => (canPlay(castOf(s, a)) ? reply(s, a, silentChoice(s, a), true) : leave(s, a)), state);
  if (absWeek(state) % 2) return next;
  const drift = Object.fromEntries(getUserClub(next).players.map((p) => [p.id, Math.sign(50 - bondOf(next, p.id))]).filter(([id]) => (id as string) in getDepth(next).bonds));
  return shiftBonds(next, drift);
}
/** A resposta de quem não respondeu: a passiva da cena, ou a última que ela ainda aceita. */
const silentChoice = (state: FmCareerState, arc: StoryArc): string => {
  const { silence, choices } = ARCS[arc.kind].scenes[arc.scene!];
  const open = Object.keys(choices(castOf(state, arc)));
  return open.includes(silence) ? silence : open[open.length - 1];
};

// ─── Quem abre ───────────────────────────────────────────────────────────────

interface Lead { kind: ArcKind; playerId: string; otherId?: string; weight: number; facts?: StoryParams }

const starOf = (players: RealPlayer[]) => [...players].sort((a, b) => b.overall - a.overall)[0];
const rivalFor = (players: RealPlayer[], p: RealPlayer) =>
  players.filter((o) => o.id !== p.id && o.role === p.role).sort((a, b) => a.overall - b.overall)[0] ?? [...players].sort((a, b) => a.overall - b.overall)[0];

/** O que está acontecendo de verdade no clube e pode virar conversa. */
function leads(state: FmCareerState): Lead[] {
  const club = getUserClub(state);
  const starters = startersOf(club);
  const list: Lead[] = [];
  const igl = starters.find((p) => p.role === 'IGL');
  if (igl) list.push({ kind: 'CHAMADA', playerId: igl.id, otherId: starOf(starters.filter((p) => p.id !== igl.id))?.id, weight: 1 });
  const weakest = Math.min(...starters.map((p) => p.overall));
  for (const p of benchOf(club)) {
    const rival = rivalFor(starters, p);
    if (!p.loan && (p.overall >= weakest - 4 || (p.age <= 21 && p.potential >= rival.overall))) list.push({ kind: 'VAGA', playerId: p.id, otherId: rival.id, weight: personOf(p).nerve === 'BANCO' ? 3 : 2 });
  }
  if (!deskLock(state)) for (const p of club.players) if (!p.loan && p.contractMonths > 0 && p.contractMonths <= 6) list.push({ kind: 'CONTRATO', playerId: p.id, weight: p.contractMonths <= 3 ? 5 : 3 });
  return [...list, ...unrest(state, starters), ...fatigue(state, starters), ...farewell(state), ...hot(state, starters), ...everyday(state, starters)];
}

/** Um deles, o mesmo a semana inteira. */
const oneOf = <T>(state: FmCareerState, topic: string, list: readonly T[]): T | undefined => list[Math.floor(hash01(`${topic}~${drawKey(state)}~${absWeek(state)}`) * list.length) % Math.max(1, list.length)];
const LIVELY: readonly Trait[] = ['GOZADOR', 'ESQUENTADO', 'ESTRELA', 'PRODIGIO'];
const STREAK = 3;
const EVERYDAY: ReadonlySet<ArcKind> = new Set(['TRETA', 'VAZOU', 'POST', 'TORCIDA', 'MANIA', 'MADRUGADA', 'MESTRE', 'CONVITE']);
/** O que acontece com qualquer time que passa o dia junto. Nada disto espera fase boa ou ruim. */
function everyday(state: FmCareerState, starters: RealPlayer[]): Lead[] {
  if (absWeek(state) < 3) return [];
  const list: Lead[] = [];
  const add = (kind: ArcKind, self: RealPlayer | undefined, versions: readonly string[], weight = 1, other?: RealPlayer) => {
    if (self && (other || !ARCS[kind].scenes.ABRE.pair)) list.push({ kind, playerId: self.id, ...(other && { otherId: other.id }), weight, facts: { v: oneOf(state, kind, versions)! } });
  };
  const pairs = starters.flatMap((a, i) => starters.slice(i + 1).map((b) => ({ a, b, heat: frictionOf(a, b) }))).sort((x, y) => y.heat - x.heat).slice(0, 4);
  const duo = oneOf(state, 'dupla', pairs);
  add('TRETA', duo?.a, ['ROUND', 'MICROFONE', 'PLACAR', 'UTILITARIA'], 2, duo?.b);
  add('VAZOU', starters.find((p) => p.role === 'IGL'), ['VIDEO', 'TREINO']);
  add('POST', oneOf(state, 'post', starters.filter((p) => LIVELY.includes(personOf(p).temper))), ['INDIRETA', 'RECLAMA', 'MEME']);
  add('TORCIDA', [...starters].sort((a, b) => getInfluence(state, b) - getInfluence(state, a))[0], [state.hltv.fanSupport >= 50 ? 'FESTA' : 'COBRANCA']);
  if (state.matchHistory.length >= STREAK && state.matchHistory.slice(0, STREAK).every((m) => m.result === 'V')) add('MANIA', oneOf(state, 'mania', starters), ['CADEIRA', 'MUSICA', 'LANCHE'], 2);
  add('MADRUGADA', oneOf(state, 'madrugada', starters.filter((p) => p.age <= 26)), ['LIVE', 'FACEIT']);
  const { players } = getUserClub(state);
  add('MESTRE', oneOf(state, 'mestre', starters.filter((p) => p.age >= 27)), ['PEDIU', 'VIU'], 1, [...players].filter((p) => p.age <= 22).sort((a, b) => b.potential - a.potential)[0]);
  add('CONVITE', starOf(starters), ['SHOW', 'CRIADORES']);
  return list;
}

/** Quem está jogando mais que o próprio normal, ou muito acima de todo mundo. */
const hot = (state: FmCareerState, starters: RealPlayer[]): Lead[] => starters.filter((p) => {
  const now = ratingOf(state, p.id, { last: HOT_MAPS });
  const usual = ratingOf(state, p.id);
  return now.maps === HOT_MAPS && usual.maps >= HOT_MAPS * 2 && (now.rating >= 1.28 || (now.rating >= 1.08 && now.rating - usual.rating >= 0.05));
}).map((p) => ({ kind: 'MOMENTO', playerId: p.id, weight: 3 }));

const lossesIn = (state: FmCareerState, of: number) => state.matchHistory.slice(0, of).filter((m) => m.result === 'D').length;
/** Semanas sem taça que um jogador que só pensa em título aguenta. */
const TROPHY_PATIENCE = 14;

/** O que a fase ruim abre: a estrela pensando em sair, o time travado e a dupla que não se aguenta. */
function unrest(state: FmCareerState, starters: RealPlayer[]): Lead[] {
  const now = absWeek(state);
  const list: Lead[] = [];
  for (const p of [...starters].sort((a, b) => b.overall - a.overall).slice(0, 2)) {
    if (p.loan || now < 5) continue;
    const dry = !state.matchHistory.some((m) => m.place?.[1] === 1 && now - absWeek(m) < TROPHY_PATIENCE);
    const v = bondOf(state, p.id) <= 36 ? 'RELACAO' : rungOf(getUserClub(state).vrsRank) - rungOf(expectedRankNow(state)) >= 5 || lossesIn(state, 6) >= 5 ? 'FASE'
      : personOf(p).ambition === 'TITULO' && dry && now > TROPHY_PATIENCE ? 'TITULO' : null;
    if (v) list.push({ kind: 'SAIDA', playerId: p.id, weight: v === 'RELACAO' ? 5 : 3, facts: { v } });
  }
  if (state.matchHistory.length >= 5 && lossesIn(state, 5) >= 4) {
    const [leader] = [...starters].sort((a, b) => getInfluence(state, b) - getInfluence(state, a));
    const worst = [...starters].filter((p) => p.id !== leader.id).sort((a, b) => a.stats.rating - b.stats.rating)[0];
    list.push({ kind: 'CRISE', playerId: leader.id, otherId: worst.id, weight: 8 });
  }
  const pairs = starters.flatMap((a, i) => starters.slice(i + 1).map((b) => ({ a, b, heat: frictionOf(a, b) - getPairChemistry(state, a, b).affinity / 200 })));
  if (lossesIn(state, 4) >= 2 && now > 3) {
    for (const { a, b } of pairs.filter((x) => x.heat >= HEAT).sort((x, y) => y.heat - x.heat).slice(0, 3)) {
      const [self, other] = getInfluence(state, a) >= getInfluence(state, b) ? [a, b] : [b, a];
      list.push({ kind: 'BRIGA', playerId: self.id, otherId: other.id, weight: 1, facts: { v: (['CALL', 'ATRASO', 'RECURSO'] as const)[Math.floor(hash01(`${self.id}~${other.id}~${now}`) * 3) % 3] } });
    }
  }
  return list;
}
/** Faísca que o entrosamento já não segura. */
const HEAT = 0.25;

const TIRED = 58;
const BURNING = 42;
const fatigue = (state: FmCareerState, starters: RealPlayer[]): Lead[] => starters
  .filter((p) => p.fatigue >= TIRED || (getDepth(state).condition[p.id]?.burnoutRisk ?? 0) >= BURNING).map((p) => ({ kind: 'CORPO', playerId: p.id, weight: 4 }));

const LAST_DANCE_AGE = 33;
/** No começo do ano, quem já passou dos 33 pensa em parar. Uma vez por temporada. */
function farewell(state: FmCareerState): Lead[] {
  if (state.week < 2 || state.week > 9) return [];
  const club = getUserClub(state);
  const [kid] = club.players.filter((p) => p.age <= 21).sort((a, b) => b.potential - a.potential);
  return club.players.filter((p) => p.age >= LAST_DANCE_AGE && !p.loan && !getDepth(state).arcs.some((a) => a.kind === 'DESPEDIDA' && a.playerId === p.id && absWeek(state) - a.openedAbsWeek < 24))
    .map((p) => ({ kind: 'DESPEDIDA', playerId: p.id, ...(kid && { otherId: kid.id }), weight: 4 }));
}

/** Sem repetir o assunto em seguida, sem duas histórias com a mesma pessoa e com espaço entre uma e outra. */
function freeLeads(state: FmCareerState): Lead[] {
  const now = absWeek(state);
  const { arcs } = getDepth(state);
  const squad = arcs.filter((a) => a.playerId);
  // Quem só espera uma conta fechar libera o outro lado da história para outra conversa.
  const busy = new Set(activeArcs(state).flatMap((a) => [a.playerId, a.scene ? a.otherId ?? '' : '']));
  return leads(state).filter((l) => !busy.has(l.playerId) && !(l.otherId && busy.has(l.otherId)) && squad[0]?.kind !== l.kind
    && !squad.some((a) => a.kind === l.kind && now - a.openedAbsWeek < (a.playerId === l.playerId || a.otherId === l.playerId ? ARCS[l.kind].again : ARCS[l.kind].gap))
    && !squad.some((a) => a.playerId === l.playerId && a.status === 'FIM' && now - (a.endedAbsWeek ?? 0) < PERSON_GAP));
}

function openArc(state: FmCareerState, { kind, playerId, otherId, facts }: Omit<Lead, 'weight'>, scene = ARCS[kind].first): FmCareerState {
  const now = absWeek(state);
  const arc: StoryArc = {
    id: `historia-${state.nextSerial}`, kind, playerId, ...(otherId && { otherId }), openedAbsWeek: now, scene, dueAbsWeek: now, path: [], status: 'ATIVA',
    facts: { ...facts, ...(playerId && { nick: mine(state, playerId)!.nick }), ...(otherId && { other: mine(state, otherId)!.nick }) },
  };
  const next = withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { arcs: [arc, ...getDepth(state).arcs].slice(0, ARC_LIMIT) });
  return askScene(next, arc);
}

/** Dá para ele vir perguntar da vaga hoje? Quem já está numa história, ou perguntou há pouco, não abre outra. */
export function mayAskOfNews(state: FmCareerState, playerId: string): boolean {
  const player = mine(state, playerId);
  const open = activeArcs(state).filter((a) => a.playerId);
  return !!player && !player.loan && open.length < MAX_OPEN && !open.some((a) => a.playerId === playerId || (a.scene && a.otherId === playerId))
    && !getDepth(state).arcs.some((a) => a.kind === 'SAIDA' && a.playerId === playerId && absWeek(state) - a.openedAbsWeek < PERSON_GAP);
}
/** Ele leu que o clube negocia com alguém que ficaria com a vaga dele. target é o apelido de quem viria. */
export const askOfNews = (state: FmCareerState, playerId: string, target: string): FmCareerState => openArc(state, { kind: 'SAIDA', playerId, facts: { v: 'NOTICIA', target } });

/** A primeira semana: o conselho quer saber o que esperar, e o capitão, quem chama o round. */
export function openFirstStories(state: FmCareerState): FmCareerState {
  const captain = leads(state).find((l) => l.kind === 'CHAMADA');
  return openArc(captain ? openArc(state, captain) : state, { kind: 'META', playerId: '' });
}

/** Quem não quer mudar de país pede para conversar: o primeiro hoje, o outro na semana que vem. */
export const openMoveStories = (state: FmCareerState, ids: string[], facts: StoryParams): FmCareerState => ids.reduce((s, playerId, i) => {
  if (!i) return openArc(s, { kind: 'MUDANCA', playerId, facts });
  const now = absWeek(s);
  const arc: StoryArc = {
    id: `historia-${s.nextSerial}`, kind: 'MUDANCA', playerId, openedAbsWeek: now, scene: ARCS.MUDANCA.first, dueAbsWeek: now + i, path: [], status: 'ATIVA',
    facts: { ...facts, nick: mine(s, playerId)!.nick },
  };
  return withDepth({ ...s, nextSerial: s.nextSerial + 1 }, { arcs: [arc, ...getDepth(s).arcs].slice(0, ARC_LIMIT) });
}, state);

const openMoment = (state: FmCareerState, { kind, facts }: Moment): FmCareerState => openArc(state, { kind, playerId: '', facts });
/** A sala de imprensa depois da taça ou da queda, e o recado do outro lado. Para o dia na hora. */
export function openAftermath(state: FmCareerState): FmCareerState {
  const moment = momentOf(state);
  const held = getDepth(state).press.some((p) => absWeek(p) === absWeek(state) && !p.answeredTone);
  if (!moment || (held && !takesTheRoom(moment)) || getDepth(state).arcs.some((a) => fromOutside(a.kind) && a.openedAbsWeek === absWeek(state))) return state;
  const next = openMoment(state, moment);
  return openDecision(next, { kind: 'MAIL', sourceId: next.inbox[0].id });
}

const FIRST_TALK_DAY = 1;
const LAST_TALK_DAY = 3;
const nextWeekGap = (state: FmCareerState) => firstDayOf(absWeek(state) + 1) - absDay(state);
/** A carta para o dia: dá para seguir sem responder, mas até domingo ela vale como resposta. */
const stopFor = (state: FmCareerState, mailId: string): FmCareerState => setCooldown(openDecision(state, { kind: 'MAIL', sourceId: mailId }), 'story', nextWeekGap(state));

/** A conversa da semana: primeiro a que ficou marcada, depois um assunto novo. */
export function tellStory(state: FmCareerState): FmCareerState {
  const { day } = getDiary(state);
  if (day < FIRST_TALK_DAY || day > LAST_TALK_DAY || state.liveMatch) return state;
  // Carta que chegou sem parar o dia ganha a parada dela.
  const waiting = activeArcs(state).find((a) => a.asked && !wasShown(state, { kind: 'MAIL', sourceId: a.asked }));
  if (waiting) return stopFor(state, waiting.asked!);
  const now = absWeek(state);
  // Semana que já teve conversa nova não ganha outra, mesmo a primeira, em que o diário nasce depois das cartas.
  if (onCooldown(state, 'story') || getDepth(state).arcs.some((a) => a.openedAbsWeek === now)) return state;
  let next = state;
  const closed = !!deskLock(state);
  for (const arc of activeArcs(state).filter((a) => a.scene && !a.asked && a.dueAbsWeek <= now && !(closed && needsDesk(a))).sort((a, b) => a.dueAbsWeek - b.dueAbsWeek)) {
    next = askScene(next, arc);
    const asked = getDepth(next).arcs.find((a) => a.id === arc.id)?.asked;
    if (asked) return stopFor(next, asked);
  }
  const fresh = newStory(next, day);
  return fresh === next ? next : stopFor(fresh, fresh.inbox[0].id);
}

/** Semanas em que a conversa do conselho ainda cabe, quando outra carta tomou a primeira. */
const BOARD_WAIT = 3;
/** O conselho ainda não falou nesta parte do ano. */
function boardWaits(state: FmCareerState): boolean {
  const since = Array.from({ length: BOARD_WAIT }, (_, i) => state.week - i).find((w) => w > 0 && isSplitStart(w));
  const from = since === undefined ? null : absWeek(state) - (state.week - since);
  return from !== null && !getDepth(state).arcs.some((a) => a.kind === 'META' && (a.status === 'ATIVA' || a.openedAbsWeek >= from));
}

/** Chance, por dia de conversa, de quem vem no sábado falar antes. */
const TAUNT_CHANCE = 0.25;
function newStory(state: FmCareerState, day: number): FmCareerState {
  const open = activeArcs(state);
  if (boardWaits(state)) return openArc(state, { kind: 'META', playerId: '' }, 'SPLIT');
  const taunt = tauntBefore(state);
  if (taunt && rngFor(state, `provoca-${day}`)() < TAUNT_CHANCE) return openMoment(state, taunt);
  if (open.filter((a) => a.playerId).length >= MAX_OPEN) return state;
  const free = freeLeads(state);
  if (rngFor(state, `historia-dia-${day}`)() >= (free.some((l) => !EVERYDAY.has(l.kind)) ? OPEN_CHANCE : EVERYDAY_CHANCE)) return state;
  const total = free.reduce((s, l) => s + l.weight, 0);
  let at = rngFor(state, `historia-quem-${day}`)() * total;
  const lead = free.find((l) => (at -= l.weight) < 0);
  return lead ? openArc(state, lead) : state;
}

/** Fala de abertura desta pessoa: a mesma carta sempre começa igual. */
export const voiceOf = (letterId: string, size: number): number => Math.floor(hash01(letterId) * size) % size;
