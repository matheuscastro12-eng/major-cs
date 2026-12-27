// O round em uma frase: o que está acontecendo agora, o que se passou no trecho pulado e por que acabou assim. Só lê.
import type { HighlightKind, LiveMatchState, LiveUnit, PlanMove, Side, TeamBuy } from '../types.ts';
import type { TranslationKey, TranslationParams } from '../i18n/types';
import { callInForce } from './calls.ts';
import type { CallText } from './callStory.ts';
import { DEFUSE_SECONDS, getOpponentScore, getUserScore, isPistolRound, metresTo, siteLandmark, zoneOf } from './liveMatch.ts';
import { isMapPoint, opensHalf } from './overtime.ts';
import { MASTERY_MEANS, runLines } from './playRead.ts';
import { playLabel, playRun } from './plays.ts';

export type ReadTone = 'flat' | 'good' | 'bad' | 'edge';
export interface RoundRead {
  /** Vivos, os nossos e os deles. */
  alive: readonly [ours: number, theirs: number];
  tone: ReadTone;
  head: CallText;
  sub: CallText | null;
  /** O bomb que está em jogo. De CT, só depois que eles aparecem perto de um. */
  site: 'A' | 'B' | null;
}

/** Dentro disto do bomb ele já está nele; dentro do outro, a caminho. */
const ON_SITE_M = 12;
const NEAR_M = 30;
/** Um só passando por perto é informação; dois ou mais já é intenção. */
const CROWD = 2;

const text = (key: TranslationKey, params?: TranslationParams): CallText => ({ key, ...(params && { params }) });
/** O nome da jogada, da casa ou do técnico. */
const ownText = (m: LiveMatchState, id: string): CallText => { const { key, params } = playLabel(m, id); return text(key, params); };
/** Rival que ninguém do time vê, contra gente, não entra em conta nenhuma: a tela não pode contar o que a pessoa não sabe. */
const known = (u: LiveUnit) => u.alive && !u.unseen;
const within = (m: LiveMatchState, side: Side, site: 'A' | 'B', metres: number) => {
  const spot = siteLandmark(m.mapId, site);
  return m.units.filter((u) => u.side === side && known(u) && metresTo(m, u, spot) <= metres).length;
};

/** Onde este lado se pôs, contando quem ainda está a caminho do lugar dele. */
export function posted(m: LiveMatchState, side: Side): Record<'A' | 'M' | 'B', number> {
  const count = { A: 0, M: 0, B: 0 };
  for (const u of m.units) if (u.alive && u.side === side) count[zoneOf(m.mapId, u.targetLandmark)]++;
  return count;
}

/** Onde o nosso time está: A, meio e B. */
function spread(m: LiveMatchState): CallText {
  const { A, M, B } = posted(m, m.userSide);
  return text('read.spread', { a: A, mid: M, b: B });
}

/** Quantos vivos deste lado estão no bomb ou a caminho dele, dos que a pessoa pode ver. */
export const near = (m: LiveMatchState, side: Side, site: 'A' | 'B'): number => within(m, side, site, NEAR_M);

const onSite = (m: LiveMatchState, site: 'A' | 'B', foe: Side) =>
  text('read.onSite', { ours: within(m, m.userSide, site, ON_SITE_M), theirs: within(m, foe, site, ON_SITE_M) });

/** A bomba dá tempo? Quem desarma e quanto sobra no relógio quando ele terminar. */
function defuseRace(m: LiveMatchState, unit: LiveUnit): number {
  return m.c4TimerSec - Math.max(0, (unit.hasKit ? DEFUSE_SECONDS.kit : DEFUSE_SECONDS.bare) - m.defuseProgressSec);
}

/** Quanto a tela espera uma granada da jogada antes de contar que ela faltou, e por quanto tempo conta. */
const NADES_SEC = 5;
const TOLD_SEC = 5;
/** Como a jogada acabou de sair. Com tudo no lugar conta na hora; com granada faltando, quando já não dá mais tempo dela. */
function readRun(m: LiveMatchState): CallText | null {
  const run = playRun(m), seen = m.play?.seen;
  if (!run?.asked || run.dropped || !seen) return null;
  const since = m.roundElapsedSec - seen.at - (run.out < run.asked ? NADES_SEC : 0);
  const [line] = runLines(run);
  return line && since >= 0 && since < TOLD_SEC ? line : null;
}

/** A situação do round agora, do ponto de vista de quem joga. */
export function readRound(m: LiveMatchState): RoundRead {
  const side = m.userSide, foe: Side = side === 'TR' ? 'CT' : 'TR', attack = side === 'TR';
  const ours = m.units.filter((u) => u.alive && u.side === side), theirs = m.units.filter((u) => u.alive && u.side === foe);
  const planted = m.c4State === 'planted', site = planted ? m.c4Site ?? m.targetSite : m.targetSite;
  // De CT, o bomb que eles querem só é notícia quando eles chegam perto: antes disso a tela contaria um segredo.
  const crowd = (['A', 'B'] as const).map((s) => ({ s, count: within(m, foe, s, NEAR_M) })).sort((a, b) => b.count - a.count)[0];
  const entering = m.roundPhase === 'execute' && crowd.count >= 1, saving = attack ? callInForce(m, side) === 'SAVE' || (m.trSaving && !m.tape) : false;
  const stake = planted ? site : attack ? (saving ? null : site) : entering || crowd.count >= CROWD ? crowd.s : null;
  const read = (tone: ReadTone, head: CallText, sub: CallText | null = null): RoundRead => ({ alive: [ours.length, theirs.length], tone, head, sub, site: stake });

  // Mão na bomba é o round.
  const defuser = planted && m.defuseProgressSec > 0 ? m.units.find((u) => u.alive && u.id === m.defuserId) : undefined;
  if (defuser && (!attack || known(defuser))) {
    const spare = defuseRace(m, defuser);
    const race = spare >= 0 ? text('read.spare', { sec: Math.floor(spare) }) : text('read.tooLate');
    return attack ? read('bad', text('read.foeDefuse', { nick: defuser.nick }), text(defuser.hasKit ? 'read.kit' : 'read.noKit')) : read('edge', text('live.desarmando', { nick: defuser.nick }), race);
  }
  const planter = m.c4State === 'carried' && m.plantProgressSec > 0 ? m.units.find((u) => u.alive && u.hasC4) : undefined;
  if (planter) return attack ? read('good', text('read.plant', { nick: planter.nick, site })) : read('bad', text('read.plant', { nick: planter.nick, site }), onSite(m, site, foe));

  // Um lado inteiro no chão com a C4 armada: ou o relógio decide, ou só falta o kit.
  if (planted && !ours.length) return attack ? read('good', text('read.bombDecides'), text('read.c4', { site })) : read('bad', text('read.bombDecides'), text('read.c4', { site }));
  if (planted && !theirs.length && !attack) return read('good', text('read.justDefuse'), text('read.c4', { site }));

  // Sozinho contra dois ou mais, ou o último deles.
  const where = planted ? text('read.c4', { site }) : null;
  if (ours.length === 1 && theirs.length >= 2) return read('edge', text('read.clutch', { nick: ours[0].nick, count: theirs.length }), where);
  if (ours.length === 1 && theirs.length === 1) return read('edge', text('read.duel', { nick: ours[0].nick, foe: theirs[0].nick }), where);
  if (theirs.length === 1 && ours.length >= 2) return read('good', text('read.lastFoe', { nick: theirs[0].nick }), where);

  const call = callInForce(m, side);
  if (saving || call === 'SAVE') return read('flat', text('read.save'));
  if (planted) return attack ? read('good', text('read.guard', { site }), onSite(m, site, foe)) : read('bad', text('read.retake', { site }), onSite(m, site, foe));
  if (!attack && m.trSaving && !m.tape) return read('good', text('read.foeSave'));

  if (attack) {
    if (call === 'SEGURAR_BOMB') return read('flat', text('read.wait'), spread(m));
    const ran = readRun(m);
    if (m.roundPhase === 'execute') return read('good', text('read.enter', { site }), ran ?? (within(m, side, site, ON_SITE_M) ? onSite(m, site, foe) : text('read.defenders', { site, count: within(m, foe, site, NEAR_M) })));
    const left = Math.ceil(m.roundClockSec - m.executeAtClockSec);
    return left > 0 ? read('flat', text('read.open'), ran ?? text('read.executeIn', { site, sec: left })) : read('flat', text('read.toSite', { site }), spread(m));
  }
  if (entering) {
    const here = within(m, side, crowd.s, ON_SITE_M);
    return read('bad', text('read.foeEnter', { site: crowd.s }), text('read.coming', { ours: here, coming: Math.max(0, within(m, side, crowd.s, NEAR_M) - here) }));
  }
  if (crowd.count >= CROWD) return read('edge', text('read.near', { count: crowd.count, site: crowd.s }), spread(m));
  return read('flat', text('read.hold'), readRun(m) ?? spread(m));
}

// ─── O começo ────────────────────────────────────────────────────────────────

export interface RoundOpening {
  attack: boolean;
  /** A compra de cada lado. null em save antigo, no round em que ele foi aberto. */
  buys: { ours: TeamBuy; theirs: TeamBuy } | null;
  plan: CallText | null;
  stake: CallText | null;
}

const MOVES = {
  RUSH: 'read.move.RUSH', SLOW: 'read.move.SLOW', SET: 'read.move.SET', STACK: 'read.move.STACK', PUSH: 'read.move.PUSH', HIDDEN: 'read.move.HIDDEN',
} as const satisfies Record<PlanMove['kind'], string>;
const PLANS = { grouped: 'read.plan.grouped', split: 'read.plan.split', default: 'read.plan.default', late: 'read.plan.late' } as const;

/** Quem marca o craque deles, quando o plano é esse. */
function readMarking({ plan, units }: LiveMatchState): CallText | null {
  const [marker, star] = [plan?.markerId, plan?.starId].map((id) => units.find((u) => u.id === id)?.nick);
  return marker && star ? text('read.stake.marked', { marker, star }) : null;
}

/** O que se sabe quando o round abre: o dinheiro dos dois lados, o plano do nosso, pelo nome quando é jogada do livro, e o que está em jogo. */
export function readOpening(m: LiveMatchState): RoundOpening {
  const attack = m.userSide === 'TR', foe: Side = attack ? 'CT' : 'TR';
  const setup = m.ctSetupLabel?.match(/^(\d)A-(\d)M-(\d)B$/);
  const move = m.plan?.move;
  const plan = m.play && !m.play.dropped ? ownText(m, m.play.id) : move ? text(MOVES[move.kind], { site: move.site ?? '' }) : attack
    ? m.trStratLabel?.includes('rápido') ? text('read.plan.fast', { site: m.targetSite }) : m.trShape ? text(PLANS[m.trShape], { site: m.targetSite }) : text('read.toSite', { site: m.targetSite })
    : setup ? text('read.spread', { a: setup[1], mid: setup[2], b: setup[3] }) : null;
  const [ours, theirs] = [getUserScore(m), getOpponentScore(m)];
  const stake = isMapPoint(ours, theirs) ? text(ours > theirs ? 'read.stake.win' : 'read.stake.lose')
    : isPistolRound(m.round) ? text('read.stake.pistol')
      : opensHalf(m.round + 1) ? text('read.stake.lastOfHalf') : readMarking(m) ?? (m.play && !m.play.dropped ? text(MASTERY_MEANS[m.play.mastery]) : null);
  return { attack, buys: m.roundBuy ? { ours: m.roundBuy[m.userSide], theirs: m.roundBuy[foe] } : null, plan, stake };
}

// ─── O trecho pulado ─────────────────────────────────────────────────────────

export interface LeapRead {
  sec: number;
  /** Quem caiu enquanto a tela pulava, dos nossos e dos deles. */
  lost: string[];
  got: string[];
  /** Bomb em que a C4 foi plantada nesse meio tempo. */
  planted: 'A' | 'B' | null;
}

/** O que aconteceu entre dois estados do mesmo round. */
export function readLeap(from: LiveMatchState, to: LiveMatchState): LeapRead {
  const fell = to.units.filter((u, i) => !u.alive && from.units[i]?.alive);
  return {
    sec: Math.round(Math.max(0, to.roundElapsedSec - from.roundElapsedSec)),
    lost: fell.filter((u) => u.side === to.userSide).map((u) => u.nick), got: fell.filter((u) => u.side !== to.userSide).map((u) => u.nick),
    planted: from.c4State === 'carried' && to.c4State !== 'carried' ? to.c4Site ?? null : null,
  };
}

// ─── O desfecho ──────────────────────────────────────────────────────────────

export interface RoundVerdict {
  mine: boolean;
  /** Um motivo só: o que mais pesou. */
  why: CallText;
  /** Quem decidiu, quando alguém decidiu. */
  star: { unitId: string; kind: HighlightKind | 'DEFUSE'; against?: number } | null;
}

const RANK: Record<HighlightKind, number> = { '3K': 1, '4K': 2, CLUTCH: 3, ACE: 4 };

/** Por que o round acabou assim. null enquanto ele está em jogo. */
export function readVerdict(m: LiveMatchState): RoundVerdict | null {
  const last = m.roundLog[m.roundLog.length - 1];
  if (m.roundPhase !== 'ended' || !last) return null;
  const mine = last.winner === 'USER', attack = m.userSide === 'TR';
  const { facts } = last, site = facts?.site ?? m.targetSite;
  const nick = (id: string | null | undefined) => m.units.find((u) => u.id === id)?.nick ?? '';
  const done = (why: CallText, star: RoundVerdict['star'] = null): RoundVerdict => ({ mine, why, star });
  const either = (won: TranslationKey, lost: TranslationKey, params?: TranslationParams) => text(mine ? won : lost, params);

  const best = m.highlights.filter((h) => h.round === m.round && (h.side === m.userSide) === mine).sort((a, b) => RANK[b.kind] - RANK[a.kind])[0];
  if (best?.kind === 'CLUTCH') {
    const against = m.clutch?.against ?? 2;
    return done(either('why.clutch', 'why.foeClutch', { nick: best.nick, count: against }), { unitId: best.playerId, kind: best.kind, against });
  }
  if (best) return done(either('why.multi', 'why.foeMulti', { nick: best.nick, count: best.kills.length }), { unitId: best.playerId, kind: best.kind });

  if (last.reason === 'DEFUSE' && m.defuserId) {
    const sec = Math.max(0, Math.floor(m.c4TimerSec));
    return done(either('why.defused', 'why.foeDefused', { nick: nick(m.defuserId), sec }), { unitId: m.defuserId, kind: 'DEFUSE' });
  }
  if (m.ecoSide) return done(m.ecoSide === m.userSide ? either('why.ecoWon', 'why.ecoLost') : either('why.antiEcoWon', 'why.antiEcoLost'));
  if (last.reason === 'BOMBA') return done(either('why.boom', 'why.foeBoom', { site }));
  if (last.reason === 'TEMPO') return done(either('why.time', 'why.outOfTime'));

  // Eliminação sem herói: a primeira queda, a troca que não veio, ou o lugar em que a entrada parou.
  if (mine) {
    if (attack) return done(text(facts?.planted ? 'why.wonPost' : 'why.wonEntry', { site }));
    return done(m.roundClockSec > m.executeAtClockSec ? text('why.heldEarly') : text('why.held', { site }));
  }
  if (facts && facts.fallen >= 4 && facts.avenged === 0) return done(text('why.noTrade'));
  if (facts?.opener && !facts.opener.mine) return done(text('why.openedOn', { nick: nick(facts.opener.victimId), foe: nick(facts.opener.killerId) }));
  if (attack) return done(text(facts?.planted ? 'why.lostPost' : 'why.stopped', { site }));
  return done(text('why.lostSite', { site }));
}
