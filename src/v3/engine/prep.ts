// O que a semana e o banco deixaram valendo na partida, em fichas: quanto cada uma vale, em que momento, e em quantos
// rounds ela apareceu. A mesma conta serve para o duelo, para a tela e para o jogo que o assistente toca sozinho.
import { playById } from '../data/plays.ts';
import type { Play } from '../data/plays.ts';
import type { CoachChoice, CoachTimeoutSpeech, LiveMatchState, LiveUnit, MatchTopic, PrepCard, PrepWhen, Side, TeamStyle } from '../types.ts';
import { openCall } from './calls.ts';
import { coachPp, matchupPp, rivalRead } from './coach.ts';
import { cheapSide } from './matchCauses.ts';
import { nervesPp, rivalMood } from './nerves.ts';
import type { Mood } from './nerves.ts';
import { HALFTIME_AFTER_ROUND, isMapPoint, opensHalf } from './overtime.ts';
import { addressOf, AWAITED_PP, awaitedAt, playedPp, seenLately } from './playMemory.ts';

/** A soma do banco num round não passa disto: nenhuma semana joga a partida sozinha. */
export const MAX_BENCH_PP = 15;
/** Um ponto percentual por round em logit de duelo, para o que vale o round inteiro. Medido em simulação. */
const PP_LOGIT = 0.016;
/** Parte dos rounds em que o time joga o que o plano combinou. No resto ele joga como sempre, para o rival não decorar. */
export const MOVE_ROUNDS = 0.75;

/**
 * Por momento: em que parte dos rounds ele aparece, e quantas vezes mais forte por duelo ele precisa ser para um ponto
 * percentual valer um ponto percentual naqueles rounds. O que dura só um pedaço do round pega menos duelos.
 * Medido em ENGINE/tools/moments.ts.
 */
const MOMENT: Record<PrepWhen, { share: number; force: number }> = {
  ALWAYS: { share: 1, force: 1 }, PLAY: { share: 0.12, force: 1 }, TR: { share: 0.5, force: 1 }, CT: { share: 0.5, force: 1 },
  PISTOL: { share: 0.09, force: 0.9 }, FORCE: { share: 0.1, force: 1.3 }, AWP: { share: 0.45, force: 3 }, PAUSE: { share: 0.12, force: 1 },
  FAKE: { share: 0.12, force: 1.1 }, SPLIT: { share: 0.2, force: 1.6 }, DEFEND: { share: 0.4, force: 2 }, HIT_A: { share: 0.22, force: 2 }, HIT_B: { share: 0.18, force: 2.2 },
  RETAKE: { share: 0.2, force: 1.9 }, POSTPLANT: { share: 0.28, force: 3 }, EXECUTE: { share: 0.4, force: 2 },
  SITE_A: { share: 0.2, force: 2.4 }, SITE_B: { share: 0.2, force: 2.4 }, OPENING: { share: 1, force: 4 }, TRADES: { share: 0.9, force: 3 }, TRADED: { share: 0.9, force: 3 },
  // Eco e compra forçada juntas: o que se mediu no force, com a eco, em que já sobra pouco round para ganhar.
  ANTI_ECO: { share: 0.25, force: 2.4 }, STAR: { share: 1, force: 4 }, LAST: { share: 0.05, force: 1 }, POINT: { share: 0.08, force: 1 },
  MOVE: { share: MOVE_ROUNDS, force: 1 },
};

/** Pontos percentuais por round na média da partida inteira: é o que conta para quem não assiste. */
export const averagePp = ({ pp, when, side, share }: Pick<PrepCard, 'pp' | 'when' | 'side' | 'share'>): number => pp * (share ?? MOMENT[when].share * (side ? 0.5 : 1));

/** O mesmo valor em logit de duelo, para o treino, que a partida soma fora do teto do banco. */
export const cardLogit = ({ pp, when }: Pick<PrepCard, 'pp' | 'when'>): number => pp * MOMENT[when].force * PP_LOGIT;

/** Segundos em que uma morte ainda pode ser vingada. */
const AVENGE_SECONDS = 5;

/** Alguém deste lado acabou de cair, e ainda dá tempo de vingar. */
function justLost(m: LiveMatchState, side: Side): boolean {
  const last = m.roundKills[m.roundKills.length - 1];
  return !!last && m.roundElapsedSec - last.t <= AVENGE_SECONDS && m.units.some((u) => u.id === last.victimId && u.side === side);
}

/** A situação está acontecendo agora, do ponto de vista do usuário. */
export function topicNow(m: LiveMatchState, topic: MatchTopic): boolean {
  const planted = m.c4State === 'planted';
  const attack = m.userSide === 'TR';
  const pushing = !planted && m.roundPhase === 'execute';
  switch (topic) {
    case 'RETAKE': return !attack && planted;
    case 'POSTPLANT': return attack && planted;
    case 'EXECUTE': return attack && m.roundPhase === 'execute';
    case 'SITE_A': return !attack && pushing && m.targetSite === 'A';
    case 'SITE_B': return !attack && pushing && m.targetSite === 'B';
    case 'OPENING': return !m.roundKills.length;
    case 'TRADES': return justLost(m, m.userSide);
    case 'ANTI_ECO': return cheapSide(m) === (attack ? 'CT' : 'TR');
  }
}

const isAwper = (u: LiveUnit | null | undefined): boolean => u?.alive === true && u.weapon === 'AWP';
/** O jogador deles que o plano marca. */
const isMarked = (m: LiveMatchState, u: LiveUnit | null | undefined): boolean => u?.alive === true && u.id === m.plan?.starId;
/** A ficha que só vale contra um dos cinco: a AWP ou o craque marcado. */
const against = (m: LiveMatchState, when: PrepWhen, foe: LiveUnit | null): boolean => (when === 'AWP' ? isAwper(foe) : when !== 'STAR' || isMarked(m, foe));
/** O técnico largou o plano no meio do jogo, e este round já é sem ele. */
const isDropped = ({ plan, round }: LiveMatchState): boolean => plan?.dropped !== undefined && round >= plan.dropped;
const inForce = (m: LiveMatchState, { source }: Pick<PrepCard, 'source'>): boolean => source !== 'PLAN' || !isDropped(m);
/** O plano que ia mal ainda custa metade depois de largado: ninguém ensaiou outra coisa na semana. O que ia bem acaba ali. */
export const STALE = 0.5;
const stalePp = (m: LiveMatchState): number => {
  const plan = isDropped(m) ? m.prep?.find((c) => c.source === 'PLAN') : undefined;
  return plan && plan.pp < 0 ? averagePp(plan) * STALE : 0;
};

/** O valor da ficha agora. A aposta que só pegou na insistência passa a valer o que valeria se tivesse pegado de cara. */
export const ppNow = ({ plan }: Pick<LiveMatchState, 'plan'>, { source, pp }: Pick<PrepCard, 'source' | 'pp'>): number =>
  (source === 'PLAN' && pp < 0 && plan?.hit ? plan.gain ?? 0 : pp);

/** O momento desta ficha é agora? */
export function isLive(m: LiveMatchState, { when, side, play }: Pick<PrepCard, 'when' | 'side' | 'play'>): boolean {
  const { userSide } = m;
  if (m.roundPhase === 'ended' || (side && side !== userSide)) return false;
  const pushing = m.roundPhase === 'execute' && m.c4State === 'carried';
  switch (when) {
    case 'ALWAYS': return true;
    case 'PLAY': return !!m.play && m.play.id === play && !m.play.dropped;
    case 'TR': case 'CT': return when === userSide;
    case 'PISTOL': return m.round === 1 || m.round === HALFTIME_AFTER_ROUND + 1;
    case 'FORCE': return m.roundBuy?.[userSide === 'TR' ? 'CT' : 'TR'] === 'force';
    case 'AWP': return m.units.some((u) => u.side !== userSide && isAwper(u));
    case 'PAUSE': return m.pauseRound === m.round;
    case 'FAKE': return userSide === 'TR' && openCall(m, 'TR')?.call === 'FAKE';
    case 'SPLIT': return userSide === 'TR' && m.roundPhase === 'execute' && m.trShape === 'split';
    case 'DEFEND': return userSide === 'CT' && pushing;
    case 'HIT_A': case 'HIT_B': return userSide === 'TR' && pushing && m.targetSite === when[4];
    case 'TRADED': return justLost(m, userSide === 'TR' ? 'CT' : 'TR');
    case 'STAR': return m.units.some((u) => isMarked(m, u));
    case 'LAST': return opensHalf(m.round + 1);
    case 'POINT': return isMapPoint(m.scoreTR, m.scoreCT);
    case 'MOVE': return !!m.plan?.move;
    default: return topicNow(m, when);
  }
}

/** Pontos percentuais do livro de táticas neste round: lado, pistol e eco do adversário. Modos sem fichas. */
function playbookPp(m: LiveMatchState): number {
  if (!m.playbook) return 0;
  const { ct, tr, pistol, antiEco } = m.playbook;
  return (m.userSide === 'CT' ? ct : tr) + (isLive(m, { when: 'PISTOL' }) ? pistol : 0) + (topicNow(m, 'ANTI_ECO') ? antiEco : 0);
}

/** O valor da ficha neste round. O da jogada muda com o que eles já viram dela e do bomb em que ela entra. */
const cardPp = (m: LiveMatchState, card: PrepCard): number =>
  (card.repeat !== undefined && m.play && m.play.id === card.play ? playedPp(card.pp - card.repeat, m.play.times, m.play.awaited === true) : ppNow(m, card));

/** A ficha que só vale se o time entrar naquele bomb, ou daquele jeito: chamar a jogada é acender esta também. */
const lights = ({ side, kind, site }: Play, when: PrepWhen): boolean =>
  side === 'TR' && kind !== 'DEFAULT' && (when === `HIT_${site}` || (when === 'FAKE' && kind === 'FAKE') || (when === 'SPLIT' && kind === 'SPLIT'));
/** Quanto a jogada vale se sair agora: a ficha dela, as que ela acende e o que eles tiram dela em campo onde já esperam. A que ninguém estudou só conta depois de aparecer. */
export function playPp(m: LiveMatchState, id: string): number {
  const play = playById(id)!, address = addressOf(play), awaited = !!address && awaitedAt(m, play.side) === address;
  const cards = (m.prep ?? []).filter((c) => (c.play === id || lights(play, c.when)) && inForce(m, c) && (!c.secret || !!c.rounds?.length));
  const worth = (c: PrepCard) => (c.play === id && c.repeat !== undefined ? playedPp(c.pp - c.repeat, seenLately(m, id), awaited) : ppNow(m, c));
  return Math.round((cards.reduce((n, c) => n + worth(c), 0) - (awaited ? AWAITED_PP[play.side] : 0)) * 10) / 10;
}

/** O que o plano da pausa vale agora. De TR ele sai de cena no round em que o banco escolheu uma jogada do livro no lugar dele. */
const boardPp = (m: LiveMatchState): number =>
  (m.userSide === 'TR' && m.roundPhase !== 'ended' && m.play?.picked && m.lastTimeoutRound !== m.round ? 0 : m.tacticalBonus);

/**
 * Vantagem do usuário em logit, por duelo: fichas, técnico, plano, fala e livro, com o teto do round. `foe` é o outro do
 * duelo: a resposta à AWP só pesa contra ela. Sem ele a conta é a da média do round.
 * A tela estima a chance direto do save, que pode ser anterior a estes campos.
 */
export function benchLogit(m: LiveMatchState, foe?: LiveUnit | null): number {
  const flat = boardPp(m) + (m.antiStratBonus ?? 0) + (m.coachSpeechBonus ?? 0) + (m.roundBonus ?? 0) + coachPp(m) + playbookPp(m);
  // O estado deles e o ensaio perdido não vêm do nosso banco: ficam fora do teto.
  let [pp, logit, trained] = [flat, flat, (nervesPp(m) + stalePp(m)) * PP_LOGIT];
  for (const card of m.prep ?? []) {
    if (!isLive(m, card) || !inForce(m, card)) continue;
    const single = card.when === 'AWP' || card.when === 'STAR';
    const counts = foe === undefined || against(m, card.when, foe);
    if (card.logit !== undefined) {
      const pp = ppNow(m, card);
      if (counts) trained += single && foe === undefined ? pp * PP_LOGIT : pp === card.pp ? card.logit : cardLogit({ pp, when: card.when });
      continue;
    }
    const now = cardPp(m, card);
    pp += now;
    if (counts) logit += now * (single && foe === undefined ? 1 : MOMENT[card.when].force);
  }
  const room = Math.min(1, MAX_BENCH_PP / Math.max(1, Math.abs(pp)));
  return logit * room * PP_LOGIT + trained;
}

/** Marca as fichas que acabaram de valer neste round. */
export function notePrep(m: LiveMatchState): void {
  if (!m.prep) return;
  const seen = m.prepSeen ?? [];
  const fresh = m.prep.filter((c) => !seen.includes(c.id) && isLive(m, c) && inForce(m, c)).map((c) => c.id);
  if (fresh.length) m.prepSeen = [...seen, ...fresh];
}

/** Fecha o round na conta das fichas que apareceram nele. */
export function closePrep(m: LiveMatchState, won: boolean): void {
  const seen = m.prepSeen;
  if (m.prep && seen?.length) m.prep = m.prep.map((c) => (seen.includes(c.id) ? { ...c, rounds: [...(c.rounds ?? []), m.round], won: (c.won ?? 0) + Number(won) } : c));
}

/** O nome de uma ficha na tela: o da semana já vem pronto; o do banco a tela monta. */
export type PrepName =
  | { label: string } | { mine: TeamStyle; rival: TeamStyle } | { choice: CoachChoice } | { speech: CoachTimeoutSpeech } | { mood: Mood };
export interface PrepView extends Pick<PrepCard, 'id' | 'source' | 'when' | 'side' | 'pp' | 'play'> {
  name: PrepName;
  live: boolean;
  /** Já valeu neste round. */
  counted: boolean;
  /** Rounds em que valeu e quantos foram ganhos. */
  total: number;
  won: number;
  /** Último round em que vale, para o que o banco deu por alguns rounds. */
  left?: number;
  /** O plano é uma aposta, e o time ainda não sabe se ela pegou: a tela não mostra o valor. */
  open?: true;
}

/** Momentos que só existem de um lado do mapa. */
const SIDE_OF: Partial<Record<PrepWhen, Side>> = {
  TR: 'TR', FAKE: 'TR', SPLIT: 'TR', HIT_A: 'TR', HIT_B: 'TR', POSTPLANT: 'TR', EXECUTE: 'TR', CT: 'CT', DEFEND: 'CT', RETAKE: 'CT', SITE_A: 'CT', SITE_B: 'CT',
};

/** Ainda pode valer neste round: o lado bate, e o que depende da jogada, da compra ou da pausa já se sabe na largada. */
export function canHappen(m: LiveMatchState, { when, side, play }: Pick<PrepCard, 'when' | 'side' | 'play'>): boolean {
  if ((SIDE_OF[when] ?? m.userSide) !== m.userSide || (side && side !== m.userSide)) return false;
  return !(['PISTOL', 'FORCE', 'PAUSE', 'ANTI_ECO', 'PLAY', 'LAST', 'POINT'] as PrepWhen[]).includes(when) || m.roundPhase === 'ended' || isLive(m, { when, side, play });
}

/**
 * Tudo o que pesa na partida: o plano contra o favorito na frente e, do maior para o menor, as fichas da semana, o
 * estilo, a cabeça deles e o que o banco deixou valendo. O que ninguém estudou entra quando acontece pela primeira vez.
 */
export function prepViews(m: LiveMatchState): PrepView[] {
  const views = (m.prep ?? []).flatMap((c): PrepView[] => {
    const { id, source, when, side, play, label, rounds, won } = c;
    const off = !inForce(m, c);
    const [live, counted, total] = [off ? m.roundPhase !== 'ended' : isLive(m, c), off || m.prepSeen?.includes(id) === true, rounds?.length ?? 0];
    const open = source === 'PLAN' && m.plan?.hit !== undefined && m.plan.told === undefined && !off;
    const pp = off ? Math.round(stalePp(m) * 10) / 10 : cardPp(m, c);
    return c.secret && !live && !counted && !total ? [] : [{ id, source, when, side, pp, ...(play && { play }), name: { label }, live, counted, total, won: won ?? 0, ...(open && { open }) }];
  });
  const add = (id: string, pp: number, name: PrepName, more: Partial<PrepView> = {}) => {
    if (pp) views.push({ id, source: 'BENCH', when: 'ALWAYS', pp, name, live: m.roundPhase !== 'ended', counted: true, total: 0, won: 0, ...more });
  };
  const { coach } = m;
  const rival = rivalRead(m);
  if (coach && rival) {
    const mine = coach.plans[m.userSide].style;
    const [won, lost] = coach.record[mine] ?? [0, 0];
    add('style', matchupPp(mine, rival), { mine, rival }, { source: 'STYLE', total: won + lost, won });
  }
  for (const b of coach?.boosts ?? []) if (b.choice && b.until >= m.round) add(`boost-${b.choice}-${b.from}`, b.pp, { choice: b.choice }, { left: b.until, live: m.round >= b.from && m.roundPhase !== 'ended', counted: m.round >= b.from });
  if (m.lastSpeech && m.coachSpeechRounds > 0) add('speech', Math.round(m.coachSpeechBonus * 10) / 10, { speech: m.lastSpeech }, { left: m.round + m.coachSpeechRounds - 1 });
  if (m.activeCalloutLabel) add('board', boardPp(m), { label: m.activeCalloutLabel });
  const mood = rivalMood(m);
  if (mood) add('mood', nervesPp(m), { mood }, { source: 'RIVAL' });
  return views.sort((a, b) => Number(b.source === 'PLAN') - Number(a.source === 'PLAN') || Math.abs(b.pp) - Math.abs(a.pp));
}
