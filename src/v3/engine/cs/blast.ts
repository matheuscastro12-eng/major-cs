// A explosão da C4 e a distância que salva dela. O dano saiu das 37 vezes em que ela acertou alguém nas demos do Major e
// da série NAVI x FURIA: no aberto mata até uns 26 m, a 33 tira perto de 40, e a parede no caminho deixa passar um quinto.
import type { MapMeta } from '../../types.ts';
import type { Bot, Sim, Stage } from './state.ts';
import * as exact from '../exact.ts';

/** Dano em cima dela, em quem tem colete, e o alcance da queda em metros. */
const CORE = 500;
const REACH_M = 21;
/** O que passa quando há parede entre ela e ele. */
const COVERED = 0.2;
const BARE = 1.5;
/** Altura do peito de quem está de pé e da carga no chão, em metros. */
const CHEST_M = 1.2;
const CHARGE_M = 0.4;
/** Abaixo disto ela só treme a tela. */
const FAINT = 3;

const falloff = (metres: number): number => CORE * exact.exp(-(exact.pow(metres / REACH_M, 2)));

/** Quanto a explosão tira deste jogador onde ele está. */
export function blastDamage({ world: w }: Stage, bomb: { x: number; y: number; z: number }, b: Pick<Bot, 'x' | 'y' | 'z' | 'armor'>): number {
  const open = w.clear(bomb.x, bomb.y + CHARGE_M, bomb.z, b.x, b.y + CHEST_M, b.z);
  const hurt = falloff(exact.hypot(b.x - bomb.x, b.y - bomb.y, b.z - bomb.z)) * (open ? 1 : COVERED) * (b.armor === 'none' ? BARE : 1);
  return hurt < FAINT ? 0 : Math.round(hurt);
}

/** Longe assim, nem no aberto ela mata quem está inteiro. É onde os profissionais param. */
export const CLEAR_M = 34;
/** Quem está por um fio precisa de mais chão. */
const WEAK_HP = 50;
const WEAK_M = 42;
const clearOf = (b: Bot): number => (b.hp < WEAK_HP ? WEAK_M : CLEAR_M);

/** O callout mais perto, a pé, em que a explosão não mata, e os metros até lá. null para quem já está longe o bastante. */
export function refugeOf({ world: w }: Stage, s: Sim, meta: Pick<MapMeta, 'landmarks'>, b: Bot): { name: string; metres: number } | null {
  const { bomb } = s;
  if (!bomb) return null;
  const from = (p: { x: number; y: number; z: number }) => exact.hypot(p.x - bomb.x, p.y - bomb.y, p.z - bomb.z);
  const far = clearOf(b);
  if (from(b) >= far) return null;
  let best: { name: string; metres: number } | null = null;
  for (const name of Object.keys(meta.landmarks)) {
    const cell = w.anchor(name);
    // O posto fica em volta do callout: a folga cobre o lado de cá dele.
    if (from(w.at(cell)) < far + 3) continue;
    const metres = w.distance(w.field(cell), b.cell);
    if (Number.isFinite(metres) && (!best || metres < best.metres)) best = { name, metres };
  }
  return best;
}
