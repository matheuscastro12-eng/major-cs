// Ver, mirar e atirar. O duelo não é sorteado: sai de quem viu primeiro, de quanto a mão erra e de onde a bala passa.
import type { DemoEvent } from './demo.ts';
import { speedOf } from './body.ts';
import { blastTag, bodyHit, climbAt, covered, damageOf, eyeHeight, GUNS, HEAD, headHeight, holdDown, punchOf, reach, spreadOf } from './guns.ts';
import { turn } from './ground.ts';
import { between, gauss, lasting, roll, topSpeed } from './state.ts';
import type { Bot, Report, Sim, Stage } from './state.ts';
import * as exact from '../exact.ts';

/** Números da mão e do olho com habilidade 85. Medidos no banco de duelo (ENGINE/tools/duel.ts) contra as demos. */
export const HANDS_85 = {
  /** Segundos para notar quem aparece no centro da tela. */
  notice: 0.115,
  /** Erro da mira parada, em radianos. */
  error: 0.0075,
  /** Quanto o erro cresce por radiano por segundo que o alvo cruza a tela. */
  track: 0.05,
  /** Erro a mais logo que a mira chega, e em quanto tempo ele some. */
  rough: 2,
  settle: 0.22,
  /** Rapidez do braço, em 1/s. */
  snap: 21,
  /** Parte do recuo compensada, e quanto ela varia de rajada para rajada. */
  pull: 0.985,
  wobble: 0.03,
  /** Quanto do erro que a arma soma a cada bala chega no alvo, e quanto a mira escapa de lado por bala da terceira em diante. */
  grip: 1,
  stray: 0.0013,
  /** Chance de a rajada procurar a cabeça, e a altura acima do peito quando não procura. */
  high: 0.34,
  chest: 0.12,
  /** Balas em que ela continua na cabeça antes de descer para o peito. */
  headed: 3,
  /** Metros entre a mira e o alvo em que ele já aperta: metade solta a primeira bala com a mira ainda chegando. */
  early: 0.4,
  wild: 0.8,
  /** Segundos andando entre uma rajada e a outra. */
  rest: 0.55,
  /** De pistola só a cabeça resolve. */
  pistolHigh: 0.88,
};
/** Pontos de habilidade que dobram o erro da mão, e os que dobram o tempo de reação. */
const ERROR_HALF = 26;
const REACT_HALF = 70;

const errorScale = (skill: number): number => exact.pow(2, (85 - skill) / ERROR_HALF);
const reactScale = (skill: number): number => exact.pow(2, (85 - skill) / REACT_HALF);

/** Campo de visão: metade de 106°, e com a luneta. */
const FOV = exact.cos(0.925);
const SCOPE_FOV = exact.cos(0.42);
/** Passo correndo é ouvido até aqui, em metros. */
const STEP_HEARD = 26;
const SHOT_HEARD = 62;

// ─── Ver ─────────────────────────────────────────────────────────────────────

export const SMOKE_R = 3.7;
/** Metros de fumaça que já escondem alguém. */
const THICK = 1.3;

export function smokeRadius(born: number, ends: number, t: number): number {
  return SMOKE_R * Math.min(1, Math.max(0, (t - born) / 0.7), Math.max(0, (ends - t) / 1.6));
}

/** Na beirada ainda se vê o vulto: a partir disto de fumaça na linha, o abate conta como feito por dentro dela. */
const THIN = 0.3;

/** Há fumaça demais entre os dois pontos. */
export function smoked(s: Sim, ax: number, ay: number, az: number, bx: number, by: number, bz: number, most = THICK): boolean {
  if (!s.smokes.length) return false;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
  let inside = 0;
  for (const c of s.smokes) {
    const r = smokeRadius(c.born, c.ends, s.t);
    const cx = c.x - ax, cy = c.y + 1.4 - ay, cz = c.z - az;
    const along = (cx * dx + cy * dy + cz * dz) / len;
    const off = cx * cx + cy * cy + cz * cz - along * along;
    if (off >= r * r) continue;
    const half = Math.sqrt(r * r - off);
    inside += Math.max(0, Math.min(len, along + half) - Math.max(0, along - half));
    if (inside > most) return true;
  }
  return false;
}

/** O que `b` enxerga de `e`: 1 cabeça, 2 peito, 4 e 8 os ombros. */
function partsOf(st: Stage, s: Sim, b: Bot, e: Bot, d: number): number {
  const w = st.world;
  const ey = b.y + eyeHeight(b.low);
  const hy = e.y + headHeight(e.low);
  const cy = e.y + 1.2 - 0.36 * e.low;
  let parts = 0;
  if (w.clear(b.x, ey, b.z, e.x, hy, e.z)) parts = 1;
  if (w.clear(b.x, ey, b.z, e.x, cy, e.z)) parts |= 2;
  if (!parts) {
    // Só o ombro para fora da quina.
    const px = ((e.z - b.z) / (d || 1)) * 0.2;
    const pz = (-(e.x - b.x) / (d || 1)) * 0.2;
    if (w.clear(b.x, ey, b.z, e.x + px, cy + 0.15, e.z + pz)) parts = 4;
    else if (w.clear(b.x, ey, b.z, e.x - px, cy + 0.15, e.z - pz)) parts = 8;
  }
  return parts && smoked(s, b.x, ey, b.z, e.x, hy, e.z) ? 0 : parts;
}

/** Olha em volta: acumula atenção em cada inimigo à vista e conta ao time o que já reconheceu. */
export function sense(st: Stage, s: Sim, b: Bot, dt: number): void {
  const w = st.world;
  const blind = s.t < b.blind;
  const [fx, fz] = [exact.sin(b.yaw), exact.cos(b.yaw)];
  const edge = b.scoped ? SCOPE_FOV : FOV;
  const know = s.know[b.side];
  const base = HANDS_85.notice * reactScale(b.skill);
  for (const e of s.bots) {
    if (e.side === b.side) continue;
    const j = e.i;
    if (!e.alive) {
      b.vis[j] = b.notice[j] = 0;
      continue;
    }
    const dx = e.x - b.x, dz = e.z - b.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    let parts = 0;
    if (!blind && d < 90) {
      const front = d < 0.7 ? 1 : (dx * fx + dz * fz) / d;
      if (front > edge && (w.maySee(b.cell, e.cell) || d < 3)) parts = partsOf(st, s, b, e, d);
      if (parts) {
        const off = exact.acos(Math.min(1, front));
        const last = know[j];
        // Quem se espera ali é notado antes; no canto do olho, longe ou só com o ombro de fora, depois.
        const expected = last && s.t - last.t < 5 ? 0.6 : b.mode === 'hold' && off < 0.2 ? 0.75 : 1;
        const time = base * expected * (1 + off * 2.6) * (1 + Math.max(0, d - 12) / 45) * (parts > 3 ? 1.5 : 1) * (s.t < b.blind + 1 ? 2 : 1);
        const before = b.notice[j];
        b.notice[j] = Math.min(1, before + dt / time);
        if (before < 1 && b.notice[j] >= 1) b.since[j] = s.t;
        if (b.notice[j] >= 1) know[j] = { x: e.x, y: e.y, z: e.z, cell: e.cell, t: s.t, seen: true };
      }
    }
    if (!parts) {
      b.notice[j] = Math.max(0, b.notice[j] - dt * 0.7);
      if (d < STEP_HEARD && !e.hop && e.vx * e.vx + e.vz * e.vz > 13) hear(s, b, e, 1 + d * 0.09);
    }
    b.vis[j] = parts;
  }
}

/** Ouviu alguém: o time fica sabendo mais ou menos onde. */
export function hear(s: Sim, b: Bot, e: Bot, blur: number): void {
  const last = s.know[b.side][e.i];
  if (last && s.t - last.t < (last.seen ? 1.2 : 0.6)) return;
  // O erro sai da posição, sem gastar o sorteio da partida.
  const a = (e.x * 7.3 + e.z * 3.1 + s.t) % (2 * Math.PI);
  s.know[b.side][e.i] = { x: e.x + exact.sin(a) * blur, y: e.y, z: e.z + exact.cos(a) * blur, cell: e.cell, t: s.t, seen: false };
}

/** Escolhe em quem atirar entre os que já reconheceu e ainda vê. */
export function pickFoe(s: Sim, b: Bot): void {
  // Acabou o round: baixa a arma, depois das balas que já vinham saindo.
  if (s.over && b.spill <= 0) { b.foe = -1; return; }
  let best = -1;
  let least = Infinity;
  for (const e of s.bots) {
    if (!b.vis[e.i] || b.notice[e.i] < 1 || !e.alive) continue;
    const [dx, dz] = [e.x - b.x, e.z - b.z];
    const score = Math.abs(turn(exact.atan2(dx, dz) - b.yaw)) + exact.hypot(dx, dz) * 0.012
      - (e.i === b.foe ? 0.4 : 0) - (e.i === b.hurtBy && s.t - b.hurtAt < 1 ? 0.35 : 0);
    if (score < least) [least, best] = [score, e.i];
  }
  if (best >= 0) {
    if (best !== b.foe) {
      // Derrubou um e já vê outro: a mira muda de alvo e o dedo não solta.
      const running = b.spill > 0 && b.shots > 0;
      b.foe = best;
      b.burst = running ? b.shots + 2 + Math.floor(roll(s) * 5) : 0;
      if (!running) b.shots = 0;
      b.spill = 0;
      b.until = s.t;
    }
    b.foeSeen = s.t;
  } else if (b.foe >= 0 && (s.bots[b.foe].alive ? s.t - b.foeSeen > 0.45 : b.spill <= 0)) b.foe = -1;
}

// ─── Mirar ───────────────────────────────────────────────────────────────────

/** Altura do corpo do alvo que a mira procura. */
function aimHeight(b: Bot, e: Bot): number {
  const parts = b.vis[e.i];
  const gun = GUNS[b.gun];
  const chest = 1.24 - 0.36 * e.low;
  const head = headHeight(e.low);
  if (gun.kind === 'sniper') return parts & 2 ? chest : head - 0.05;
  if (parts > 3) return chest + 0.15;
  if (!(parts & 2)) return head;
  // Depois de alguns tiros o recuo manda, e a mira desce para o peito.
  return b.high && b.shots < HANDS_85.headed ? head - 0.02 : chest + HANDS_85.chest;
}

/** Leva a mira até o alvo ou até o ponto que está olhando. */
export function steer(s: Sim, b: Bot, dt: number): void {
  const eye = b.y + eyeHeight(b.low);
  let yaw: number;
  let pitch: number;
  // O recuo se puxa de cor, junto com cada bala, e não atrás dela: por fora da mola que persegue o alvo.
  const climb = b.foe >= 0 ? climbAt(GUNS[b.gun], b.shots) * b.pull : b.blindfire ? climbAt(GUNS[b.gun], b.shots) * HANDS_85.pull : 0;
  const was = b.comp;
  b.comp = holdDown(b.comp, climb, dt);
  // Fora do duelo a cabeça também dá o tranco e congela: 90° em um quarto de segundo.
  let snap = 24;
  if (b.foe >= 0 && b.mode !== 'toss') {
    const e = s.bots[b.foe];
    const [dx, dz] = [e.x - b.x, e.z - b.z];
    const d = Math.max(0.5, Math.sqrt(dx * dx + dz * dz));
    // Quanto o alvo cruza a tela, somando os dois movimentos.
    const cross = Math.abs((e.vx - b.vx) * dz - (e.vz - b.vz) * dx) / (d * d);
    const fresh = exact.exp(-(s.t - b.since[e.i]) / HANDS_85.settle);
    const sigma = errorScale(b.skill) * (HANDS_85.error * (1 + HANDS_85.rough * fresh) + HANDS_85.track * Math.min(1.5, cross));
    const keep = exact.exp(-dt / 0.14);
    const fuel = sigma * Math.sqrt(1 - keep * keep);
    b.errYaw = b.errYaw * keep + fuel * gauss(s);
    b.errPitch = b.errPitch * keep + fuel * 0.8 * gauss(s);
    yaw = exact.atan2(dx, dz) + b.errYaw;
    pitch = exact.atan2(e.y + (e.alive ? aimHeight(b, e) : FALLEN) - eye, d) + b.errPitch;
    snap = HANDS_85.snap / reactScale(b.skill);
  } else {
    const [dx, dz] = [b.lookX - b.x, b.lookZ - b.z];
    yaw = exact.atan2(dx, dz);
    pitch = exact.atan2(b.lookY - eye, Math.max(1.5, exact.hypot(dx, dz)));
    b.errYaw *= 0.9;
    b.errPitch *= 0.9;
    if (b.mode === 'toss') snap = 16;
  }
  // Mola criticamente amortecida, resolvida exata: chega sem balançar.
  const decay = exact.exp(-snap * dt);
  const x = turn(b.yaw - yaw);
  const kx = (b.yawRate + snap * x) * dt;
  b.yaw = turn(yaw + (x + kx) * decay);
  b.yawRate = (b.yawRate - snap * kx) * decay;
  const y = b.pitch + was - pitch;
  const ky = (b.pitchRate + snap * y) * dt;
  b.pitch = Math.max(-1.45, Math.min(1.45, pitch + (y + ky) * decay - b.comp));
  b.pitchRate = (b.pitchRate - snap * ky) * decay;
}

// ─── Atirar ──────────────────────────────────────────────────────────────────

export interface Shot { t: number; by: number; yaw: number; pitch: number }

/**
 * O rifle nos duelos do Major (1 217 rajadas que acertaram, nove mapas): metade passa de seis balas, de perto ou de longe, e uma em
 * cinco fica em até três. No meio da rajada quase metade agacha.
 */
const SPRAY = 8;
const SPRAY_SPREAD = 0.6;
/** De longe, esta parte é só um toque. */
const TAP = 0.28;
const TAP_M = 20;
const SPRAY_DOWN = 0.42;
/** Balas que ainda saem com o alvo já no chão: a mão demora a saber. Uma em oito para na hora. */
const SPILL = 3;
const SPILL_SPREAD = 0.45;
/** Altura em que a mira fica quando o alvo cai. */
const FALLEN = 1.05;
/** Quase metade aperta antes de terminar de frear, e a primeira bala sai torta. */
const EAGER = 0.45;

const spray = (s: Sim, d: number): number =>
  (d > TAP_M && roll(s) < TAP ? 1 + Math.floor(roll(s) * 3) : Math.max(2, Math.min(30, Math.round(lasting(s, SPRAY, SPRAY_SPREAD)))));

/** Tamanho da rajada pela arma e pela distância, como nas demos. */
export function planBurst(s: Sim, b: Bot, d: number): void {
  const { kind } = GUNS[b.gun];
  const crouches = kind === 'rifle' ? 0.07 : kind === 'pistol' ? 0.08 : kind === 'smg' ? 0.1 : 0.12;
  b.crouch = b.low > 0.5 || roll(s) < crouches;
  const [lo, hi] = kind === 'sniper' ? [1, 1]
    : kind === 'pistol' ? (d < 9 ? [3, 9] : [1, 4])
      : d < 12 ? [8, 24] : [4, 9];
  b.burst = kind === 'rifle' ? spray(s, d) : Math.round(lo + (hi - lo) * roll(s));
  b.haste = kind === 'rifle' ? (d < 4 ? 1 : roll(s) < EAGER ? between(s, 0.34, d < 16 ? 0.85 : 0.6) : 0.33) : 1;
  b.early = kind === 'rifle' ? Math.min(1.2, Math.max(0.1, lasting(s, HANDS_85.early, HANDS_85.wild))) : 0;
  b.high = roll(s) < (kind === 'pistol' ? HANDS_85.pistolHigh : HANDS_85.high) + (b.skill - 85) * 0.006 + b.tapper;
  b.pull = Math.min(1.04, HANDS_85.pull + (b.skill - 85) * 0.002 + gauss(s) * HANDS_85.wobble * errorScale(b.skill));
  b.drift = 0;
}

/** Segundos com o alvo na tela até a pressa vencer o capricho: daí em diante ele freia e aceita uma mira pior a cada instante. */
const PATIENT_SEC = 0.3;
const HURRY_M = 1.6;
const HURRY_MOST_M = 0.75;
/** Há quanto tempo, além da paciência, este alvo está inteiro na frente dele sem levar tiro. */
export const hurry = (s: Sim, b: Bot): number => (b.foe < 0 || !b.vis[b.foe] ? 0 : Math.max(0, s.t - Math.max(b.since[b.foe], b.ready, b.until, b.nextShot) - PATIENT_SEC));

/** Aperta o gatilho se a mira está em cima e a arma deixa. Cada tiro leva a própria hora dentro do passo. */
export function trigger(s: Sim, b: Bot, dt: number, out: Shot[]): void {
  const gun = GUNS[b.gun];
  if (b.heat > 1e-5) b.heat *= exact.pow(10, -dt / gun.recover);
  if (b.shots && s.t - (b.nextShot - gun.cycle) > 0.28 + (gun.kind === 'pistol' ? 0.1 : 0)) b.shots = 0;
  if ((s.over && b.spill <= 0) || b.mode === 'toss' || b.mode === 'bomb' || b.hand !== 'gun' || b.reloading || s.t < b.ready || b.ammo <= 0 || s.t < b.blind) return;
  if (b.foe < 0) {
    // Às cegas: na fumaça, ou na quina em que ele acabou de sumir. Basta estar parado e apontado para lá.
    if (!b.blindfire || exact.hypot(b.vx, b.vz) > gun.top * 0.33 || b.hop) return;
    if (Math.abs(turn(b.yaw - exact.atan2(b.lookX - b.x, b.lookZ - b.z))) < 0.05) b.blindfire -= fire(s, b, dt, out, b.blindfire);
    return;
  }
  const e = s.bots[b.foe];
  if (!e.alive) {
    if (b.spill > 0) b.spill -= fire(s, b, dt, out, b.spill);
    return;
  }
  if (s.t < b.until || !b.burst) return;
  if (!b.vis[e.i] && s.t - b.foeSeen > 0.18) return;
  const [dx, dz] = [e.x - b.x, e.z - b.z];
  const d = Math.max(0.5, exact.hypot(dx, dz));
  const speed = exact.hypot(b.vx, b.vz);
  const pace = speed / gun.top;
  // Rifle e AWP esperam o freio; pistola e submetralhadora atiram andando.
  const limit = gun.kind === 'rifle' ? (b.shots ? 1 : b.haste) : gun.kind === 'sniper' ? (d < 5 ? 0.6 : 0.3) : gun.kind === 'pistol' ? (d < 12 ? 1 : 0.62) : 1;
  if (pace > limit || b.hop) return;
  if (gun.scope && !b.scoped && d > 6) return;
  const offYaw = turn(b.yaw - exact.atan2(dx, dz));
  const offPitch = b.pitch + b.comp - exact.atan2(e.y + aimHeight(b, e) - b.y - eyeHeight(b.low), d);
  const off = exact.hypot(offYaw, offPitch);
  // No primeiro tiro ele espera a mira assentar; no meio da rajada segue atirando.
  const base = b.shots ? 0.5 : gun.kind === 'rifle' ? b.early : gun.kind === 'sniper' ? 0.13 : d > 14 ? 0.15 : 0.21;
  const size = Math.max(base, Math.min(HURRY_MOST_M, base + hurry(s, b) * HURRY_M * (gun.kind === 'sniper' ? 0.4 : 1)));
  if (off > Math.max(0.011, size / d)) return;
  const before = b.shots;
  if (fire(s, b, dt, out, b.burst - b.shots) && before < 2 && b.shots > 1 && gun.kind === 'rifle' && b.burst > 3 && !b.crouch && roll(s) < SPRAY_DOWN) b.crouch = true;
}

/** Solta os tiros que cabem neste passo, até `most`. O primeiro sai em algum ponto dele; os outros, na cadência da arma. */
function fire(s: Sim, b: Bot, dt: number, out: Shot[], most: number): number {
  const gun = GUNS[b.gun];
  const speed = exact.hypot(b.vx, b.vz);
  let left = most;
  let at = Math.max(b.nextShot, s.t - (b.shots ? dt : dt * roll(s)));
  while (at < s.t && b.ammo > 0 && left > 0) {
    left--;
    const cone = spreadOf(gun, speed, b.low, b.scoped, b.heat) * roll(s);
    const around = roll(s) * 2 * Math.PI;
    if (b.shots > 2) b.drift += gauss(s) * HANDS_85.stray * gun.climb * errorScale(b.skill);
    out.push({
      t: at, by: b.i,
      yaw: b.yaw + b.drift + exact.cos(around) * cone,
      pitch: b.pitch + climbAt(gun, b.shots) + exact.sin(around) * cone,
    });
    b.heat += gun.kick * HANDS_85.grip;
    b.shots++;
    b.ammo--;
    b.nextShot = at + gun.cycle * (gun.kind === 'pistol' ? between(s, 0.95, 1.35) : 1);
    at = b.nextShot;
  }
  return most - left;
}

/** Resolve os tiros do passo na ordem em que saíram: quem morre primeiro não atira depois. */
export function resolve(st: Stage, s: Sim, shots: Shot[], report: Report): void {
  if (shots.length > 1) shots.sort((a, b) => a.t - b.t || a.by - b.by);
  const w = st.world;
  for (const shot of shots) {
    const b = s.bots[shot.by];
    if (!b.alive) continue;
    const gun = GUNS[b.gun];
    const [ox, oy, oz] = [b.x, b.y + eyeHeight(b.low), b.z];
    const flat = exact.cos(shot.pitch);
    const [dx, dy, dz] = [exact.sin(shot.yaw) * flat, exact.sin(shot.pitch), exact.cos(shot.yaw) * flat];
    let far = 110;
    let hit: Bot | null = null;
    let part = -1;
    for (const e of s.bots) {
      if (!e.alive || e === b) continue;
      const p = bodyHit(ox, oy, oz, dx, dy, dz, e.x, e.y, e.z, e.low);
      if (p < 0 || reach.t >= far) continue;
      [far, hit, part] = [reach.t, e, p];
    }
    const wall = hit && w.clear(ox, oy, oz, ox + dx * far, oy + dy * far, oz + dz * far) ? false : true;
    // O companheiro na frente segura a bala, sem fogo amigo.
    const raw = wall || !hit || hit.side === b.side ? 0 : damageOf(gun, part, far, hit.armor);
    if (s.log) {
      const t = wall ? w.hit(ox, oy, oz, ox + dx * 110, oy + dy * 110, oz + dz * 110) : null;
      const n = t === null ? null : w.normal(ox, oy, oz);
      note(s, {
        k: 'shot', t: shot.t, by: b.i, gun: b.gun, x: ox, y: oy, z: oz, dx, dy, dz, d: wall ? (t ?? 1) * 110 : far,
        to: wall ? -1 : hit!.i, part: wall ? -1 : part, damage: raw && taken(hit!, raw), plate: !!raw && covered(part, hit!.armor), nx: n?.x ?? 0, ny: n?.y ?? 0, nz: n?.z ?? 0,
      });
    }
    report.shot(b.i, wall ? b.foe : hit!.i);
    for (const e of s.bots) if (e.alive && e.side !== b.side && exact.hypot(e.x - b.x, e.z - b.z) < SHOT_HEARD) hear(s, e, b, 1.5);
    if (raw) hurt(s, hit!, b, raw, part, dx, dz, report);
    if (raw && !hit!.alive && hit!.i === b.foe && gun.kind !== 'sniper') b.spill = roll(s) < 0.12 ? 0 : Math.min(b.ammo, Math.max(1, Math.round(lasting(s, gun.kind === 'pistol' ? 1 : SPILL, SPILL_SPREAD))));
  }
}

/** O dano que tira vida: inteiro, pelo menos 1, no máximo o que resta. */
const taken = (e: Bot, raw: number): number => Math.min(e.hp, Math.max(1, Math.floor(raw)));

/** Dano de bala, granada ou fogo. `part` -1 é o que não tem pontaria; sem direção, é fogo. */
export function hurt(s: Sim, e: Bot, by: Bot, raw: number, part: number, dx: number, dz: number, report: Report): void {
  const damage = taken(e, raw);
  e.hp -= damage;
  report.damage(by.i, e.i, damage);
  s.hurts.push({ to: e.i, by: by.i, damage, flash: false, t: s.t });
  note(s, { k: 'hurt', t: s.t, by: by.i, to: e.i, damage, part, dx, dz });
  // Vale também para quem cai: os companheiros sabem quando e de quem.
  e.hurtAt = s.t;
  e.hurtBy = by.i;
  if (e.hp > 0) {
    if (part >= 0 || dx || dz) stagger(e, part >= 0 ? GUNS[by.gun].tag : blastTag(damage));
    if (part >= 0) {
      // Metade do soco aparece na hora; a mão ainda leva a outra metade antes de voltar.
      const punch = punchOf(part, e.armor) / 2;
      e.pitch = Math.min(1.45, e.pitch + punch);
      e.errPitch += punch;
      e.notice[by.i] = Math.max(e.notice[by.i], 0.7);
      hear(s, e, by, 1);
    }
    return;
  }
  e.alive = false;
  e.vx = e.vz = 0;
  e.foe = -1;
  let assist = -1;
  let most = 40;
  let flash = false;
  for (const h of s.hurts) {
    if (h.to !== e.i || h.by === by.i || s.bots[h.by].side === e.side) continue;
    if (h.flash) { if (s.t - h.t < 2.5 && assist < 0) { assist = h.by; flash = true; } continue; }
    const sum = s.hurts.reduce((a, o) => a + (o.to === e.i && o.by === h.by && !o.flash ? o.damage : 0), 0);
    if (sum > most) [most, assist, flash] = [sum, h.by, false];
  }
  dropC4(s, e);
  note(s, { k: 'kill', t: s.t, by: by.i, to: e.i, gun: by.gun, headshot: part === HEAD, dx, dz });
  const nade = part >= 0 ? undefined : dx || dz ? 'he' as const : 'molotov' as const;
  const through = !nade && smoked(s, by.x, by.y + 1.6, by.z, e.x, e.y + 1.4, e.z, THIN);
  report.kill(by.i, e.i, part === HEAD, through, assist, flash, nade);
}

/** A bala prende o corpo: a velocidade cai na hora, e quem corria para o abrigo não chega. */
function stagger(e: Bot, tag: number): void {
  e.brake = Math.max(e.brake, tag);
  const [speed, most] = [speedOf(e), topSpeed(e) * (1 - e.brake)];
  if (e.hop || speed <= most) return;
  e.vx *= most / speed;
  e.vz *= most / speed;
}

/** Quem morre com a C4 a deixa no chão. */
export function dropC4(s: Sim, e: Bot): void {
  if (!e.c4) return;
  e.c4 = false;
  s.bomb = { x: e.x, y: e.y, z: e.z, cell: e.cell, planted: false };
  note(s, { k: 'drop', t: s.t, by: e.i, x: e.x, y: e.y, z: e.z });
}

/** Escreve no registro, se houver um. Um futuro diferente sobre o mesmo registro ganha a própria cópia. */
export function note(s: Sim, event: DemoEvent): void {
  if (!s.log) return;
  if (s.log.events.length !== s.events || s.log.frames > s.frames) s.log = s.log.fork(s.frames, s.events);
  s.log.events.push(event);
  s.events++;
}

