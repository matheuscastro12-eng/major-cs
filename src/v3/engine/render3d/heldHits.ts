// A simulação decide o dano antes de a bala chegar na tela. Enquanto ela não chega, painel, som e corpo mostram o instante anterior.
import type { LiveMatchState } from '../../types.ts';
import { newTracers } from './broadcast.ts';

export interface HeldHit {
  victimId: string;
  shooterId: string;
  kill: boolean;
  /** Vida da vítima depois do tiro. */
  hp: number;
  /** Relógio do round na simulação. */
  at: number;
  /** A partida logo antes do tiro. */
  before: LiveMatchState;
}

/** Segundos de simulação, em 1x, até desistir de uma bala que a cena nunca confirmou. */
const GIVE_UP_SECONDS = 2.4;

/** Tiros novos entre dois estados. `hit` acompanha o que acertou: um por vítima. */
export function shotsBetween(prev: LiveMatchState | null, next: LiveMatchState): { shooter: number; target: number; hit: HeldHit | null }[] {
  if (!prev || prev.round !== next.round || prev.activeTracers === next.activeTracers) return [];
  const shots = newTracers(prev.activeTracers, next.activeTracers).map(([shooter, target]) => ({ shooter, target, hit: null as HeldHit | null }));
  next.units.forEach((unit, i) => {
    const was = prev.units[i];
    if (!was?.alive || was.id !== unit.id || unit.hp >= was.hp) return;
    const kill = !unit.alive;
    const killer = kill ? next.roundKills.find((k) => k.victimId === unit.id)?.killerId : undefined;
    const shot = shots.findLast((s) => s.target === i && (!kill || next.units[s.shooter]?.id === killer));
    // Fogo, granada e C4 não têm bala para esperar.
    if (shot) shot.hit = { victimId: unit.id, shooterId: next.units[shot.shooter].id, kill, hp: Math.max(0, unit.hp), at: next.roundElapsedSec, before: prev };
  });
  return shots;
}

/** Tira da lista o que esta bala resolveu. */
export const releaseHit = (held: readonly HeldHit[], victimId: string, hp: number): readonly HeldHit[] => held.filter((h) => h.victimId !== victimId || h.hp < hp);

/** A lista depois de um passo da simulação. Devolve a mesma quando nada muda. */
export function stepHeld(held: readonly HeldHit[], prev: LiveMatchState, next: LiveMatchState): readonly HeldHit[] {
  const kept = held.filter((h) => h.before.round === next.round && next.roundElapsedSec - h.at < GIVE_UP_SECONDS * next.speed);
  const fresh = shotsBetween(prev, next).flatMap((s) => s.hit ?? []);
  return kept.length === held.length && !fresh.length ? held : [...kept, ...fresh];
}

/** A partida como a tela deve mostrar: sem o dano e sem as mortes cuja bala ainda está no ar. */
export function holdHits(m: LiveMatchState, held: readonly HeldHit[]): LiveMatchState {
  if (!held.length) return m;
  // O tiro que fechou o round segura também placar, dinheiro e fim de jogo.
  const last = m.roundPhase === 'ended' ? held.find((h) => h.before.roundPhase !== 'ended') : undefined;
  const base = last ? { ...last.before, paused: m.paused, speed: m.speed } : m;
  const kills = held.filter((h) => h.kill);
  const gone = new Set(kills.map((h) => h.victimId));
  const nicks = new Set(m.units.filter((u) => gone.has(u.id)).map((u) => u.nick));
  const units = base.units.map((u) => {
    // O mais antigo guarda a vida que a tela ainda mostra.
    const first = held.find((h) => h.victimId === u.id);
    // Quem já está de pé em `base` não teve morte nem abate contados.
    const counted = kills.filter((h) => h.shooterId === u.id && !base.units.find((v) => v.id === h.victimId)?.alive).length;
    if (!first && !counted) return u;
    const dead = gone.has(u.id) && !u.alive;
    const hp = first && (u.alive || dead) ? first.before.units.find((v) => v.id === u.id)?.hp ?? u.hp : u.hp;
    return { ...u, hp, alive: u.alive || dead, kills: u.kills - counted, deaths: u.deaths - (dead ? 1 : 0) };
  });
  if (!kills.length) return { ...base, units };
  return {
    ...base, units, clutch: kills[0].before.clutch,
    roundKills: base.roundKills.filter((k) => !gone.has(k.victimId)),
    killFeed: base.killFeed.filter((k) => k.round !== m.round || !nicks.has(k.victim)),
  };
}
