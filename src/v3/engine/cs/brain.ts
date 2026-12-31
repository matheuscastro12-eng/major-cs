// O que cada um decide: seguir, segurar, trocar de canto, brigar, sumir ou jogar granada.
// A tática (para onde ir e quando) vem de fora, em `via`, `goal`, `task`, `wait`, `rush` e `shy`. Aqui fica o jeito de fazer;
// eyes.ts cuida de para onde ele olha e feet.ts de como ele anda.
import { leap, speedOf } from './body.ts';
import { HANDS_85, note, pickFoe, planBurst, SMOKE_R } from './combat.ts';
import { face, gaze, intercept, lookAt } from './eyes.ts';
import { approach, peeking, skip } from './feet.ts';
import { EXPOSED } from './ground.ts';
import type { LineUp, Watch } from './ground.ts';
import { eyeHeight, GUNS, NADE_TOP } from './guns.ts';
import { burnsAt, FIRE_R, LEAP_SPEEDS, LEAP_UP, release, repeat, RUN_SPEEDS, solveThrow, SPEEDS, WINDUP } from './nades.ts';
import { between, gunOf, KEPT, lasting, nearestEnemy, quiet, roll } from './state.ts';
import type { Bot, Hand, Sim, Stage, Toss } from './state.ts';
import * as exact from '../exact.ts';

export { drive } from './feet.ts';
export { nearestEnemy } from './state.ts';

/** De quanto em quanto tempo a cabeça roda, em segundos. */
const THINK = 0.1;

function draw(s: Sim, b: Bot, hand: Hand, time: number): void {
  if (b.hand === hand) return;
  b.hand = hand;
  b.ready = s.t + time;
  b.scoped = false;
  b.reloading = false;
  note(s, { k: 'draw', t: s.t, by: b.i });
}

// ─── Pensar ──────────────────────────────────────────────────────────────────

export function think(st: Stage, s: Sim, b: Bot): void {
  const w = st.world;
  if (b.reloading && s.t >= b.ready) {
    b.reloading = false;
    b.ammo = gunOf(b).mag;
  }
  const had = b.foe;
  pickFoe(s, b);
  if (b.reloading && b.foe >= 0 && b.ammo >= CUT_AMMO) cutReload(s, b);
  if ((b.scald || s.fires.length) && flee(st, s, b)) {
    if (b.foe < 0) gaze(st, s, b);
    return;
  }
  if (b.mode === 'toss') return tossing(st, s, b);
  if (b.mode === 'cover' && !cornered(s, b)) {
    const there = exact.hypot(w.cellX(b.refuge) - b.x, w.cellZ(b.refuge) - b.z) < 0.5;
    if (b.foe < 0 || !there) {
      // Com bala para mais uma briga e alguém do outro lado da quina, a arma fica pronta.
      if (there && !b.reloading && b.ammo < gunOf(b).mag * (quiet(s, b, NEAR_THREAT_M, 3) ? 0.8 : ENOUGH)) reload(s, b);
      if (s.t < b.until || b.reloading) return;
      b.mode = 'hold';
    }
  }
  if (b.mode === 'bomb' && b.stick) return;
  if (b.foe >= 0) return fight(st, s, b);
  if (b.mode === 'fight' && aftermath(st, s, b, had)) return;
  // A briga ou a cobertura o tirou do ponto: volta andando pelo caminho.
  if (b.arrived && exact.hypot(w.cellX(b.goal) - b.x, w.cellZ(b.goal) - b.z) > 1.1) {
    b.arrived = false;
    b.stepAt = 0;
  }
  if (s.t - b.hurtAt < 0.25 && b.hurtBy >= 0 && ambushed(st, s, b)) return;
  const near = nearestEnemy(s, b);
  if (support(st, s, b)) return gaze(st, s, b);
  if (peeking(st, s, b)) return gaze(st, s, b);
  if (b.mode === 'pace') {
    if (s.t < b.until && (!b.rush || s.t < (b.aid ?? 0))) {
      if (exact.hypot(w.cellX(b.refuge) - b.x, w.cellZ(b.refuge) - b.z) < 0.5) b.mode = 'hold';
      return gaze(st, s, b);
    }
    b.mode = 'hold';
  }
  if ((b.mode === 'hold' && s.t < b.until) || ambush(st, s, b)) {
    spam(st, s, b);
    return gaze(st, s, b);
  }
  if (!b.reloading && b.hand === 'gun' && s.t - b.hurtAt > 1.5) {
    const low = b.ammo / gunOf(b).mag;
    if (low < 0.6 && near > 8 && quiet(s, b, 28, 3)) reload(s, b);
    else if (low < 0.3 && tuck(st, s, b)) return;
    else if (low < 0.3 && (near > 14 || b.ammo < CUT_AMMO)) reload(s, b);
  }
  if (b.toss && prepare(st, s, b, near)) return;
  if (b.task === 'hold' && !b.rush && s.t >= b.moveAt && b.hand === 'gun') {
    if (b.wait && !b.still && linger(st, s, b)) return gaze(st, s, b);
    if (b.arrived && !b.wait) wander(st, s, b);
  }
  const was = b.mode;
  if (b.wait || b.arrived || (was !== 'bomb' && burning(s, b))) b.mode = b.arrived && !b.wait && (b.task === 'plant' || b.task === 'defuse') ? 'bomb' : 'hold';
  else b.mode = 'go';
  if (b.mode === 'bomb') return handle(s, b, was);
  if (b.mode === 'hold' && was !== 'hold') {
    b.moveAt = s.t + stay(st, s, b);
    b.crouch = squat(st, s, b);
  } else if (b.mode === 'go') {
    b.crouch = false;
    if (b.hand === 'gun' && s.t >= b.peekAt) approach(st, s, b);
    skip(st, s, b, THINK);
  }
  carry(s, b, near, b.mode === 'go');
  if (b.mode === 'hold') spam(st, s, b);
  gaze(st, s, b);
}

/**
 * Faca ou arma na mão de quem anda. Na saída ele corre de faca mesmo com o inimigo mais perto; depois a arma sai antes. A AWP
 * pesa: longe da briga ela vai nas costas.
 */
function carry(s: Sim, b: Bot, near: number, running: boolean): void {
  const reach = (s.t < 10 ? 28 : 37) * (gunOf(b).kind === 'sniper' ? 0.75 : 1);
  if (near > reach + 7 && running && s.t - b.hurtAt > 4) draw(s, b, 'knife', 0.3);
  else if (near < reach || !running) draw(s, b, 'gun', b.hand === 'c4' ? 0.35 : 0.75);
}

/** Com a mão na bomba. */
function handle(s: Sim, b: Bot, was: Bot['mode']): void {
  if (b.task === 'plant') draw(s, b, 'c4', 0.3);
  if (was !== 'bomb') note(s, { k: b.task === 'plant' ? 'plant' : 'defuse', t: s.t, by: b.i, x: b.x, y: b.y, z: b.z });
  if (b.task === 'defuse' && s.bomb) lookAt(b, s.bomb.x, s.bomb.y + 0.1, s.bomb.z, s.t + 0.5);
  else lookAt(b, b.x + exact.sin(b.yaw) * 1.6, b.y + 0.2, b.z + exact.cos(b.yaw) * 1.6, s.t + 0.5);
}

// ─── Esperar ─────────────────────────────────────────────────────────────────

/** Do vidro quebrar até ele correr, e a que distância da borda do fogo ele para. */
const FLEE_SEC = 0.25;
const CLEAR_M = 0.7;
/** Metros a mais que ele corre para sair do fogo num lugar que o inimigo à vista não enxerga. */
const DETOUR_M = 2.5;

/** O fogo pegou onde ele está: larga tudo e corre para o chão limpo mais perto. Só fica quem não pode mais soltar a bomba. */
function flee(st: Stage, s: Sim, b: Bot): boolean {
  const w = st.world;
  const clean = (c: number) => !burnsAt(s, w.cellX(c), w.cellY(c), w.cellZ(c), CLEAR_M);
  if (b.scald) {
    if (burnsAt(s, b.x, b.y, b.z, CLEAR_M / 2)) {
      if (clean(b.refuge)) return true;
    } else {
      b.scald = false;
      b.mode = 'hold';
      b.until = s.t;
      return false;
    }
  }
  const fire = burnsAt(s, b.x, b.y, b.z);
  if (!fire || s.t - fire.born < FLEE_SEC || (b.mode === 'bomb' && b.stick)) return false;
  const seen = s.bots.filter((e) => e.alive && b.vis[e.i]).map((e) => e.cell);
  const back = w.local(b.cell);
  let found = -1;
  let far = Infinity;
  w.around(b.cell, 16, (node, metres) => {
    if (metres > far + DETOUR_M) return true;
    const c = w.nodeCell[node];
    if (back[node] === Infinity || w.data.room[c] < 40 || !clean(c)) return false;
    const hidden = seen.every((e) => !st.ground.sees(c, e));
    if (found < 0 || hidden) [found, far] = [c, Math.min(far, metres)];
    return hidden;
  });
  if (found < 0) return false;
  if (b.mode === 'toss') b.toss = null;
  if (b.hand !== 'gun' && b.hand !== 'knife') draw(s, b, 'gun', 0.6);
  b.peek = null;
  b.blindfire = 0;
  b.scald = true;
  return dive(s, b, found, 3);
}

/** O próximo passo entra em fogo aceso. */
function burning(s: Sim, b: Bot): boolean {
  return s.fires.some((f) => ahead(b, f, FIRE_R + 0.4, 3.5));
}

/** O caminho dos próximos metros passa a menos de `r` do ponto, e ele ainda está fora. */
function ahead(b: Bot, c: { x: number; y: number; z: number }, r: number, metres: number): boolean {
  const [ox, oz] = [c.x - b.x, c.z - b.z];
  if (Math.abs(c.y - b.y) > 2.2 || ox * ox + oz * oz < exact.pow(r - 0.3, 2)) return false;
  const [dx, dz] = [b.stepX - b.x, b.stepZ - b.z];
  const d = exact.hypot(dx, dz) || 1;
  const along = Math.max(0, Math.min(metres, (ox * dx + oz * dz) / d));
  return exact.hypot(ox - (dx / d) * along, oz - (dz / d) * along) < r;
}

/**
 * Sabe que tem alguém por perto e ainda está coberto: para e deixa o outro abrir o ângulo. O CT tem paciência, que o
 * relógio é dele; o TR espera menos, e na execução não espera. Fumaça do outro lado no caminho também segura o passo.
 */
function ambush(st: Stage, s: Sim, b: Bot): boolean {
  if (b.arrived || b.wait || b.toss || s.t < b.brave || b.mode === 'bomb' || b.task !== 'hold') return false;
  const ct = b.side === 'CT';
  if (b.rush && (!ct || s.bomb?.planted)) return false;
  let hold = 0;
  for (const e of s.bots) {
    const k = s.know[b.side][e.i];
    if (!k || e.side === b.side || !e.alive || s.t - k.t > 2.5) continue;
    if (exact.hypot(k.x - b.x, k.z - b.z) > 30 || st.world.maySee(b.cell, k.cell)) continue;
    const c = intercept(st, b, k.cell);
    if (c < 0 || st.world.gap(b.cell, c) < 3.5) continue;
    hold = ct ? between(s, 2.5, 6.5) : between(s, 0.8, 2.6);
    lookAt(b, st.world.cellX(c), st.world.cellY(c) + 1.58, st.world.cellZ(c), s.t + between(s, 0.8, 2));
    break;
  }
  if (!hold) {
    const smoke = s.smokes.find((c) => s.bots[c.by].side !== b.side && c.ends - s.t > 1.5 && ahead(b, c, SMOKE_R + 0.6, 2.5));
    if (smoke && !b.rush) hold = Math.min(smoke.ends - s.t - 0.8, between(s, 4, 11));
  }
  if (!hold) return false;
  b.mode = 'hold';
  b.until = s.t + hold;
  b.brave = b.until + between(s, 5, 10);
  return true;
}

/** Segundos no mesmo canto: dois e meio na mediana, um pouco mais o CT, bem mais a AWP, e bem menos quem está na mira dos postos do outro lado. */
const stay = (st: Stage, s: Sim, b: Bot): number =>
  lasting(s, (b.side === 'CT' ? 2.7 : 2.3) * (gunOf(b).kind === 'sniper' ? 1.7 : 1) * (exposed(st, s, b, b.goal) ? 0.45 : 1), 0.75);

/** Dali o outro lado costuma ver, e já teve tempo de chegar. */
export const exposed = (st: Stage, s: Sim, b: Bot, cell: number): boolean => s.t > st.ground.exposedAt(b.side)[st.world.data.visOf[cell]] - EARLY_SEC;
/** Ele já se cuida uns segundos antes: o outro também pode estar vindo pelo caminho. */
const EARLY_SEC = 2.5;

/** Parte das paradas que é agachada, se de lá ainda dá para ver o que ele vigia. Nos postos das demos, cada um tem a sua. */
const SQUAT = 0.19;
const SQUAT_ON_BOMB = 0.25;
function squat(st: Stage, s: Sim, b: Bot): boolean {
  const spot = b.arrived ? st.ground.spots(st.world.landmarkOf(b.mark), b.side).find((p) => p.cell === b.goal) : undefined;
  if (b.wait || roll(s) > (spot?.low ?? (b.side === 'TR' && s.bomb?.planted ? SQUAT_ON_BOMB : SQUAT))) return false;
  const [p] = b.watch;
  return !p || st.world.clear(b.x, b.y + eyeHeight(1), b.z, p.x, p.y, p.z);
}

/** Até onde ele troca de canto sem deixar o posto, e a distância mais comum da troca, em metros. */
const WANDER_M = 16;
const WANDER_USUAL_M = 4.5;
/** Peso de um canto exposto perto de um coberto, para ficar antes da hora de brigar. */
export const BARE = 0.2;

/** Ninguém segura o mesmo palmo o round inteiro: muda para outro canto do posto, que cobre o mesmo ângulo ou o do lado. */
function wander(st: Stage, s: Sim, b: Bot): void {
  // Com alguém chegando, fica onde está.
  if (!quiet(s, b, 28, 4)) { b.moveAt = s.t + 1.5; return; }
  b.moveAt = s.t + stay(st, s, b);
  const w = st.world;
  const back = w.local(b.goal);
  const [main] = b.watch;
  const mates = s.bots.filter((o) => o !== b && o.alive && o.side === b.side);
  let best = 0;
  let pick: { cell: number; watch: Watch[] } | null = null;
  for (const p of st.ground.spots(w.landmarkOf(b.mark), b.side)) {
    const far = back[w.nodeOf[p.cell]];
    if (p.cell === b.goal || far > WANDER_M || mates.some((o) => w.gap(o.goal, p.cell) < 1.7)) continue;
    const same = !main || w.maySee(p.cell, main.cell);
    const score = Math.sqrt(p.weight) * (same ? 1 : 0.3) * (exposed(st, s, b, p.cell) ? BARE : 1) * exact.exp(-Math.abs(exact.log(Math.max(0.5, far) / WANDER_USUAL_M))) * (0.2 + roll(s));
    if (score > best) [best, pick] = [score, p];
  }
  // Sem outro canto bom, uns passos para qualquer lado que ainda veja o ângulo dele.
  if (!pick) {
    const cell = nook(st, s, b, 4, (c) => !main || w.maySee(c, main.cell));
    if (cell < 0) return;
    pick = { cell, watch: b.watch };
  }
  b.goal = pick.cell;
  b.watch = share(s, b, pick.watch);
  b.arrived = false;
  b.stepAt = 0;
  b.sneak = roll(s) < 0.66;
  b.gaitUntil = s.t + 3;
}

/** Dois companheiros juntos não vigiam o mesmo ângulo: o que um já cobre desce na lista do outro. */
export function share(s: Sim, b: Bot, watch: Watch[]): Watch[] {
  const held = s.bots.filter((o) => o !== b && o.alive && o.side === b.side && o.watch.length).map((o) => o.watch[0]);
  const free = (p: Watch) => held.every((q) => exact.hypot(p.x - q.x, p.z - q.z) > 5);
  return [...watch.filter(free), ...watch.filter((p) => !free(p))];
}

/** Quem o time mandou esperar antes da quina mostra o ombro ou dá uma volta curta por trás dela, e volta. */
function linger(st: Stage, s: Sim, b: Bot): boolean {
  b.moveAt = s.t + lasting(s, 2.6, 0.7);
  if (roll(s) < 0.35 && s.t >= b.peekAt && approach(st, s, b, 'shoulder')) return true;
  const danger = st.ground.danger(b.side);
  const found = nook(st, s, b, 6, (c) => danger[st.world.data.visOf[c]] < EXPOSED);
  if (found < 0) return false;
  b.refuge = found;
  b.mode = 'pace';
  b.stepAt = 0;
  b.until = s.t + between(s, 2, 5);
  return true;
}

/** Um lugar qualquer a mais de um metro e menos de `limit` daqui, no mesmo piso, de onde se volta. */
function nook(st: Stage, s: Sim, b: Bot, limit: number, fits: (cell: number) => boolean): number {
  const w = st.world;
  const back = w.local(b.cell);
  let found = -1;
  let seen = 0;
  w.around(b.cell, limit, (node, metres) => {
    const c = w.nodeCell[node];
    if (metres < 1 || back[node] === Infinity || w.data.room[c] < 45 || w.isLow(c) || Math.abs(w.cellY(c) - b.y) > 1.2 || !fits(c)) return;
    if (roll(s) < 1 / ++seen) found = c;
  });
  return found;
}

function reload(s: Sim, b: Bot): void {
  if (b.hand !== 'gun' || b.ammo >= gunOf(b).mag) return;
  b.reloading = true;
  b.scoped = false;
  b.ready = s.t + gunOf(b).reload;
  note(s, { k: 'reload', t: s.t, by: b.i });
}

/** Parte do pente que basta para mais uma briga, e a quantos metros o inimigo que o time conhece ainda pode vir atrás. */
const ENOUGH = 0.35;
const NEAR_THREAT_M = 25;

/** Com menos balas que isto não vale cortar a recarga, nem brigar. */
const CUT_AMMO = 4;
/** Alguém apareceu no meio da recarga: troca de arma e volta, o que a corta, e atira com o que sobrou no pente. */
function cutReload(s: Sim, b: Bot): void {
  b.reloading = false;
  b.ready = Math.min(b.ready, s.t + 0.4);
  note(s, { k: 'draw', t: s.t, by: b.i });
}

/** Pente no fim com o outro lado por perto: sai da linha de quem o time conhece, e recarrega lá. */
function tuck(st: Stage, s: Sim, b: Bot): boolean {
  const from = s.bots.flatMap((e) => {
    const k = s.know[b.side][e.i];
    return k && e.alive && e.side !== b.side && s.t - k.t < 4 && st.world.maySee(b.cell, k.cell) ? [k.cell] : [];
  });
  if (!from.length) return false;
  const c = st.ground.shelter(b.cell, from.slice(0, 3), 6);
  return c >= 0 && dive(s, b, c, gunOf(b).reload);
}

// ─── Jogar junto ─────────────────────────────────────────────────────────────

/** Metros até o companheiro em briga, e quanto se anda para abrir o mesmo inimigo por outro lado: quem ataca e quem guarda o bomb. */
const MATE_M = 24;
const AID_M = { free: 15, posted: 8 };
/** Segundos em que a briga dele ainda é notícia, e entre uma ajuda e a próxima. */
const AID_NEWS = 1.6;
const AID_REST = 3;

/**
 * Companheiro trocando tiro, ou que acabou de cair ali do lado: quem está livre abre o mesmo inimigo por outro ângulo, em vez de
 * esperar a vez dele. Quem já o enxerga de onde está só vira a mira.
 */
function support(st: Stage, s: Sim, b: Bot): boolean {
  if (s.t < (b.aid ?? -9) + AID_REST || b.still || b.hand !== 'gun' || b.reloading || b.mode === 'toss' || b.mode === 'bomb' || b.task !== 'hold' || b.ammo < gunOf(b).mag * 0.25) return false;
  const w = st.world;
  for (const o of s.bots) {
    if (o === b || o.side !== b.side || exact.hypot(o.x - b.x, o.z - b.z) > MATE_M || Math.abs(o.y - b.y) > 5) continue;
    const foe = o.alive && o.foe >= 0 ? o.foe : s.t - o.hurtAt < AID_NEWS ? o.hurtBy : -1;
    const k = foe >= 0 ? s.know[b.side][foe] : null;
    if (!k || !s.bots[foe].alive || s.bots[foe].side === b.side || s.t - k.t > AID_NEWS) continue;
    lookAt(b, k.x, k.y + 1.5, k.z, s.t + 0.6);
    if (w.maySee(b.cell, k.cell)) return false;
    // Decidiu ficar: só pensa nisso de novo na próxima briga.
    b.aid = s.t;
    if (roll(s) > (b.help ?? 0.7)) return false;
    let found = -1;
    let far = 0;
    w.around(b.cell, b.arrived && (b.side === 'CT') !== !!s.bomb?.planted ? AID_M.posted : AID_M.free, (node, metres) => {
      const c = w.nodeCell[node];
      if (w.data.room[c] < 42 || !w.maySee(c, k.cell) || exact.hypot(w.cellX(c) - o.x, w.cellZ(c) - o.z) < 1.5) return false;
      [found, far] = [c, metres];
      return true;
    });
    if (found < 0) { b.aid = s.t - AID_REST + 1; return false; }
    b.refuge = found;
    b.mode = 'pace';
    b.peek = null;
    b.stepAt = 0;
    b.sneak = false;
    b.aid = b.until = b.gaitUntil = s.t + far / 4 + 1;
    b.brave = b.until + 1;
    lookAt(b, k.x, k.y + 1.5, k.z, b.until);
    return true;
  }
  return false;
}

/** Segundos correndo para o abrigo com o inimigo em cima até desistir da corrida. */
const CHASED_SEC = 0.35;
/** Não deu para sumir: ainda está na tela do outro e a arma está pronta. Vira e atira. */
const cornered = (s: Sim, b: Bot): boolean =>
  b.foe >= 0 && b.vis[b.foe] > 0 && b.hand === 'gun' && !b.reloading && b.ammo > 0 && s.t >= b.ready && s.t > b.nextShot - 0.15 && s.t - Math.max(b.since[b.foe], b.fled ?? 0) > CHASED_SEC;

// ─── Brigar ──────────────────────────────────────────────────────────────────

function fight(st: Stage, s: Sim, b: Bot): void {
  const e = s.bots[b.foe];
  // O alvo caiu e as últimas balas ainda estão saindo.
  if (!e.alive) return;
  const gun = gunOf(b);
  const d = exact.hypot(e.x - b.x, e.z - b.z);
  b.peek = null;
  b.blindfire = 0;
  if (b.mode !== 'fight') {
    // Quem desistiu da corrida não volta a correr antes de atirar.
    const turned = b.mode === 'cover';
    b.mode = 'fight';
    b.burst = 0;
    b.dodge = 0;
    b.until = s.t;
    if (b.hand !== 'gun') draw(s, b, 'gun', b.hand === 'c4' ? 0.35 : 0.6);
    // Pistola contra rifle de longe, ou quase morto: some antes de trocar.
    const outgunned = gun.kind === 'pistol' && GUNS[e.gun].kind !== 'pistol' && d > 22;
    // Pego no caminho antes da hora de brigar, ele não se entrega: some, e o outro que abra. Quem já está no posto tem a vantagem e fica.
    // De mão vazia ninguém fica na frente: o saque termina atrás da quina.
    const wary = b.ready > s.t + 0.2 && d > 4 ? 0.9 : b.bold || b.arrived || d < 9 ? 0 : 0.5;
    if (!turned && ((outgunned && roll(s) < 0.6) || (b.hp < 35 && !b.rush && roll(s) < 0.45) || (wary && roll(s) < wary))) if (hide(st, s, b, 3.6, between(s, 0.8, 2.2))) return;
  }
  const empty = b.ammo <= 0;
  if (empty && !b.reloading) {
    reload(s, b);
  }
  // Sem bala não há duelo: some daqui, e enquanto não achar onde continua procurando.
  if (b.reloading && b.ammo < CUT_AMMO && b.vis[e.i] && hide(st, s, b, 9, Math.max(0.3, b.ready - s.t))) return;
  if (s.t - b.hurtAt < 0.12) {
    // Levou: ou sai da linha na hora, ou responde, às vezes já abaixando.
    if (roll(s) < (b.hp < 45 ? 0.6 : b.hp < 80 ? 0.4 : 0.25) * (b.rush ? 0.6 : 1) && hide(st, s, b, 2.8, between(s, 0.7, 1.8))) return;
    if (roll(s) < 0.2) b.crouch = true;
  }
  if (gun.scope && !b.scoped && d > 6 && b.hand === 'gun' && !b.reloading) {
    b.scoped = true;
    b.ready = Math.max(b.ready, s.t + 0.17);
    note(s, { k: 'scope', t: s.t, by: b.i });
  }
  if (!b.burst) {
    if (s.t >= b.until) planBurst(s, b, d);
  } else if (b.shots >= b.burst) {
    // Fim da rajada: um strafe para o outro lado antes da próxima.
    b.burst = 0;
    b.crouch = b.low > 0.5 && roll(s) < 0.5;
    b.dodge = -b.dodge;
    if (d > 5 && roll(s) < (b.rush ? 0.2 : !b.bold && !b.arrived && d > 9 ? 0.6 : 0.4) && hide(st, s, b, 3.6, between(s, 0.6, 1.8))) return;
    if (gun.kind === 'sniper') {
      b.until = b.nextShot - 0.2;
      if (roll(s) < 0.9 && hide(st, s, b, 3, between(s, 1, 2))) return;
    } else b.until = s.t + (gun.kind === 'rifle' ? Math.min(1.2, Math.max(0.2, lasting(s, HANDS_85.rest, 0.45))) : d < 10 ? between(s, 0.08, 0.2) : between(s, 0.16, 0.42));
  }
}

/** Corre para onde o alvo não vê. Devolve false se não há onde. */
function hide(st: Stage, s: Sim, b: Bot, limit: number, seconds: number): boolean {
  const from = s.bots.filter((e) => e.alive && e.side !== b.side && (e.i === b.foe || b.vis[e.i])).map((e) => e.cell);
  if (!from.length) return false;
  const c = st.ground.shelter(b.cell, from.slice(0, 2), limit);
  return c >= 0 && dive(s, b, c, seconds);
}

/** Sai do lugar em que foi visto: um canto a mais de um metro e pouco daqui que aquele ponto não enxerga. */
function dash(st: Stage, s: Sim, b: Bot, from: number, seconds: number): boolean {
  const w = st.world;
  const back = w.local(b.cell);
  let found = -1;
  let skips = Math.floor(roll(s) * 4);
  w.around(b.cell, 5, (node, metres) => {
    const c = w.nodeCell[node];
    if (metres < 1.3 || back[node] === Infinity || w.data.room[c] < 40 || Math.abs(w.cellY(c) - b.y) > 1.2 || st.ground.sees(c, from)) return false;
    found = c;
    return skips-- <= 0;
  });
  return found >= 0 && dive(s, b, found, seconds);
}

function dive(s: Sim, b: Bot, cell: number, seconds: number): true {
  b.refuge = cell;
  b.fled = s.t;
  b.mode = 'cover';
  b.hid = false;
  b.crouch = false;
  b.until = s.t + seconds;
  b.stepAt = 0;
  return true;
}

/** Tiros de uma rajada às cegas. */
const blindBurst = (s: Sim): number => 3 + Math.floor(roll(s) * 5);
const canSpray = (b: Bot): boolean => b.hand === 'gun' && !b.reloading && b.ammo > 10 && (gunOf(b).kind === 'rifle' || gunOf(b).kind === 'smg');

/** Parte de quem matou do posto e sai dele na hora. */
const MOVE_ON = 0.75;

/** A troca acabou. Ele não fica olhando o corpo nem repete o lugar em que já foi visto: sai na hora, de lado (true) ou para a frente. */
function aftermath(st: Stage, s: Sim, b: Bot, had: number): boolean {
  const last = had >= 0 ? s.know[b.side][had] : null;
  b.mode = 'hold';
  b.burst = 0;
  b.crouch = false;
  b.moveAt = s.t;
  if (!last || !s.bots[had].alive) {
    b.until = s.t;
    b.lookUntil = s.t + 0.15;
    // Matou: ninguém fica plantado em cima do tiro. Quem vinha andando segue, e quem estava no posto troca de lugar.
    b.dodgeUntil = s.t;
    b.beats = 3;
    return !!last && b.arrived && roll(s) < MOVE_ON && dash(st, s, b, last.cell, between(s, 0.5, 1.4));
  }
  lookAt(b, last.x, last.y + 1.45, last.z, s.t + between(s, 0.8, 1.7));
  const r = roll(s);
  if (canSpray(b) && r < 0.3) {
    // Rajada no lugar em que ele sumiu, atravessando a fumaça ou a quina.
    b.blindfire = blindBurst(s);
    b.until = s.t + 0.7;
    return false;
  }
  if (r < (b.rush ? 0.5 : 0.7) && dash(st, s, b, last.cell, between(s, 0.5, 1.5))) return true;
  b.until = r > 0.94 ? s.t + between(s, 0.5, 1.5) : s.t;
  return false;
}

/** Tomou tiro sem ver de quem: vira para o lado de onde veio e, na maior parte das vezes, some dali. */
function ambushed(st: Stage, s: Sim, b: Bot): boolean {
  const from = s.know[b.side][b.hurtBy];
  if (!from) return false;
  lookAt(b, from.x, from.y + 1.5, from.z, s.t + 0.9);
  if (b.mode === 'bomb') {
    b.mode = 'hold';
    b.until = s.t + 0.9;
    return false;
  }
  b.peek = null;
  return s.t - b.hurtAt < 0.12 && roll(s) < (b.rush ? 0.35 : 0.65) && dash(st, s, b, from.cell, between(s, 0.6, 1.6));
}

/** Chance de atirar na fumaça a cada vez que ele pensa (dez por segundo), e logo depois de já ter atirado nela. */
const SPAM = 0.1;
const SPAM_AGAIN = 0.2;
/** Quem o time viu ou ouviu há menos disto, em segundos, ainda pode estar atrás dela. */
const FRESH_SEC = 5;

/**
 * Bala na fumaça, de qualquer lado dela. Nas demos do Major vai aí um quarto das balas de rifle, cinco rajadas por round, e um abate em dez
 * sai por dentro dela. Ele atira onde acha que tem gente: em quem o time viu ou ouviu há pouco do outro lado, ou no ponto que já vigiava.
 */
function spam(st: Stage, s: Sim, b: Bot): void {
  if (!s.smokes.length || b.blindfire || !canSpray(b) || roll(s) > (s.t - b.nextShot < 2 ? SPAM_AGAIN : SPAM)) return;
  const eye = b.y + eyeHeight(b.low);
  for (const c of s.smokes) {
    const [dx, dz] = [c.x - b.x, c.z - b.z];
    const d = exact.hypot(dx, dz);
    if (s.t - c.born < 0.8 || c.ends - s.t < 1.2 || d < SMOKE_R + 0.6 || d > 30 || Math.abs(c.y - b.y) > 3.5) continue;
    if ((dx * exact.sin(b.yaw) + dz * exact.cos(b.yaw)) / d < 0.2) continue;
    /** O tiro para lá passa pela fumaça. */
    const through = (x: number, z: number) => {
      const far = exact.hypot(x - b.x, z - b.z);
      return far > d && Math.abs((x - b.x) * dz - (z - b.z) * dx) / far < SMOKE_R * 0.85;
    };
    let [x, y, z] = [c.x, c.y + 1.2, c.z];
    let least = Infinity;
    for (const e of s.bots) {
      const k = s.know[b.side][e.i];
      if (!k || !e.alive || e.side === b.side || s.t - k.t > FRESH_SEC || !through(k.x, k.z)) continue;
      const far = exact.hypot(k.x - b.x, k.z - b.z);
      if (far < least) [least, x, y, z] = [far, k.x, k.y + 1.2, k.z];
    }
    const [post] = b.watch;
    if (least === Infinity && post && through(post.x, post.z)) [x, y, z] = [post.x, post.y - 0.3, post.z];
    const far = exact.hypot(x - b.x, z - b.z);
    // Parede ou companheiro antes da fumaça: não.
    if (!st.world.clear(b.x, eye, b.z, b.x + ((x - b.x) / far) * d, eye + ((y - eye) / far) * d, b.z + ((z - b.z) / far) * d)) continue;
    if (s.bots.some((o) => o !== b && o.alive && o.side === b.side && exact.hypot(o.x - b.x, o.z - b.z) < far && ((o.x - b.x) * (x - b.x) + (o.z - b.z) * (z - b.z)) / far / (exact.hypot(o.x - b.x, o.z - b.z) || 1) > 0.97)) continue;
    const off = between(s, -0.05, 0.05);
    lookAt(b, x + (z - b.z) * off, y + between(s, -0.2, 0.3), z - (x - b.x) * off, s.t + 1.3);
    b.blindfire = Math.max(2, Math.min(14, Math.round(lasting(s, 5, 0.6))));
    b.mode = 'hold';
    b.until = Math.max(b.until, s.t + 1);
    return;
  }
}

// ─── Granada ─────────────────────────────────────────────────────────────────

/** Metros até um inimigo em que ninguém troca a arma por uma granada. */
const BESIDE_M = 7;
/** Alguém do outro lado colado nele, e sem parede no meio. */
const beset = (st: Stage, s: Sim, b: Bot): boolean =>
  s.bots.some((e) => e.alive && e.side !== b.side && exact.hypot(e.x - b.x, e.z - b.z) < BESIDE_M && st.world.maySee(b.cell, e.cell));

/** Procura o arco: de onde está ou, se vem correndo, de uns passos adiante. Achou: tira a granada e mira. */
function prepare(st: Stage, s: Sim, b: Bot, near: number): boolean {
  const toss = b.toss!;
  if (s.t > toss.by || !b.nades.includes(toss.kind)) {
    b.toss = null;
    return false;
  }
  // Com alguém colado, a arma fica na mão. A da jogada sai se há parede entre os dois: é para o outro lado dela que foi ensaiada.
  if (s.t < toss.at || b.hop || b.reloading || (near < BESIDE_M && (toss.pro?.until !== KEPT || beset(st, s, b)))) return false;
  if (toss.pro) {
    // Arremesso das demos: vai até o lugar certo. `at` só ganha hora quando ele chega.
    b.toss = { ...toss, at: NOT_THERE, jump: toss.pro.air, pull: (toss.pro.run >= RUNNING ? 3 : 1.2) + roll(s) * (b.side === 'TR' ? 6 : 10) };
    b.mode = 'toss';
    b.peek = null;
    b.refuge = toss.pro.cell;
    b.stepAt = 0;
    b.sneak = false;
    return true;
  }
  const far = exact.hypot(toss.x - b.x, toss.z - b.z);
  const run = b.mode === 'go' && !b.wait && !b.arrived && speedOf(b) > 1.5;
  const leaps = b.side === 'TR' ? { smoke: 0.6, flash: 0.4, he: 0.15, molotov: 0.15 } : { smoke: 0.12, flash: 0.15, he: 0.1, molotov: 0.1 };
  let jump = far > 12 && roll(s) < leaps[toss.kind];
  const [dx, dz] = [b.stepX - b.x, b.stepZ - b.z];
  const d = exact.hypot(dx, dz) || 1;
  const lead = run ? Math.min(d, NADE_TOP * WINDUP) : 0;
  const arcOf = (leaps: boolean) => solveThrow(st, b.x + (dx / d) * lead, b.y + eyeHeight(0) + (leaps ? LEAP_UP : 0), b.z + (dz / d) * lead, toss, leaps ? LEAP_SPEEDS : run ? RUN_SPEEDS : SPEEDS);
  let arc = arcOf(jump);
  // De um jeito não dá: tenta do outro.
  if (!arc && far > 12) arc = arcOf((jump = !jump));
  // Sem arco daqui: tenta de novo mais adiante no caminho.
  if (!arc) {
    b.toss = { ...toss, at: s.t + 0.45 };
    return false;
  }
  b.toss = { ...toss, yaw: arc.yaw, pitch: arc.pitch, speed: arc.speed, run, jump, at: s.t + (run ? between(s, WINDUP, 1.3) : WINDUP) };
  b.mode = 'toss';
  b.peek = null;
  draw(s, b, toss.kind, 0.2);
  aim(s, b, b.toss);
  return true;
}

/** Mira do arremesso: o rumo do alvo e a altura do arco. */
function aim(s: Sim, b: Bot, toss: Toss): void {
  const yaw = toss.run ? exact.atan2(toss.x - b.x, toss.z - b.z) : toss.yaw;
  const flat = exact.cos(toss.pitch) * 12;
  lookAt(b, b.x + exact.sin(yaw) * flat, b.y + eyeHeight(b.low) + exact.sin(toss.pitch) * 12, b.z + exact.cos(yaw) * flat, s.t + 0.3);
}

/** Hora de soltar de quem ainda não chegou ao ponto. Número comum, e não Infinity: a partida salva vira JSON. */
const NOT_THERE = 1e6;
/** Metros do ponto certo em que o arremesso das demos já sai: parado, ou passando na corrida. */
const SPOT_M = 0.4;
const PASS_M = 0.75;
/** Velocidade do corpo, em m/s, a partir da qual o arremesso é na corrida. */
const RUNNING = 2.5;
/** Quantos segundos antes da hora das demos ele já pode soltar, e quantos antes disso a mão puxa a granada. */
const SOON_SEC = 4;
const PULL_SEC = 0.5;

/** Leva o arremesso das demos até o fim. Devolve false enquanto ele ainda não saiu. */
function rehearse(st: Stage, s: Sim, b: Bot, toss: Toss, pro: LineUp): boolean {
  const left = exact.hypot(pro.x - b.x, pro.z - b.z);
  if (toss.at === NOT_THERE) {
    if (s.t > toss.by) return true;
    const passing = pro.run >= RUNNING;
    const way = st.world.local(pro.cell)[st.world.nodeOf[b.cell]];
    const early = pro.from < KEPT && s.t < pro.from - SOON_SEC;
    // Longe do ponto ou cedo demais nele, anda como quem atravessa o mapa: faca ou arma na mão e olho nos cantos.
    if (way > toss.pull! || (early && s.t < pro.from - SOON_SEC - PULL_SEC)) {
      carry(s, b, nearestEnemy(s, b), way > toss.pull!);
      skip(st, s, b, THINK);
      gaze(st, s, b);
      return false;
    }
    draw(s, b, toss.kind, 0.35);
    if (left > 2.4) face(b, exact.atan2(pro.x - b.x, pro.z - b.z), 0, s.t + 0.2);
    else face(b, pro.yaw, pro.pitch, s.t + 0.3);
    if (early) return false;
    if (passing ? left < PASS_M && s.t >= b.ready : left < SPOT_M && speedOf(b) < 0.8) b.toss = { ...toss, at: s.t + (passing ? 0 : between(s, 0.75, 1.3) * WINDUP) };
    else return false;
  }
  face(b, pro.yaw, pro.pitch, s.t + 0.4);
  const { at, jump } = b.toss!;
  if (s.t < at || s.t < b.ready) return false;
  if (jump) {
    if (leap(st.world, b)) note(s, { k: 'jump', t: s.t, by: b.i });
    b.toss = { ...b.toss!, jump: false, at: s.t + THINK };
    return false;
  }
  repeat(s, b, pro);
  return true;
}

function tossing(st: Stage, s: Sim, b: Bot): void {
  const { toss } = b;
  // Viu alguém, ou levou tiro no caminho: a granada fica para depois.
  const surprised = (b.foe >= 0 && s.t < (toss?.at ?? 0) - 0.15) || (toss?.at === NOT_THERE && s.t - b.hurtAt < 0.25 && b.hurtBy >= 0);
  if (toss?.pro && !surprised) {
    if (!rehearse(st, s, b, toss, toss.pro)) return;
  } else if (toss && !surprised) {
    aim(s, b, toss);
    if (s.t < toss.at) return;
    if (toss.jump) {
      // Pula, e solta quando já subiu.
      if (leap(st.world, b)) note(s, { k: 'jump', t: s.t, by: b.i });
      b.toss = { ...toss, jump: false, at: s.t + THINK };
      return;
    }
    const arc = solveThrow(st, b.x, b.y + eyeHeight(b.low), b.z, toss, b.hop ? LEAP_SPEEDS : toss.run ? RUN_SPEEDS : SPEEDS);
    // Correndo, o arco às vezes só aparece uns passos depois. Demorou, desiste.
    if (!arc && toss.run && s.t < toss.at + 1) return;
    if (arc) release(s, b, { ...toss, ...arc });
    else if (!toss.run) release(s, b, toss);
  }
  b.toss = null;
  b.mode = 'hold';
  b.until = s.t;
  b.lookUntil = s.t;
  draw(s, b, 'gun', surprised ? 0.6 : 0.7);
}
