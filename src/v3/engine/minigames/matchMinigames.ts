// Mini-games de 3 a 6 segundos para um polegar ou para o mouse, e o batimento do clutch em 1ª pessoa.
// A tela só desenha e coleta o gesto: desafio e nota saem daqui, e o mesmo desafio dá sempre a mesma nota ao mesmo gesto.
// Coordenadas são 0..1 da área de jogo. aspect (largura/altura) entra na distância: um círculo é círculo em qualquer tela.
import { makeRng } from '../../../engine/rng.ts';
import type { LiveMatchState, MatchFeat, WeaponId } from '../../types.ts';
import { clamp, hashSeed } from '../career.ts';
import { applyScriptedKills, nudgeTilt } from '../liveMatch.ts';
import * as exact from '../exact.ts';
import { noted } from '../proof.ts';

export type MinigameKind = 'FLICK' | 'SPRAY' | 'POP_FLASH' | 'DEFUSE_NINJA';
export type PointerKind = 'touch' | 'mouse';

export interface MinigameSetup {
  /** Mesma semente, mesmo desafio. */
  seed: string;
  pointer: PointerKind;
  /** 0..100: atributo do jogador. Alarga a janela, não joga sozinho. */
  skill: number;
  /** 0..1, de computeClutchHeartbeat. Pressão aperta a janela. */
  intensity?: number;
}

/** Zona que o polegar alcança com o celular em pé ou deitado. */
export const THUMB_ZONE = { minX: 0.18, maxX: 0.82, minY: 0.28, maxY: 0.76 } as const;

const rngOf = (setup: MinigameSetup, kind: string) => makeRng(hashSeed(`${setup.seed}-${kind}`));
/** Dedo cobre o alvo: no toque o raio cresce. */
const touchScale = (pointer: PointerKind) => (pointer === 'touch' ? 1.4 : 1);
const easeOf = (setup: MinigameSetup) => clamp(0.85 + (setup.skill - 70) * 0.012 - (setup.intensity ?? 0) * 0.2, 0.55, 1.25);
const finite = (...values: number[]) => values.every(Number.isFinite);

// ─── Batimento cardíaco ──────────────────────────────────────────────────────

export interface Heartbeat {
  bpm: number;
  /** 0..1 para vinheta, som e vibração. */
  intensity: number;
}

/** bombTimerSec null = C4 fora do chão. */
export function computeClutchHeartbeat(aliveEnemies: number, hp: number, bombTimerSec: number | null): Heartbeat {
  if (aliveEnemies <= 0 || hp <= 0) return { bpm: 72, intensity: 0 };
  const enemies = clamp(aliveEnemies, 1, 5) / 5;
  const wounds = 1 - clamp(hp, 0, 100) / 100;
  const clock = bombTimerSec === null ? 0 : 1 - clamp(bombTimerSec, 0, 40) / 40;
  const intensity = clamp(0.2 + enemies * 0.35 + wounds * 0.2 + clock * 0.35, 0, 1);
  return { bpm: Math.round(78 + intensity * 104), intensity: Math.round(intensity * 100) / 100 };
}

// ─── Flick ───────────────────────────────────────────────────────────────────

export type FlickGrade = 'HEADSHOT_PERFEITO' | 'ACERTO' | 'RASPANDO' | 'ERRO';

export interface FlickChallenge {
  kind: 'FLICK';
  weapon: WeaponId;
  /** AWP sem luneta: alvo menor, e acertar em cheio vira história. */
  noscope: boolean;
  durationMs: number;
  /** Instante em que o anel fecha sobre o alvo. */
  ringMs: number;
  target: { x: number; y: number };
  /** Fração do menor lado da tela. */
  headRadius: number;
  bodyRadius: number;
  /** Folga em volta de ringMs. */
  perfectMs: number;
  goodMs: number;
}

export function createFlickChallenge(setup: MinigameSetup, weapon: WeaponId = 'AWP', noscope = false): FlickChallenge {
  const rng = rngOf(setup, `flick-${weapon}`);
  const ease = easeOf(setup) * (noscope ? 0.75 : 1);
  const durationMs = Math.round(3000 + rng() * 800);
  const scale = touchScale(setup.pointer);
  return {
    kind: 'FLICK', weapon, noscope: noscope && weapon === 'AWP', durationMs, ringMs: Math.round(durationMs * (0.5 + rng() * 0.3)),
    target: { x: THUMB_ZONE.minX + rng() * (THUMB_ZONE.maxX - THUMB_ZONE.minX), y: THUMB_ZONE.minY + rng() * (THUMB_ZONE.maxY - THUMB_ZONE.minY) },
    headRadius: 0.045 * scale * ease, bodyRadius: 0.11 * scale * ease, perfectMs: Math.round(90 * ease), goodMs: Math.round(230 * ease),
  };
}

export interface FlickTap {
  x: number;
  y: number;
  atMs: number;
}

export interface MinigameResult {
  kind: MinigameKind;
  grade: FlickGrade | SprayGrade | HoldGrade;
  /** 0..1: entra na chance do momento-chave. 0,5 é neutro. */
  quality: number;
  kills: number;
  success: boolean;
  /** Lance para a história, se foi um. */
  feat: MatchFeat['kind'] | null;
  /** O gesto que deu esta nota. A partida conferida só lê ele. */
  play?: MinigamePlay;
}

/**
 * O gesto, curto o bastante para ir no registro da partida. marks, em frações da área e em ms:
 * FLICK [x, y, instante]; pop-flash e defuse [apertou, soltou]; SPRAY [x, y] do começo e depois [x, y] do dedo em cada bala.
 * Vazio é não ter jogado. Só o apertou é ter segurado até o fim.
 */
export interface MinigamePlay { pointer: PointerKind; aspect: number; marks: number[] }

export interface FlickResult extends MinigameResult {
  kind: 'FLICK';
  grade: FlickGrade;
  /** Distância até o centro, em frações do menor lado. null = não atirou. */
  distance: number | null;
  timingErrorMs: number | null;
}

/** tap null = o tempo acabou sem tiro. */
export function scoreFlick(challenge: FlickChallenge, tap: FlickTap | null, aspect = 1): FlickResult {
  const valid = tap && finite(tap.x, tap.y, tap.atMs) && tap.atMs >= 0 && tap.atMs <= challenge.durationMs ? tap : null;
  if (!valid) return { kind: 'FLICK', grade: 'ERRO', quality: 0, kills: 0, success: false, feat: null, distance: null, timingErrorMs: null };
  const ratio = finite(aspect) && aspect > 0 ? aspect : 1;
  const unit = Math.min(ratio, 1);
  const distance = exact.hypot((valid.x - challenge.target.x) * ratio, valid.y - challenge.target.y) / unit;
  const off = Math.abs(valid.atMs - challenge.ringMs);
  const grade: FlickGrade = distance <= challenge.headRadius && off <= challenge.perfectMs ? 'HEADSHOT_PERFEITO'
    : distance <= challenge.bodyRadius && off <= challenge.goodMs ? 'ACERTO'
      : distance <= challenge.bodyRadius * 1.6 && off <= challenge.goodMs * 2 ? 'RASPANDO' : 'ERRO';
  const quality = { HEADSHOT_PERFEITO: 1, ACERTO: 0.75, RASPANDO: 0.35, ERRO: 0 }[grade];
  return {
    kind: 'FLICK', grade, quality, kills: Number(quality >= 0.75), success: quality >= 0.75,
    feat: challenge.noscope && grade === 'HEADSHOT_PERFEITO' ? 'NOSCOPE' : null,
    distance: Math.round(distance * 1000) / 1000, timingErrorMs: Math.round(valid.atMs - challenge.ringMs),
  };
}

// ─── Spray ───────────────────────────────────────────────────────────────────

export type SprayWeapon = 'AK-47' | 'M4A4' | 'M4A1-S';
export type SprayGrade = 'LASER' | 'CONTROLADO' | 'ABERTO' | 'PERDIDO';

export interface SprayPoint {
  x: number;
  y: number;
  atMs: number;
}

export interface SprayChallenge {
  kind: 'SPRAY';
  weapon: SprayWeapon;
  durationMs: number;
  /** Onde o dedo precisa estar em cada bala: o contrário do coice, que sobe. */
  guide: SprayPoint[];
  /** Desvio aceito, em frações do menor lado. */
  tolerance: number;
}

/** Coice acumulado por trecho, em [lado, subida]. A forma lembra o padrão de cada arma; o jogo não copia a tabela real. */
const RECOIL: Record<SprayWeapon, { bullets: number; path: [number, number][] }> = {
  'AK-47': { bullets: 30, path: [[0, 0], [0.01, 0.12], [-0.02, 0.27], [0.1, 0.36], [0.16, 0.39], [-0.1, 0.42], [-0.18, 0.43], [0.04, 0.45]] },
  M4A4: { bullets: 30, path: [[0, 0], [-0.01, 0.1], [0.03, 0.22], [-0.08, 0.3], [-0.12, 0.33], [0.09, 0.35], [0.12, 0.36], [0, 0.37]] },
  'M4A1-S': { bullets: 20, path: [[0, 0], [0.01, 0.09], [0.03, 0.18], [-0.06, 0.24], [-0.08, 0.27], [0.05, 0.29]] },
};

/** Quanto o desenho do coice foge do de sempre, de ponta a ponta. */
const SPRAY_DRIFT = 0.2;
/** Um pente só não vira o round sozinho. */
export const SPRAY_KILLS = 2;

export function createSprayChallenge(setup: MinigameSetup, weapon: SprayWeapon = 'AK-47'): SprayChallenge {
  const rng = rngOf(setup, `spray-${weapon}`);
  const { bullets, path: usual } = RECOIL[weapon];
  // Cada spray sai um pouco diferente do outro da mesma arma: o desenho se lê na hora, não se decora.
  const path = usual.map(([side, up], i): [number, number] => (i < 2 ? [side, up] : [side + (rng() - 0.5) * SPRAY_DRIFT, up + (rng() - 0.5) * SPRAY_DRIFT * 0.3]));
  const durationMs = weapon === 'M4A1-S' ? 3200 : 3800;
  // Espelhar o lado impede decorar o gesto sem olhar.
  const side = rng() < 0.5 ? -1 : 1;
  const originX = 0.42 + rng() * 0.16;
  const guide = Array.from({ length: bullets }, (_, i): SprayPoint => {
    const at = (i / (bullets - 1)) * (path.length - 1);
    const k = Math.min(path.length - 2, Math.floor(at));
    const mix = (axis: 0 | 1) => path[k][axis] + (path[k + 1][axis] - path[k][axis]) * (at - k);
    return { x: originX - side * mix(0), y: 0.3 + mix(1), atMs: Math.round((i / (bullets - 1)) * durationMs) };
  });
  return { kind: 'SPRAY', weapon, durationMs, guide, tolerance: 0.066 * touchScale(setup.pointer) * easeOf(setup) };
}

export interface SprayResult extends MinigameResult {
  kind: 'SPRAY';
  grade: SprayGrade;
  adherencePct: number;
}

/** Depois de soltar o dedo as balas se perdem, com esta folga para o último evento de toque. */
const RELEASE_GRACE_MS = 140;

function fingerAt(drag: SprayPoint[], atMs: number): { x: number; y: number } | null {
  const last = drag[drag.length - 1];
  if (atMs < drag[0].atMs - RELEASE_GRACE_MS || atMs > last.atMs + RELEASE_GRACE_MS) return null;
  const i = drag.findIndex((p) => p.atMs >= atMs);
  if (i < 0) return last;
  if (i === 0) return drag[0];
  const [a, b] = [drag[i - 1], drag[i]];
  const k = (atMs - a.atMs) / Math.max(1, b.atMs - a.atMs);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** Compara o arrasto com o guia bala a bala. O começo do gesto vale como origem: ninguém precisa acertar o pixel inicial. */
export function scoreSpray(challenge: SprayChallenge, path: SprayPoint[], aspect = 1): SprayResult {
  const drag = path.filter((p) => finite(p.x, p.y, p.atMs)).sort((a, b) => a.atMs - b.atMs);
  const ratio = finite(aspect) && aspect > 0 ? aspect : 1;
  return gradeSpray(challenge, drag[0], drag.length < 2 ? [] : challenge.guide.map((bullet) => fingerAt(drag, bullet.atMs)), ratio);
}

type Spot = { x: number; y: number };
/** fingers: onde o dedo estava em cada bala. Faltou, a bala se perdeu. */
function gradeSpray({ guide, tolerance }: SprayChallenge, from: Spot, fingers: (Spot | null)[], ratio: number): SprayResult {
  const unit = Math.min(ratio, 1);
  const total = guide.reduce((sum, bullet, i) => {
    const finger = fingers[i];
    if (!finger) return sum;
    const dx = (finger.x - from.x - (bullet.x - guide[0].x)) * ratio;
    const dy = finger.y - from.y - (bullet.y - guide[0].y);
    const miss = exact.hypot(dx, dy) / unit;
    // Dentro da folga a bala conta inteira; até o dobro dela, em parte.
    return sum + clamp(2 - miss / tolerance, 0, 1);
  }, 0);
  const adherencePct = Math.round((100 * total) / guide.length);
  const grade: SprayGrade = adherencePct >= 85 ? 'LASER' : adherencePct >= 65 ? 'CONTROLADO' : adherencePct >= 40 ? 'ABERTO' : 'PERDIDO';
  const kills = { LASER: SPRAY_KILLS, CONTROLADO: 1, ABERTO: 0, PERDIDO: 0 }[grade];
  return { kind: 'SPRAY', grade, adherencePct, quality: Math.round(adherencePct) / 100, kills, success: kills > 0, feat: null };
}

// ─── Pop-flash e defuse ninja ────────────────────────────────────────────────

export type HoldGrade = 'PERFEITO' | 'BOM' | 'CEDO' | 'TARDE';

export interface HoldChallenge {
  kind: 'POP_FLASH' | 'DEFUSE_NINJA';
  durationMs: number;
  /** Quanto segurar. */
  holdMs: number;
  perfectMs: number;
  goodMs: number;
  bpmStart: number;
  bpmEnd: number;
}

export function createHoldChallenge(setup: MinigameSetup, kind: HoldChallenge['kind']): HoldChallenge {
  const rng = rngOf(setup, `hold-${kind}`);
  const ease = easeOf(setup) * (setup.pointer === 'touch' ? 1.15 : 1);
  const defuse = kind === 'DEFUSE_NINJA';
  const bpmStart = Math.round(92 + (setup.intensity ?? 0) * 40);
  return {
    kind, durationMs: defuse ? 6000 : 3400, holdMs: Math.round(defuse ? 3600 + rng() * 1200 : 1200 + rng() * 900),
    perfectMs: Math.round((defuse ? 140 : 110) * ease), goodMs: Math.round((defuse ? 380 : 280) * ease),
    bpmStart, bpmEnd: Math.min(186, bpmStart + (defuse ? 62 : 38)),
  };
}

/** O pulso acelera até o ponto de soltar. A tela bate neste ritmo. */
export function holdBpmAt(challenge: HoldChallenge, elapsedMs: number): number {
  const k = clamp(elapsedMs / challenge.holdMs, 0, 1);
  return Math.round(challenge.bpmStart + (challenge.bpmEnd - challenge.bpmStart) * k * k);
}

export interface HoldResult extends MinigameResult {
  kind: 'POP_FLASH' | 'DEFUSE_NINJA';
  grade: HoldGrade;
  /** Negativo = soltou antes. */
  errorMs: number;
}

/** releasedAtMs null = segurou até o tempo acabar. */
export function scoreHold(challenge: HoldChallenge, pressedAtMs: number, releasedAtMs: number | null): HoldResult {
  const end = releasedAtMs === null || !finite(releasedAtMs) ? challenge.durationMs : Math.min(releasedAtMs, challenge.durationMs);
  const held = finite(pressedAtMs) ? Math.max(0, end - Math.max(0, pressedAtMs)) : 0;
  const errorMs = Math.round(held - challenge.holdMs);
  const off = Math.abs(errorMs);
  const grade: HoldGrade = off <= challenge.perfectMs ? 'PERFEITO' : off <= challenge.goodMs ? 'BOM' : errorMs < 0 ? 'CEDO' : 'TARDE';
  const success = grade === 'PERFEITO' || grade === 'BOM';
  return {
    kind: challenge.kind, grade, errorMs, success, kills: 0,
    quality: grade === 'PERFEITO' ? 1 : grade === 'BOM' ? 0.75 : Math.round(clamp(0.45 - (off - challenge.goodMs) / 2500, 0, 0.45) * 100) / 100,
    feat: challenge.kind === 'DEFUSE_NINJA' && success ? 'DEFUSE_NINJA' : null,
  };
}

// ─── O gesto no registro ─────────────────────────────────────────────────────

/** Folga da tela entre o toque em Começar e o relógio do flick, da pop-flash e do defuse. */
export const MINIGAME_LEAD_MS = 700;
const short = (v: number) => Math.round(v * 10_000) / 10_000;

export const flickMarks = (tap: FlickTap | null): number[] => (tap && finite(tap.x, tap.y, tap.atMs) ? [short(tap.x), short(tap.y), Math.round(tap.atMs)] : []);
export const holdMarks = (pressedAtMs: number | null, releasedAtMs: number | null): number[] => [pressedAtMs, releasedAtMs].filter((at) => at !== null).map(Math.round);
/** Um ponto por bala basta: é só onde a nota olha. Soltou, as balas seguintes não entram. */
export function sprayMarks({ guide }: SprayChallenge, path: SprayPoint[]): number[] {
  const drag = path.filter((p) => finite(p.x, p.y, p.atMs)).sort((a, b) => a.atMs - b.atMs);
  if (drag.length < 2) return [];
  const marks = [drag[0].x, drag[0].y];
  for (const bullet of guide) {
    const finger = fingerAt(drag, bullet.atMs);
    if (!finger) break;
    marks.push(finger.x, finger.y);
  }
  return marks.map(short);
}

/** A nota de um gesto. A tela e o servidor chamam esta mesma conta com os mesmos números. null se o gesto não é deste mini-game. */
export function scorePlay(challenge: FlickChallenge | SprayChallenge | HoldChallenge, play: MinigamePlay): MinigameResult | null {
  const { marks } = play, n = marks.length, aspect = finite(play.aspect) && play.aspect > 0 ? play.aspect : 1;
  if (challenge.kind === 'FLICK') {
    return n === 0 || n === 3 ? { ...scoreFlick(challenge, n ? { x: marks[0], y: marks[1], atMs: marks[2] } : null, aspect), play } : null;
  }
  if (challenge.kind === 'SPRAY') {
    if (n % 2 || n > 2 + 2 * challenge.guide.length) return null;
    const spots = Array.from({ length: n / 2 }, (_, i): Spot => ({ x: marks[2 * i], y: marks[2 * i + 1] }));
    return { ...gradeSpray(challenge, spots[0], spots.slice(1), aspect), play };
  }
  return n <= 2 ? { ...scoreHold(challenge, marks[0] ?? challenge.durationMs, marks[1] ?? null), play } : null;
}

/** O mínimo de relógio que este gesto levou, com a partida parada. Uma bala de spray sai a cada 130 ms ou mais. */
export const playMs = (marks: number[]): number =>
  (marks.length > 3 ? (marks.length / 2 - 2) * 100 : marks.length ? MINIGAME_LEAD_MS + Math.max(0, marks[marks.length - 1]) : 0);

// ─── Na partida ──────────────────────────────────────────────────────────────

/** Mini-game que combina com o que o jogador tem na mão e com a C4. */
export function pickMinigame(match: LiveMatchState, unitId: string): MinigameKind | null {
  const unit = match.units.find((u) => u.id === unitId);
  if (!unit?.alive || match.finished || match.roundPhase === 'ended') return null;
  if (unit.side === 'CT' && match.c4State === 'planted' && match.clutch?.unitId === unitId) return 'DEFUSE_NINJA';
  if (unit.weapon === 'AK-47' || unit.weapon === 'M4A4' || unit.weapon === 'M4A1-S') return 'SPRAY';
  if (unit.weapon === 'AWP' || unit.weapon === 'SSG 08' || unit.weapon === 'Desert Eagle') return 'FLICK';
  return unit.utilities.includes('flash') ? 'POP_FLASH' : 'FLICK';
}

/** Anota o lance com o ponto do último quadro gravado. */
export const recordFeat = (match: LiveMatchState, unitId: string, kind: MatchFeat['kind']): LiveMatchState => {
  const unit = match.units.find((u) => u.id === unitId);
  if (!unit) return match;
  const spot = match.replayBuffer[match.replayBuffer.length - 1]?.units[match.units.indexOf(unit)];
  const feat: MatchFeat = {
    round: match.round, kind, playerId: unit.id, nick: unit.nick,
    ...(kind === 'DEFUSE_NINJA' && match.c4Site ? { site: match.c4Site } : {}), ...(spot ? { at: [spot[0], spot[1], spot[2]] } : {}),
  };
  return { ...match, feats: [...(match.feats ?? []), feat] };
};

/**
 * Leva o mini-game para a partida ao vivo da carreira de técnico: abates no killfeed, C4 desarmada, força no round e
 * tilt. Errar um duelo custa a vida; errar a pop-flash, só o round mais difícil. Jogador morto ou round encerrado não muda nada.
 */
export function applyMinigameResult(match: LiveMatchState, unitId: string, result: MinigameResult): LiveMatchState {
  if (!match.proof) return playResult(match, unitId, result);
  // Partida conferida: só o clutch oferecido agora, uma vez, e com a nota que o gesto dá aqui. O resto do resultado não é lido.
  const offer = clutchOffer(match), { play } = result;
  const challenge = play && offer?.unitId === unitId ? createClutchChallenge(match, offer, play.pointer) : null, fair = challenge && scorePlay(challenge, play!);
  return fair ? noted(match, closeClutchOffer({ ...playResult(match, unitId, fair), proof: undefined }), 'game', play!.pointer, play!.aspect, play!.marks) : match;
}

function playResult(match: LiveMatchState, unitId: string, result: MinigameResult): LiveMatchState {
  const unit = match.units.find((u) => u.id === unitId);
  if (!unit?.alive || match.finished || match.roundPhase === 'ended') return match;
  const isDefuse = result.kind === 'DEFUSE_NINJA';
  if (isDefuse && (unit.side !== 'CT' || match.c4State !== 'planted')) return match;
  const enemies = match.units.filter((u) => u.alive && u.side !== unit.side);
  let next = applyScriptedKills(match, enemies.slice(0, result.kills).map((v) => ({
    killerId: unitId, victimId: v.id, headshot: result.kind === 'FLICK' && result.grade === 'HEADSHOT_PERFEITO',
  })));
  const [threat] = enemies.slice(result.kills);
  if (result.kind !== 'POP_FLASH' && !result.success && result.quality < 0.35 && threat) {
    next = applyScriptedKills(next, [{ killerId: threat.id, victimId: unitId }]);
  }
  if (isDefuse && result.success) next = { ...next, c4State: 'defused' };
  if (result.kind === 'POP_FLASH') {
    const pct = Math.round((result.quality - 0.5) * 24);
    next = { ...next, roundBonus: (next.roundBonus ?? 0) + (unit.side === match.userSide ? pct : -pct) };
  }
  if (result.feat) next = recordFeat(next, unitId, result.feat);
  return nudgeTilt(next, unitId, Math.round((result.quality - 0.4) * 30));
}

// ─── Clutch na mão do usuário ────────────────────────────────────────────────

/** Acima disso o mini-game vira rotina. */
export const MAX_CLUTCH_OFFERS = 4;

/**
 * Clutch do time do usuário que ainda pode ir para a mão dele: um por round, até MAX_CLUTCH_OFFERS por partida. Na
 * carreira solo quem manda são os momentos-chave, então aqui vem null.
 */
export function clutchOffer(match: LiveMatchState): { unitId: string; kind: MinigameKind } | null {
  const used = match.minigameRounds ?? [];
  const unitId = match.clutch?.unitId;
  if (match.solo || !unitId || used.length >= MAX_CLUTCH_OFFERS || used.includes(match.round)) return null;
  if (match.units.findIndex((u) => u.id === unitId) >= 5) return null;
  const kind = pickMinigame(match, unitId);
  return kind && { unitId, kind };
}

/** Marca o round como resolvido, jogando ou deixando com o time. */
export const closeClutchOffer = (match: LiveMatchState): LiveMatchState =>
  (match.minigameRounds?.includes(match.round) ? match
    : noted(match, { ...match, minigameRounds: [...(match.minigameRounds ?? []), match.round] }, 'skip'));

/** Desafio do clutch, com a mira e o pulso de quem ficou vivo. */
export function createClutchChallenge(
  match: LiveMatchState, offer: { unitId: string; kind: MinigameKind }, pointer: PointerKind,
): FlickChallenge | SprayChallenge | HoldChallenge | null {
  const unit = match.units.find((u) => u.id === offer.unitId);
  if (!unit) return null;
  const enemies = match.units.filter((u) => u.alive && u.side !== unit.side).length;
  const setup: MinigameSetup = {
    seed: `${match.id}-r${match.round}-${unit.id}`, pointer, skill: unit.skill,
    intensity: computeClutchHeartbeat(enemies, unit.hp, match.c4State === 'planted' ? match.c4TimerSec : null).intensity,
  };
  if (offer.kind === 'FLICK') return createFlickChallenge(setup, unit.weapon);
  if (offer.kind === 'SPRAY') return createSprayChallenge(setup, unit.weapon === 'M4A4' || unit.weapon === 'M4A1-S' ? unit.weapon : 'AK-47');
  return createHoldChallenge(setup, offer.kind);
}
