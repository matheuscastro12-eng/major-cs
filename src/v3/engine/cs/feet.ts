// Como cada um anda: a marcha, a quina, o passinho de quem segura, o strafe do duelo e o pulo. As proporções são as das
// demos do Major (nove mapas); a tática só diz para onde ir e se há pressa.
import { duck, leap, speedOf, takeOff, walk } from './body.ts';
import { hurry, note } from './combat.ts';
import { EXPOSED, turn } from './ground.ts';
import type { Watch } from './ground.ts';
import { CROUCH, eyeHeight, TAG_BACK, WALK } from './guns.ts';
import { burnsAt } from './nades.ts';
import { between, gunOf, lasting, nearestEnemy, opposite, quiet, roll, topSpeed } from './state.ts';
import type { Bot, PeekKind, Sim, Stage } from './state.ts';
import type { Field } from './world.ts';
import * as exact from '../exact.ts';

/** O que o corpo quer neste passo. Um só, reaproveitado: isto roda trezentas vezes por segundo de partida. */
const want = { dx: 0, dz: 0, speed: 0, counter: false, crouch: false, glide: false };

/** Move o corpo por um passo, do jeito que a situação pede. */
export function drive(st: Stage, s: Sim, b: Bot, dt: number): void {
  const w = st.world;
  b.brake = Math.max(0, b.brake - TAG_BACK * dt);
  if (b.hop) {
    walk(w, b, 0, 0, false, dt);
    if (!b.hop && b.bounce) {
      b.bounce = false;
      if (leap(w, b)) note(s, { k: 'jump', t: s.t, by: b.i });
    }
    return;
  }
  want.dx = want.dz = want.speed = 0;
  want.counter = want.crouch = want.glide = false;
  // Quem levou bala anda preso, e a velocidade volta aos poucos.
  const top = topSpeed(b) * (1 - b.brake);
  if (b.mode === 'go' || b.mode === 'cover' || b.mode === 'pace' || (b.mode === 'toss' && (b.toss?.run || b.toss?.pro))) travel(st, s, b, top, dt);
  else {
    b.stuck = 0;
    if (b.mode === 'fight') duel(st, s, b, top);
    else if (b.mode === 'bomb') want.crouch = want.counter = true;
    else if (b.mode === 'hold') settle(st, s, b, top);
  }
  if (b.hop) return;
  if (s.fires.length && !b.scald) skirt(s, b);
  duck(w, b, want.crouch, dt);
  if (b.low > 0.5) want.speed = Math.min(want.speed, top * CROUCH);
  walk(w, b, want.dx * want.speed, want.dz * want.speed, want.counter, dt, want.glide);
}

/** Ninguém pisa no fogo por conta própria, nem no strafe do duelo: chega na borda e para. */
function skirt(s: Sim, b: Bot): void {
  if (want.speed <= 0) return;
  const [x, z] = [b.x + want.dx * EDGE_M, b.z + want.dz * EDGE_M];
  const fire = burnsAt(s, x, b.y, z, 0.2);
  if (!fire || exact.hypot(x - fire.x, z - fire.z) >= exact.hypot(b.x - fire.x, b.z - fire.z)) return;
  want.speed = b.stuck = 0;
  want.counter = true;
}
const EDGE_M = 0.4;

// ─── Andar pela rota ─────────────────────────────────────────────────────────

/** Vai para o destino do round, e não para um abrigo, uma volta curta ou o ponto de um arremesso. */
const onRoute = (b: Bot): boolean => b.mode === 'go' || (b.mode === 'toss' && !b.toss?.pro);
/** O arremesso é na corrida: passa pelo ponto sem frear. */
const passing = (b: Bot): boolean => b.mode === 'toss' && (b.toss?.pro?.run ?? 0) >= 2.5;

/**
 * Quem anda, mesmo devagar, sai deste palmo em menos de meio segundo. Passou disso, tenta o outro lado do corredor; antes de um
 * segundo é posto de volta no caminho. Conta o lugar e não a velocidade, senão tremer contra a quina passaria por andar.
 */
const SPOT_M = 0.25;
const SNAG_SEC = 0.5;
const STUCK_SEC = 0.9;

/** No abrigo ele recarrega andando, sem passar disto do ponto coberto. */
const HIDDEN_M = 0.9;

function travel(st: Stage, s: Sim, b: Bot, top: number, dt: number): void {
  const w = st.world;
  const route = onRoute(b);
  const to = route ? b.goal : b.refuge;
  const last = !route || !b.via.length;
  const left = exact.hypot(w.cellX(to) - b.x, w.cellZ(to) - b.z);
  const same = left < 1.2 && Math.abs(w.cellY(to) - b.y) < 1;
  if (left < (b.task === 'defuse' && route ? 0.8 : b.mode === 'cover' && b.hid ? HIDDEN_M : 0.3) && same && last) {
    if (b.mode === 'go') b.arrived = true;
    want.counter = true;
    if (b.mode === 'cover') {
      b.hid = true;
      settle(st, s, b, top, to, true);
    }
  } else if (step(st, s, b, to)) {
    const [dx, dz] = [b.stepX - b.x, b.stepZ - b.z];
    const d = exact.hypot(dx, dz) || 1;
    want.dx = dx / d;
    want.dz = dz / d;
    want.speed = gait(s, b, top);
    // Chegando ao ponto, freia para não passar dele.
    if (same && last && !passing(b)) want.speed = Math.min(want.speed, 1 + left * 4.5);
    else if (b.hand === 'gun' && !b.rush && b.mode !== 'cover' && d > 1.5) weave(st, s, b);
    want.speed *= room(s, b, want.dx, want.dz);
    if (w.isLow(b.cell)) want.speed = Math.min(want.speed, top * CROUCH * 1.5);
  }
  if (b.hop) return;
  if (!(exact.hypot(b.x - b.stuckX, b.z - b.stuckZ) < SPOT_M)) {
    b.stuck = 0;
    b.stuckX = b.x;
    b.stuckZ = b.z;
  } else b.stuck = want.speed > 1 ? b.stuck + dt : Math.max(0, b.stuck - dt * 2);
  if (b.stuck < SNAG_SEC) return;
  b.stepAt = 0;
  b.bias = b.bias > 0 ? -1 : 1;
  if (b.stuck > STUCK_SEC) free(st, s, b, to);
}

/** Um trecho no shift dura isto, em segundos: metade menos, um em dez mais de três e meio. */
const QUIET_SECONDS = 0.7;
const QUIET_SPREAD = 1.3;
/** Longe do inimigo, e com a faca ou a granada na mão, o shift vale menos. */
const FAR_M = 45;

/** A marcha deste trecho: na corrida ou no shift, alternando como as demos alternam. */
function gait(s: Sim, b: Bot, top: number): number {
  if (b.mode === 'cover') return top;
  if (b.peek) return b.peek.kind === 'wide' ? top : top * (b.peek.kind === 'slow' ? WALK : 0.5);
  if (s.t >= b.gaitUntil) {
    const chance = b.shy >= 1 ? 1 : b.hand !== 'gun' ? (s.t < 5 ? 0 : b.shy * 0.4) : nearestEnemy(s, b) > FAR_M ? Math.min(b.shy, 0.34) : b.shy;
    if (chance <= 0 || chance >= 1) {
      b.sneak = chance >= 1;
      b.gaitUntil = s.t + 0.5;
    } else {
      b.sneak = !b.sneak;
      b.gaitUntil = s.t + lasting(s, QUIET_SECONDS * (b.sneak ? 1 : (1 - chance) / chance), QUIET_SPREAD);
    }
  }
  return b.sneak ? top * WALK : top;
}

/** Com a arma na mão ninguém anda em linha reta: o corpo vai e volta de lado enquanto avança. */
function weave(st: Stage, s: Sim, b: Bot): void {
  if (s.t >= b.swayUntil) {
    b.sway = (b.sway > 0 ? -1 : 1) * between(s, 0.12, 0.42);
    b.swayUntil = s.t + between(s, 0.45, 1);
  }
  const { dx, dz } = want;
  const d = exact.hypot(1, b.sway);
  const [x, z] = [(dx + dz * b.sway) / d, (dz - dx * b.sway) / d];
  if (open(st, b, x, z)) [want.dx, want.dz] = [x, z];
}

/** Não cola nas costas de quem vai na frente. */
function room(s: Sim, b: Bot, dx: number, dz: number): number {
  let slow = 1;
  for (const o of s.bots) {
    if (o === b || !o.alive || o.side !== b.side) continue;
    const [ox, oz] = [o.x - b.x, o.z - b.z];
    const d = exact.hypot(ox, oz);
    if (d > 3.2 || d < 0.05 || Math.abs(o.y - b.y) > 1.5) continue;
    if ((ox * dx + oz * dz) / d < 0.55 || o.vx * dx + o.vz * dz < 0.5) continue;
    slow = Math.min(slow, Math.max(0.3, (d - 1) / 2.2));
  }
  return slow;
}

/** Há chão livre meio metro para aquele lado. */
function open(st: Stage, b: Bot, dx: number, dz: number): boolean {
  const w = st.world;
  const half = w.walkTo(b.cell, b.x + dx * 0.25, b.z + dz * 0.25);
  if (half < 0) return false;
  const c = w.walkTo(half, b.x + dx * 0.5, b.z + dz * 0.5);
  return c >= 0 && w.data.room[c] >= 42;
}

/** O primeiro lado livre: o pedido, o outro, para trás e para a frente. Grava em `want`; false se ele está cercado. */
function aside(st: Stage, b: Bot, x: number, z: number): boolean {
  for (const [dx, dz] of [[x, z], [-x, -z], [-z, x], [z, -x]]) {
    if (!open(st, b, dx, dz)) continue;
    want.dx = dx;
    want.dz = dz;
    return true;
  }
  return false;
}

/** Pulos por segundo de corrida, pelo que está na mão, e a parte deles que emenda outro. */
const HOPS = { knife: 0.36, nade: 0.24, gun: 0.05 };
const BOUNCES = 0.2;

/** O pulinho de quem atravessa o mapa: não muda o caminho nem a velocidade. `seconds` é o tempo desde a última pergunta. */
export function skip(st: Stage, s: Sim, b: Bot, seconds: number): void {
  if (b.edge >= 0 || b.peek || speedOf(b) < 4.4) return;
  const rate = b.hand === 'gun' ? HOPS.gun : b.hand === 'knife' || b.hand === 'c4' ? HOPS.knife : HOPS.nade;
  if (roll(s) > rate * seconds || !leap(st.world, b)) return;
  b.bounce = roll(s) < BOUNCES;
  note(s, { k: 'jump', t: s.t, by: b.i });
}

// ─── Brigar ──────────────────────────────────────────────────────────────────

/** Metros entre a mira e o alvo em que ele começa a frear: o freio e a mira chegam juntos, e a primeira bala sai no fim da freada. */
const SETTLED_M = 0.36;
/** Quanto o corpo ainda anda no meio da rajada, em m/s. */
const DRIFT = 0.45;

/** Strafe enquanto a mira não chegou, entre as rajadas e com o alvo escondido; freia só para atirar. Pistola e submetralhadora atiram andando. */
function duel(st: Stage, s: Sim, b: Bot, top: number): void {
  want.counter = true;
  if (b.foe < 0) return;
  const e = s.bots[b.foe];
  const { kind } = gunOf(b);
  const [ex, ez] = [e.x - b.x, e.z - b.z];
  const d = exact.hypot(ex, ez) || 1;
  const light = kind === 'pistol' || kind === 'smg';
  const resting = !b.burst || s.t < b.until || (e.alive && !b.vis[e.i] && s.t - b.foeSeen > 0.12);
  const swinging = !b.shots && !hurry(s, b) && Math.abs(turn(exact.atan2(ex, ez) - b.yaw)) > Math.max(0.03, SETTLED_M / d);
  want.crouch = b.crouch && (b.shots > 0 || b.low > 0);
  want.glide = true;
  if (want.crouch) return;
  const [px, pz] = [ez / d, -ex / d];
  // O primeiro passo segue o embalo; depois é um lado de cada vez.
  if (!b.dodge) b.dodge = b.vx * px + b.vz * pz < -0.5 ? -1 : b.vx * px + b.vz * pz > 0.5 ? 1 : roll(s) < 0.5 ? -1 : 1;
  if (light && s.t >= b.dodgeUntil) {
    b.dodge = -b.dodge;
    b.dodgeUntil = s.t + between(s, 0.28, 0.7);
  }
  if (!aside(st, b, px * b.dodge, pz * b.dodge)) return;
  // Atirando de rifle ele freia, mas não vira estátua: segue escorregando para o lado em que vinha.
  const moving = light || resting || swinging;
  want.speed = moving ? top * (light ? (d < 9 ? 0.75 : 0.8) : 0.85) : DRIFT;
  want.counter = !moving;
}

// ─── Segurar ─────────────────────────────────────────────────────────────────

/** Passos por série, em média, e a pausa entre as séries. Dentro dela a pausa quase não existe. */
const SERIES = 3;
const SERIES_PAUSE = 0.6;
/** A pausa de quem o técnico mandou segurar. */
const STILL_PAUSE = 2;
/** Com alguém chegando ele não para de balançar, e o passo é mais largo: quem aparece encontra um alvo andando. */
const ALERT_PAUSE = 0.12;
const ALERT_M = 26;

/**
 * Ninguém segura ângulo de estátua: passinhos de lado em pares que se desfazem, e uma pausa entre uma série e outra. Não se afasta de
 * `home` e, se está `covered`, não dá passo que saia da cobertura.
 */
function settle(st: Stage, s: Sim, b: Bot, top: number, home = b.arrived && !b.wait ? b.goal : -1, covered = b.wait): void {
  const w = st.world;
  want.counter = true;
  if (b.crouch) {
    want.crouch = true;
    return;
  }
  // Atirando na fumaça ele só escorrega de lado.
  if (b.blindfire) {
    if (!b.dodge) b.dodge = roll(s) < 0.5 ? -1 : 1;
    if (aside(st, b, exact.cos(b.yaw) * b.dodge, -exact.sin(b.yaw) * b.dodge)) want.speed = DRIFT * 2;
    want.glide = true;
    return;
  }
  // Mandado segurar pelo técnico, ele espera quieto mesmo com alguém chegando.
  const alert = !b.still && !quiet(s, b, ALERT_M, 3);
  if (s.t >= b.dodgeUntil) {
    if (b.dodge) {
      b.dodge = 0;
      b.dodgeUntil = s.t + (--b.beats > 0 ? between(s, 0.02, 0.2) : lasting(s, alert ? ALERT_PAUSE : b.still ? STILL_PAUSE : SERIES_PAUSE, 0.7));
    } else {
      if (b.beats <= 0) b.beats = 1 + Math.floor(-exact.log(1 - roll(s)) * SERIES);
      b.dodge = (roll(s) < 0.7 ? -1 : 1) * (b.sway > 0 ? 1 : -1);
      b.sway = b.dodge;
      b.dodgeUntil = s.t + between(s, 0.2, 0.36);
    }
  }
  if (home >= 0) {
    const [hx, hz] = [w.cellX(home) - b.x, w.cellZ(home) - b.z];
    const off = exact.hypot(hx, hz);
    if (off > 0.7) {
      want.dx = hx / off;
      want.dz = hz / off;
      want.speed = Math.min(top * WALK, off * 4);
      want.counter = false;
      return;
    }
  }
  if (!b.dodge) return;
  if (!aside(st, b, exact.cos(b.yaw) * b.dodge, -exact.sin(b.yaw) * b.dodge) || (covered && steps(st, b, want.dx, want.dz))) {
    want.dx = want.dz = 0;
    return;
  }
  want.speed = top * (alert ? 0.8 : b.still ? 0.45 : 0.6);
  want.counter = false;
}

/** Um passo para aquele lado sai da cobertura. */
function steps(st: Stage, b: Bot, dx: number, dz: number): boolean {
  const c = st.world.walkTo(b.cell, b.x + dx * 0.35, b.z + dz * 0.35);
  return c >= 0 && st.ground.danger(b.side)[st.world.data.visOf[c]] >= EXPOSED;
}

// ─── Abrir a quina ───────────────────────────────────────────────────────────

/** Metros à frente em que ele já pensa na quina, e até onde do outro lado dela há o que temer. */
const CORNER_M = 1.7;
const LINE_M = 35;

/** O próximo passo ganha a linha de um lugar em que o outro lado costuma ficar, e já deu tempo de ele chegar lá. */
function corner(st: Stage, s: Sim, b: Bot): Watch | null {
  const w = st.world;
  const [dx, dz] = [b.stepX - b.x, b.stepZ - b.z];
  const d = exact.hypot(dx, dz);
  if (d < 0.2) return null;
  const c = w.below(b.x + (dx / d) * CORNER_M, b.z + (dz / d) * CORNER_M, b.y, 0.8);
  if (c < 0 || w.data.visOf[c] === w.data.visOf[b.cell]) return null;
  const arrival = st.ground.arrival(opposite(b));
  let best: Watch | null = null;
  for (const p of st.ground.posts(w.landmarkOf(c), opposite(b))) {
    if (p.weight < (best?.weight ?? 0.02) || w.maySee(b.cell, p.cell) || !w.maySee(c, p.cell)) continue;
    const far = exact.hypot(p.x - b.x, p.z - b.z);
    if (far > 3 && far < LINE_M && arrival[w.nodeOf[p.cell]] < s.t) best = p;
  }
  return best;
}

/** Chance de cada jeito de abrir, somada: ombro, devagar, curta; o resto é larga, na corrida. */
const OPENINGS = { calm: [0.2, 0.47, 0.7], rush: [0.1, 0.25, 0.43], late: [0, 0, 0.12] };

/** Escolhe como abrir a próxima quina. `only` força um jeito. Devolve false se não há quina. */
export function approach(st: Stage, s: Sim, b: Bot, only?: PeekKind): boolean {
  const p = corner(st, s, b);
  if (!p) return false;
  const [shoulder, slow, short] = OPENINGS[!b.rush ? 'calm' : b.shy > 0 ? 'rush' : 'late'];
  const r = roll(s);
  const kind = only ?? (r < shoulder ? 'shoulder' : r < slow ? 'slow' : r < short ? 'short' : 'wide');
  b.peek = { kind, x: p.x, y: p.y, z: p.z, cell: p.cell, from: b.cell, open: -1, by: s.t + 2.2 };
  return true;
}

/** Segue a abertura até ela acabar. Devolve true enquanto o passo é dela. */
export function peeking(st: Stage, s: Sim, b: Bot): boolean {
  if (!b.peek) return false;
  let { peek } = b;
  if (peek.open < 0 && st.world.clear(b.x, b.y + eyeHeight(b.low), b.z, peek.x, peek.y, peek.z)) b.peek = peek = { ...peek, open: s.t };
  const out = peek.open < 0 ? -1 : s.t - peek.open;
  const over = s.t > peek.by || out > (peek.kind === 'slow' ? 1.1 : peek.kind === 'wide' ? 0.3 : 0.12);
  if (!over) {
    b.mode = 'go';
    return true;
  }
  b.peek = null;
  b.peekAt = s.t + between(s, 1.2, 3);
  if (out < 0 || peek.kind === 'slow' || peek.kind === 'wide') return false;
  if (peek.kind === 'short') {
    b.mode = 'hold';
    b.until = s.t + between(s, 0.25, 1.1);
    return false;
  }
  // Mostrou o ombro: volta por onde veio e pensa de novo.
  b.refuge = peek.from;
  b.mode = 'pace';
  b.sneak = false;
  b.gaitUntil = s.t + 1;
  b.until = s.t + between(s, 0.7, 1.8);
  b.stepAt = 0;
  return false;
}

// ─── Caminho ─────────────────────────────────────────────────────────────────

/** Quem vai buscar a C4 ou jogar uma granada ensaiada precisa do ponto exato, a qualquer distância. */
const afar = (b: Bot) => b.task === 'fetch' || (b.mode === 'toss' && !!b.toss?.pro);

/** Escolhe para onde pisar. Devolve false quando não há caminho. */
function step(st: Stage, s: Sim, b: Bot, to: number): boolean {
  const w = st.world;
  if (b.edge >= 0) {
    const [ex, ez] = [w.cellX(b.edge) - b.x, w.cellZ(b.edge) - b.z];
    const reach = exact.hypot(ex, ez);
    if (reach < 0.32) {
      const land = b.land;
      b.edge = -1;
      b.stepAt = 0;
      if (w.cellY(land) > b.y) note(s, { k: 'jump', t: s.t, by: b.i });
      takeOff(w, b, land);
      return false;
    }
  }
  if (s.t < b.stepAt && exact.hypot(b.stepX - b.x, b.stepZ - b.z) > 0.45) return true;
  b.stepAt = s.t + 0.22;
  b.edge = -1;
  const route = onRoute(b) && b.via.length > 0;
  const near = w.local(to);
  let node = w.nodeOf[b.cell];
  const field: Field = route ? w.field(b.via[0]) : near[node] < Infinity ? near : afar(b) ? w.reach(to) : w.field(b.mark);
  let best = -1;
  for (let k = 0; k < 13; k++) {
    const next = w.onward(field, node);
    if (next === node) {
      // O ponto não tem subida daqui: fica no callout.
      if (!k && field !== near && !b.via.length) { b.goal = b.mark; return true; }
      // Último nó: vai para a célula exata.
      if (field === near && w.straight(b.cell, b.x, b.z, to, 0.3)) best = to;
      else if (best < 0) best = field === near ? to : w.nodeCell[node];
      break;
    }
    const hop = w.hop(node, next);
    if (hop) {
      if (best < 0 || w.straight(b.cell, b.x, b.z, hop.from, 0.3)) {
        b.edge = hop.from;
        b.land = hop.land;
        b.stepX = w.cellX(hop.from);
        b.stepZ = w.cellZ(hop.from);
        return true;
      }
      break;
    }
    const c = w.nodeCell[next];
    if (w.straight(b.cell, b.x, b.z, c)) best = c;
    else if (best >= 0) { if (k > 5) break; } else {
      // Quina ou meio-fio no caminho: vai de célula em célula até a passagem entre os dois nós.
      const path = w.link(b.cell, next);
      const far = path.findLastIndex((o, i) => i > 0 && w.straight(b.cell, b.x, b.z, o, 0.2));
      best = path[Math.max(1, far)] ?? c;
      b.stepX = w.cellX(best);
      b.stepZ = w.cellZ(best);
      return true;
    }
    node = next;
  }
  if (best < 0) return false;
  let [x, z] = [w.cellX(best), w.cellZ(best)];
  // Cada um usa um lado do corredor, na medida em que ele é largo.
  if (best !== to) {
    const d = exact.hypot(x - b.x, z - b.z) || 1;
    const wide = Math.min(1.1, Math.max(0, w.data.room[best] / 100 - 0.6)) * b.bias * Math.min(1, d / 3);
    const [sx, sz] = [x + ((z - b.z) / d) * wide, z - ((x - b.x) / d) * wide];
    if (w.walkable(b.cell, b.x, b.z, sx, sz)) [x, z] = [sx, sz];
  }
  b.stepX = x;
  b.stepZ = z;
  return true;
}

/** Preso de verdade: um salto o devolve ao próximo nó do caminho, que é chão livre. Sem caminho até a passagem da rota, larga dela. */
function free(st: Stage, s: Sim, b: Bot, to: number): void {
  const w = st.world;
  const near = w.local(to);
  const node = w.nodeOf[b.cell];
  const next = w.onward(near[node] < Infinity ? near : afar(b) ? w.reach(to) : w.field(b.via[0] ?? b.mark), node);
  b.stuck = 0;
  if (next === node) {
    if (b.via.length) b.via = b.via.slice(1);
    else b.arrived = b.mode === 'go';
    return;
  }
  note(s, { k: 'jump', t: s.t, by: b.i });
  takeOff(w, b, w.nodeCell[next]);
}
