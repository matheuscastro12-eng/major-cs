// Regras da transmissão, sem three nem DOM: ponto de vista, replay, adrenalina, azarão, stickers e falas do caster.
import type { Climax } from '../climax.ts';
import { isMapPoint } from '../overtime.ts';
import type {
  HighlightClip, LiveMatchState, LiveUnit, ReplayFrame, RoundKill, WeaponId,
} from '../../types.ts';
import type { CasterCue, CasterHype } from '../../audio/soundEngine.ts';
import type { WeaponSticker } from './stickers.ts';

/** Câmera da tela. É estado da UI: o save continua com `cameraMode` tactical/broadcast. */
export type CameraView = 'GOTV_FPS' | 'BROADCAST' | 'TACTICAL' | 'FREE' | 'HERO';

export const CAMERA_VIEWS: { id: CameraView; label: string }[] = [
  { id: 'GOTV_FPS', label: '1ª pessoa' },
  { id: 'BROADCAST', label: 'Broadcast' },
  { id: 'TACTICAL', label: 'Tática' },
  { id: 'FREE', label: 'Livre' },
];

// ─── Ponto de vista ──────────────────────────────────────────────────────────

/** Teclas 1 a 9 e 0, na ordem de `units`. null = não é tecla de câmera. */
export function povIndexFromKey(key: string): number | null {
  if (!/^[0-9]$/.test(key)) return null;
  return key === '0' ? 9 : Number(key) - 1;
}

/** Vivo, e a câmera pode ir até ele. Contra gente ela só entra nos olhos do rival depois que o time inteiro caiu: aí já não ajuda ninguém. */
export const canWatch = ({ units, tape }: Pick<LiveMatchState, 'units' | 'tape'>, i: number): boolean =>
  Boolean(units[i]?.alive) && (!tape || i < 5 || (!units[i].unseen && !units.slice(0, 5).some((u) => u.alive)));

/** Quem a câmera mostra ao abrir: o jogador da carreira solo ou o melhor do time do usuário. */
export function defaultPov(m: LiveMatchState): string {
  const own = m.units.filter((u) => u.side === m.userSide);
  const pool = own.some((u) => u.alive) ? own.filter((u) => u.alive) : m.units.filter((u) => u.alive);
  const solo = pool.find((u) => u.id === m.solo?.playerId);
  return (solo ?? [...(pool.length ? pool : m.units)].sort((a, b) => b.skill - a.skill)[0]).id;
}

/** Depois da morte: companheiro vivo com mais abates, depois quem o matou, depois qualquer vivo. */
export function nextPov(m: LiveMatchState, deadId: string): string | null {
  const dead = m.units.find((u) => u.id === deadId);
  const alive = m.units.filter((u, i) => canWatch(m, i) && u.id !== deadId);
  if (!alive.length) return null;
  const mates = alive.filter((u) => u.side === dead?.side).sort((a, b) => b.kills - a.kills);
  const killer = m.roundKills?.find((k) => k.victimId === deadId)?.killerId;
  return (mates[0] ?? alive.find((u) => u.id === killer) ?? alive[0]).id;
}

/** Próximo vivo na ordem da tela, para os botões anterior e próximo. */
export function stepPov(units: readonly Pick<LiveUnit, 'id' | 'alive'>[], currentId: string | null, step: 1 | -1): string | null {
  const start = Math.max(0, units.findIndex((u) => u.id === currentId));
  for (let i = 1; i <= units.length; i++) {
    const u = units[(start + i * step + units.length * 2) % units.length];
    if (u.alive) return u.id;
  }
  return null;
}

/** Balas no pente. A cena conta os tiros que mostra e recarrega sozinha. */
export const MAGAZINE: Record<WeaponId, number> = {
  'AK-47': 30, M4A4: 30, 'M4A1-S': 20, AWP: 5, 'SSG 08': 10, 'Desert Eagle': 7, 'Glock-18': 20, 'USP-S': 12, MP9: 30, FAMAS: 25, Galil: 35,
};

/** Munição de reserva no começo do round. */
export const RESERVE: Record<WeaponId, number> = {
  'AK-47': 90, M4A4: 90, 'M4A1-S': 80, AWP: 30, 'SSG 08': 90, 'Desert Eagle': 35, 'Glock-18': 120, 'USP-S': 24, MP9: 120, FAMAS: 90, Galil: 90,
};

export const bulletsLeft = (weapon: WeaponId, fired: number): number => Math.max(0, MAGAZINE[weapon] - fired);

// ─── Replay ──────────────────────────────────────────────────────────────────

/** O round atual, ou o que acabou de terminar, no formato dos melhores momentos. */
export function buildRoundClip(m: LiveMatchState): HighlightClip | null {
  const kills = m.roundKills ?? [];
  // Pula a caminhada: começa pouco antes do primeiro abate.
  const frames = (m.replayBuffer ?? []).filter((f) => f.t >= (kills[0]?.t ?? 0) - 6);
  if (frames.length < 2) return null;
  const count = new Map<string, number>();
  for (const k of kills) count.set(k.killerId, (count.get(k.killerId) ?? 0) + 1);
  const best = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const star = m.units.find((u) => u.id === best) ?? m.units[0];
  return {
    id: `${m.id}-round-${m.round}`, round: m.round, mapId: m.mapId, kind: '3K', label: `Round ${m.round}`,
    playerId: star.id, nick: star.nick, side: star.side, unitSides: m.units.map((u) => u.side), kills: kills.map((k) => ({ ...k })), frames, demo: m.sim?.log,
  };
}

/** A cena ainda mostra isto depois do último quadro de um clipe. */
export const REPLAY_TAIL_SECONDS = 1.1;
/** O replay da transmissão, em segundos de jogo em volta do lance, na metade da velocidade: uns cinco segundos de tela. */
const ENCORE = { before: 1.8, after: 0.9, rate: 0.5 };

/** O lance que decidiu o round, visto de fora e devagar. null sem o registro da engine: do corredor não sai um replay desses. */
export function buildClimaxClip(m: LiveMatchState, climax: Climax): HighlightClip | null {
  const demo = m.sim?.log;
  const star = m.units.find((u) => u.id === climax.unitId);
  const taken = m.replayBuffer ?? [];
  if (!demo?.frames || !star || !taken.length) return null;
  const known = m.highlights.find((h) => h.round === m.round && h.playerId === star.id);
  const from = Math.max(demo.times[0], climax.t - ENCORE.before);
  const kills = m.roundKills.filter((k) => k.t <= climax.t + 0.01);
  return {
    id: `${m.id}-lance-${m.round}`, round: m.round, mapId: m.mapId, kind: known?.kind ?? '3K', label: known?.label ?? `Round ${m.round}`,
    playerId: star.id, nick: star.nick, side: star.side, unitSides: m.units.map((u) => u.side),
    // O último da lista é o lance: a câmera põe os dois no quadro. No defuse ninguém cai.
    kills: climax.victimId ? kills.map((k) => ({ ...k })) : [],
    frames: [{ ...sampleReplay(taken, from), t: from }, { ...sampleReplay(taken, climax.t), t: Math.max(from + 0.1, climax.t + ENCORE.after - REPLAY_TAIL_SECONDS) }],
    demo, outside: true, rate: ENCORE.rate,
  };
}

/** Quadro interpolado no tempo t. Os quadros gravados têm um segundo entre si. */
export function sampleReplay(frames: readonly ReplayFrame[], t: number): ReplayFrame {
  if (t <= frames[0].t) return frames[0];
  let i = 1;
  while (i < frames.length - 1 && frames[i].t < t) i++;
  const a = frames[i - 1];
  const b = frames[i];
  if (!b || t >= b.t) return b ?? a;
  const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return {
    t,
    // A vida é a do quadro anterior: ninguém morre antes do tiro.
    units: a.units.map((p, n) => {
      const q = b.units[n];
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k, p[3]];
    }),
  };
}

/** Abates entre dois instantes, para disparar rastro e coice uma vez só. */
export function killsBetween(kills: readonly RoundKill[], from: number, to: number): RoundKill[] {
  return kills.filter((k) => k.t > from && k.t <= to);
}

type Shot = readonly [number, number];

/** Disparos que entraram na lista desde a última leitura. A engine acrescenta no fim e corta no começo; online a lista chega com pares novos, então a comparação é por valor. */
export function newTracers(previous: readonly Shot[], next: readonly Shot[]): Shot[] {
  for (let cut = 0; cut <= previous.length; cut++) {
    const kept = previous.slice(cut);
    if (kept.length <= next.length && kept.every(([a, b], i) => next[i][0] === a && next[i][1] === b)) return next.slice(kept.length);
  }
  return [...next];
}

// ─── Adrenalina e azarão ─────────────────────────────────────────────────────

/** 0..1 para a vinheta e o som do coração. Só bate para quem está no clutch. */
export function clutchIntensity(m: LiveMatchState, povId: string | null): number {
  const { clutch } = m;
  if (!clutch || clutch.unitId !== povId || m.roundPhase === 'ended' || m.finished) return 0;
  const unit = m.units.find((u) => u.id === clutch.unitId);
  if (!unit?.alive) return 0;
  const clock = m.c4State === 'planted' ? 1 - Math.min(1, m.c4TimerSec / 40) : 1 - Math.min(1, m.roundClockSec / 60);
  return Math.min(1, 0.4 + clutch.against * 0.08 + Math.max(0, clock) * 0.25 + (1 - unit.hp / 100) * 0.15);
}

/** Lado do time mais fraco que está virando o jogo, ou null. */
export function underdogComeback(m: LiveMatchState): 'USER' | 'OPPONENT' | null {
  const log = m.roundLog ?? [];
  if (log.length < 6) return null;
  const strength = (own: boolean) => {
    const units = m.units.filter((u) => (u.side === m.userSide) === own);
    return units.reduce((s, u) => s + u.skill, 0) / Math.max(1, units.length);
  };
  const gap = strength(true) - strength(false);
  if (Math.abs(gap) < 2) return null;
  const dog = gap < 0 ? 'USER' : 'OPPONENT';
  // Maior desvantagem que já teve, e onde está agora.
  let diff = 0;
  let worst = 0;
  for (const r of log) {
    diff += r.winner === dog ? 1 : -1;
    worst = Math.min(worst, diff);
  }
  const hot = log.slice(-4).filter((r) => r.winner === dog).length >= 3;
  return worst <= -3 && hot && diff - worst >= 3 ? dog : null;
}

// ─── Stickers ────────────────────────────────────────────────────────────────

export function defaultSticker(unit: Pick<LiveUnit, 'nick' | 'skill'>, clubColor: string, majorLabel: string): WeaponSticker {
  return { nick: unit.nick, clubColor, majorLabel, tier: unit.skill >= 88 ? 'GOLD' : unit.skill >= 78 ? 'HOLO' : 'PAPER' };
}

// ─── Caster ──────────────────────────────────────────────────────────────────

const WEAPON_CALL: Partial<Record<WeaponId, string>> = { AWP: 'de AWP', 'Desert Eagle': 'de Deagle', 'SSG 08': 'de Scout' };

/** Falas novas entre dois estados da partida. A engine já narra; aqui entram o peso de cada fala e o que ela não cobre. */
export function casterCuesBetween(prev: LiveMatchState, next: LiveMatchState, now: number): CasterCue[] {
  if (prev.id !== next.id) return [];
  const cues: CasterCue[] = [];
  const known = new Set((prev.liveComms ?? []).map((c) => c.id));
  const kills = next.roundKills ?? [];
  const streak = Math.max(0, ...next.units.map((u) => kills.filter((k) => k.killerId === u.id).length));
  const ended = next.roundLog.length > prev.roundLog.length;
  const clutchWon = ended && next.highlights?.[0]?.id !== prev.highlights?.[0]?.id && next.highlights?.[0]?.kind === 'CLUTCH';
  for (const c of [...(next.liveComms ?? [])].reverse()) {
    if (c.speaker !== 'CASTER' || known.has(c.id)) continue;
    // Sem abate ainda e com um round para fechar: é a chamada do map point.
    const point = !kills.length && isMapPoint(next.scoreTR, next.scoreCT);
    const hype: CasterHype = clutchWon || streak >= 5 ? 'LEGENDARY' : streak === 4 || next.clutch || point ? 'HIGH' : next.c4State === 'planted' || streak === 3 ? 'MID' : 'LOW';
    cues.push({ id: c.id, text: c.text, hype, at: now });
  }
  const say = (id: string, hype: CasterHype, text: string) => cues.push({ id: `${next.id}-${next.round}-${id}`, text, hype, at: now });
  const first = kills[0];
  if (first && !(prev.roundKills?.length && prev.round === next.round)) {
    const killer = next.units.find((u) => u.id === first.killerId)?.nick;
    const victim = next.units.find((u) => u.id === first.victimId)?.nick;
    if (killer && victim) say('first', 'MID', `${killer} abre o round em cima de ${victim}${WEAPON_CALL[first.weapon] ? `, ${WEAPON_CALL[first.weapon]}` : ''}.`);
  }
  if (next.c4State === 'defused' && prev.c4State !== 'defused') say('defuse', 'HIGH', next.c4TimerSec <= 5 ? 'Desarmou! Nos últimos segundos, a C4 está neutralizada!' : 'Desarmou! A C4 está neutralizada e o round é do CT.');
  if (next.c4State === 'exploded' && prev.c4State !== 'exploded') say('boom', 'HIGH', 'Não deu tempo! A C4 explode e o round é do TR.');
  const dog = underdogComeback(next);
  if (dog && ended && !underdogComeback(prev)) say('underdog', 'LEGENDARY', 'O azarão está virando o jogo! Ninguém esperava por isso!');
  if (next.finished && !prev.finished) say('final', 'LEGENDARY', 'Acabou! Que partida, senhoras e senhores!');
  return cues;
}
