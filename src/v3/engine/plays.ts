// A jogada do round: qual sai do livro, quem joga em cada posição e o que o domínio dela muda em campo. O passo a passo do
// round é de liveMatch.ts, que pergunta aqui.
import { findPlay, isOwnPlay, PLAY_ROLES, throwsOfPlay } from '../data/plays.ts';
import type { Play, PlayKind, PlayNade } from '../data/plays.ts';
import type { PlayThrow } from '../data/playThrows.ts';
import type { TranslationKey } from '../i18n/types.ts';
import type { BoardPlay, LiveMatchState, LiveUnit, PlayBeat, PlayCall, PlayerRole, PlayMastery, PlayRun, Side, TeamBoard, UtilityId } from '../types.ts';
import type { LineUp } from './cs/ground.ts';
import { atDoor, KEPT } from './cs/state.ts';
import type { Stage } from './cs/state.ts';
import type { EngineWorld } from './cs/world.ts';
import { habitRoll } from './habits.ts';
import { designPp } from './playDesign.ts';
import { addressOf, awaitedAt, callOdds, seenLately } from './playMemory.ts';

/** A chave do nome da jogada nos textos. */
export const playName = (id: string): TranslationKey => `play.${id}` as TranslationKey;

/** A jogada deste id nesta partida: da casa, ou das que o técnico desenhou e levou no quadro. */
export const playIn = ({ board }: Pick<LiveMatchState, 'board'>, id: string | null | undefined): Play | undefined => findPlay(id, board?.own);
/** O nome dela para um texto do motor: a da casa tem chave nos dez idiomas; a do técnico, o nome que ele deu. */
export const playLabel = (m: Pick<LiveMatchState, 'board'>, id: string): { key: TranslationKey; params?: { name: string } } =>
  (isOwnPlay(id) ? { key: 'play.own' as TranslationKey, params: { name: playIn(m, id)?.name ?? '' } } : { key: playName(id) });

/** Domínio, de 0 a 100, em que ela passa a sair ensaiada, e afiada. */
export const MASTERY_FROM = { DRILLED: 40, SHARP: 75 } as const;
export const masteryOf = (level: number): PlayMastery => (level >= MASTERY_FROM.SHARP ? 'SHARP' : level >= MASTERY_FROM.DRILLED ? 'DRILLED' : 'RAW');

/**
 * O que o domínio muda em campo. `late`: segundos de atraso que cada um pode ter na hora de sair. `pack`: parte do time que
 * precisa estar na porta para as granadas saírem. `gaps`: fila da entrada, em metros. `trade`: até onde se corre para trocar.
 * `start`: segundos entre o primeiro e o último a arrancar. `flash`: quanto a flash espera a fumaça abrir. `read`: demora da
 * rotação, em partes da normal. Ensaiada é o time de sempre.
 */
export const CRAFT: Record<PlayMastery, { late: number; pack: number; gaps: readonly number[]; trade: number; start: number; flash: number; read: number }> = {
  RAW: { late: 6, pack: 0.5, gaps: [8, 14, 20, 26], trade: 18, start: 1.4, flash: 0, read: 1.3 },
  DRILLED: { late: 0, pack: 0.75, gaps: [5, 9, 13, 17], trade: 25, start: 0.7, flash: 0, read: 1 },
  SHARP: { late: 0, pack: 1, gaps: [3, 6, 9, 12], trade: 34, start: 0.2, flash: 1.9, read: 0.75 },
};

/** De CT, quem segura cada bomb é sempre a mesma posição da jogada. */
export const OWNER_SLOT = { A: 'LURKER', B: 'ANCHOR' } as const;

/** Quem joga em cada posição: a escolha do técnico, o dono do bomb, a função de cada um, e quem sobra cobre o que sobrou. */
export function castPlay(
  play: Play, team: readonly { id: string; role: PlayerRole }[], who: BoardPlay['who'] = {}, anchors?: TeamBoard['anchors'],
): Record<string, PlayerRole> {
  const men: Record<string, PlayerRole> = {};
  const free = new Set(PLAY_ROLES);
  const put = (id: string | null | undefined, slot: PlayerRole | undefined) => {
    if (!id || !slot || men[id] || !free.has(slot) || !team.some((p) => p.id === id)) return;
    men[id] = slot;
    free.delete(slot);
  };
  for (const slot of PLAY_ROLES) put(who[slot], slot);
  if (play.side === 'CT') for (const bomb of ['A', 'B'] as const) put(anchors?.[bomb], OWNER_SLOT[bomb]);
  const line = [...team].sort((a, b) => PLAY_ROLES.indexOf(a.role) - PLAY_ROLES.indexOf(b.role) || (a.id < b.id ? -1 : 1));
  for (const p of line) put(p.id, p.role);
  for (const p of line) put(p.id, PLAY_ROLES.find((slot) => free.has(slot)));
  return men;
}

/** Onde a posição espera e por onde vai depois, com o que o técnico arrastou. */
export function playWay(play: Play, slot: PlayerRole, spots: BoardPlay['spots'] = {}): string[] {
  const [spot, ...rest] = play.men[slot];
  return [spots[slot] ?? spot, ...rest];
}

// ─── No round ────────────────────────────────────────────────────────────────

/** A jogada que o time deste lado ainda está jogando. */
export const livePlay = (m: LiveMatchState, side: Side): Play | undefined =>
  (m.play?.side === side && !m.play.dropped ? playIn(m, m.play.id) : undefined);

export const slotOf = (m: LiveMatchState, u: LiveUnit): PlayerRole => m.play?.men[u.id] ?? u.role;
export const wayOf = (m: LiveMatchState, play: Play, u: LiveUnit): string[] =>
  playWay(play, slotOf(m, u), m.board?.plays?.find((p) => p.id === play.id)?.spots);
/** De quem a jogada depende. */
export const starOf = (m: LiveMatchState, play: Play): LiveUnit | undefined => m.units.find((u) => m.play?.men[u.id] === play.star);

/** O preparo do time deste lado neste round. Sem jogada, o de sempre. */
export const craftOf = (m: LiveMatchState, side: Side) => CRAFT[livePlay(m, side) ? m.play!.mastery : 'DRILLED'];

/** Segundos que este jogador demora a mais para sair, quando a jogada ainda está crua. */
export const lateBy = (m: LiveMatchState, u: LiveUnit): number => {
  const { late } = craftOf(m, u.side);
  return late && habitRoll(m, `late-${slotOf(m, u)}`) * late;
};

/** Marca um passo da jogada. Devolve true só na primeira vez. */
export function beat(m: LiveMatchState, step: PlayBeat): boolean {
  if (!m.play || m.play.done?.[step]) return false;
  m.play = { ...m.play, done: { ...m.play.done, [step]: true } };
  return true;
}

/**
 * Quanto organizar os cinco já rende em campo a mais do que o jogo solto das demos, em pontos no round, com times iguais e
 * compra cheia. Sai da força de duelo de quem joga a jogada, para o mesmo valor não entrar duas vezes: por uma em que ninguém
 * mexeu, o time ganha o que ganharia solto, e o que a semana fez aparece inteiro por cima. É a média dos sete mapas; o domínio
 * não entra aqui, porque ele muda a hora, a granada e a troca, e o que rende está na ficha. O desenho torto do técnico já perde
 * em campo e também está na ficha dela: aqui ele volta, para não pesar duas vezes.
 */
const FIELD: Record<Side, number> = { TR: 4, CT: 2 };
export const fieldPp = (play: Play): number => FIELD[play.side] + designPp(play);

/** As jogadas do livro para este lado do mapa. */
export const sideBook = (m: LiveMatchState, side: Side): BoardPlay[] =>
  (m.board?.plays ?? []).filter(({ id }) => { const play = playIn(m, id); return play?.mapId === m.mapId && play.side === side; });

/** A jogada deste round: a que o banco escolheu no intervalo ou, sem escolha, a que o IGL sorteia. Pistol e eco não têm: ali não há arma nem granada para executar nada. */
export function drawPlay(m: LiveMatchState): PlayCall | null {
  const side = m.userSide;
  const buy = m.roundBuy?.[side];
  const book = sideBook(m, side);
  if (!book.length || buy === 'pistol' || buy === 'eco') return null;
  const picked = book.findIndex((p) => p.id === m.coach?.play);
  let k = Math.max(0, picked);
  if (picked < 0) {
    const chances = book.map((p) => callOdds(m, p));
    let left = habitRoll(m, 'play') * chances.reduce((a, b) => a + b, 0);
    while (k < book.length - 1 && left >= chances[k]) left -= chances[k++];
  }
  const { id, mastery, who } = book[k];
  const play = playIn(m, id)!, address = addressOf(play);
  return {
    id, side, mastery, times: seenLately(m, id), men: castPlay(play, m.units.filter((u) => u.side === side), who, m.board?.anchors),
    ...(address && awaitedAt(m, side) === address && { awaited: true }), ...(picked >= 0 && { picked: true }),
  };
}

// ─── Granadas ────────────────────────────────────────────────────────────────

/** Quanto o pedido espera alguém livre que a tenha. */
const ASK_SEC = 5;
/** Segundo em que saem as granadas de quem abre o mapa: o default de TR, o CT que segura e o que avança atrás da flash. */
export const OPENING_SEC: Partial<Record<PlayKind, number>> = { DEFAULT: 12, HOLD: 12, PUSH: 11.6 };

const thrower = (m: LiveMatchState, { by }: PlayNade): number => m.units.findIndex((u) => m.play?.men[u.id] === by);

/** Onde a jogada quer que a granada caia, em metros: o ponto escolhido ou o meio do callout. */
export const landsAt = (w: EngineWorld, { at, spot }: PlayNade): { x: number; y: number; z: number } => (spot ? { x: spot[0], y: spot[1], z: spot[2] } : w.at(w.anchor(at)));

/** O arremesso ensaiado de uma granada da jogada, no chão deste mapa. */
export function playThrow(w: EngineWorld, nade: PlayNade, [x, y, z, yaw, pitch, hx, hy, hz, vx, vy, vz, fly, air]: PlayThrow, after = false): LineUp {
  const { x: px, y: py, z: pz } = landsAt(w, nade);
  return { kind: nade.kind, share: 0, from: 0, until: KEPT, after, x, y, z, cell: Math.max(0, w.below(x, z, y)), run: 0, dir: 0, air: air === 1, yaw, pitch, hx, hy, hz, vx, vy, vz, fly, px, py, pz };
}

/**
 * Cada um guarda as granadas que a jogada pede dele, com o lugar de onde elas saem. As de abertura já têm hora marcada. Time cru
 * não guarda: na hora, joga quem ainda tiver, de onde estiver.
 */
export function keepNades(m: LiveMatchState, { world }: Stage): void {
  const play = livePlay(m, m.userSide);
  if (!play || !m.sim || m.play!.mastery === 'RAW') return;
  const at = OPENING_SEC[play.kind];
  const when = at ? { at, until: at + ASK_SEC, hold: 0 } : { at: KEPT };
  const lines = throwsOfPlay(play);
  // Sem o lugar ensaiado, ela é pedida só na hora, como a de um time cru.
  m.sim.asks.push(...play.nades.flatMap((n, k) => (lines[k] ? [{ side: play.side, kind: n.kind, landmark: n.at, by: thrower(m, n), ...when, ...(n.early && { early: true }), pro: playThrow(world, n, lines[k], play.kind === 'RETAKE') }] : [])));
}

/** Ainda não chegou ao lugar da granada que ele guarda para a porta. */
export function carriesDoor({ sim, units }: LiveMatchState, u: LiveUnit): boolean {
  const i = units.indexOf(u);
  return !!sim && !atDoor(sim.bots[i]) && sim.asks.some(({ at, by }) => at === KEPT && by === i);
}

/**
 * Chegou a hora das granadas da largada, ou das da porta. `hold` faz quem entra esperar a fumaça abrir. Com `near`, cada uma
 * tem a hora dela: sai quando chega alguém na porta que ela fecha.
 */
export function throwNades(m: LiveMatchState, step: 'EARLY' | 'DOOR', hold = false, near?: (nade: PlayNade) => boolean): void {
  const play = livePlay(m, m.userSide);
  if (!play || !m.sim || !(near || beat(m, step))) return;
  const { t, asks } = m.sim;
  const raw = m.play!.mastery === 'RAW';
  const lines = throwsOfPlay(play);
  const due = play.nades
    .flatMap((n, k) => ((step === 'EARLY') === (n.early === true) && (!near || (near(n) && beat(m, `DOOR${k}`))) ? [{ ...n, by: thrower(m, n), loose: raw || !lines[k] }] : []));
  if (!due.length) return;
  const now = (kind: UtilityId) => {
    const at = t + (kind === 'flash' && hold ? craftOf(m, play.side).flash : 0);
    return { at, until: at + ASK_SEC, ...((!hold || raw) && { hold: 0 }) };
  };
  m.sim.asks = [
    ...(raw ? asks : asks.map((ask) => (ask.at === KEPT && due.some((n) => n.by === ask.by && n.kind === ask.kind && n.at === ask.landmark) ? { ...ask, ...now(ask.kind) } : ask))),
    ...due.filter(({ by, kind, loose }) => loose && m.units[by]?.alive && m.units[by].utilities.includes(kind)).map(({ by, kind, at }) => ({ side: play.side, kind, landmark: at, by, ...now(kind) })),
  ];
}

// ─── Como ela saiu ───────────────────────────────────────────────────────────

/** Metros do callout em que a granada ainda fecha o que a jogada pede. */
const ON_SPOT_M = 9;

/** Quais granadas da jogada já deviam ter saído. */
const askedNow = ({ nades }: Play, { done = {} }: PlayCall, out: readonly number[]): number[] =>
  nades.flatMap((n, k) => (done[n.early ? 'EARLY' : 'DOOR'] || done[`DOOR${k}`] || out.includes(k) ? [k] : []));

/** Anota o que da jogada aconteceu neste passo. Só olha: nada do round depende disto. */
export function watchPlay(m: LiveMatchState, { world }: Stage): void {
  const play = livePlay(m, m.userSide);
  if (!play || !m.sim) return;
  const { nades, last, asked, at, late } = m.play!.seen ?? { nades: [], last: 0, asked: 0, at: 0 };
  const fresh = m.sim.nades.filter((n) => n.id > last);
  const out = [...nades];
  for (const n of fresh) {
    if (m.units[n.by]?.side !== play.side) continue;
    const k = play.nades.findIndex((x, i) => {
      if (x.kind !== n.kind || out.includes(i)) return false;
      const spot = landsAt(world, x);
      return Math.hypot(n.tx - spot.x, n.tz - spot.z) < ON_SPOT_M;
    });
    if (k >= 0) out.push(k);
  }
  const due = askedNow(play, m.play!, out).length;
  const left = late === undefined && play.side === 'TR' && m.roundPhase === 'execute';
  if (!fresh.length && due === asked && !left) return;
  m.play = { ...m.play!, seen: {
    nades: out, last: Math.max(last, ...fresh.map((n) => n.id)), asked: due, at: due !== asked || out.length !== nades.length ? m.roundElapsedSec : at,
    ...(left ? { late: Math.round(Math.max(0, ...m.units.filter((u) => u.alive && u.side === 'TR').map((u) => lateBy(m, u)))) } : late !== undefined && { late }),
  } };
}

/** Como a jogada saiu até agora. null sem jogada ou sem o 3D, em que não há granada para contar. */
export function playRun(m: LiveMatchState): PlayRun | null {
  if (!m.play || !m.sim) return null;
  const { mastery, dropped, seen } = m.play, play = playIn(m, m.play.id);
  if (!play || dropped) return play ? { mastery, asked: 0, out: 0, dropped: true } : null;
  const out = seen?.nades ?? [];
  return { mastery, asked: askedNow(play, m.play, out).length, out: out.length, ...(seen?.late !== undefined && { late: seen.late }) };
}
