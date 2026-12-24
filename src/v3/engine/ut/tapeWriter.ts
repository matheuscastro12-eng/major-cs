// O que o servidor manda do round a cada jogador do PvP. Lê o registro que a engine acabou de gravar, guarda dez quadros por
// segundo e corta o que o time dele não vê: rival escondido, granada que ninguém viu passar, C4 caída longe de todos.
import type { LiveMatchState, Side } from '../../types.ts';
import { smoked } from '../cs/combat.ts';
import { F_FLAGS, F_HP, F_LOW, F_PITCH, F_VX, F_VZ, F_X, F_Y, F_YAW, F_Z, FRAME, HAND_SHIFT, SPOTTED } from '../cs/demo.ts';
import type { DemoEvent } from '../cs/demo.ts';
import type { DemoPop } from '../cs/playback.ts';
import { eyeHeight } from '../cs/guns.ts';
import type { Sim, Stage } from '../cs/state.ts';
import { BODY_BITS, HEAD_BYTES, packEvent, PLAYERS, RECORD_BYTES, SAMPLE_TICKS, toText, travels, wrap } from './tape.ts';
import type { Lance, TapeEvent, TapePacket } from './tape.ts';
import type { Sight } from './pvp.ts';

/** O que a engine gravou desde a última leitura, já arredondado, na ordem dela: vale para os dois lados. */
export interface Slice {
  round: number;
  /** Número do primeiro quadro, em décimos de segundo do round. */
  at: number;
  /** Quadros × dez jogadores × RECORD_BYTES. */
  raw: Uint8Array;
  /** Quem não tem o que esconder em cada quadro, um bit por jogador: à vista do outro lado, morto, ou com o round decidido. */
  open: Uint16Array;
  /** O mesmo a cada passo da engine, a partir de `tick`, para a hora de cada lance. */
  tick: number;
  each: Uint16Array;
  events: DemoEvent[];
  over: boolean;
}

const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, Math.round(v)));

function writePose(view: DataView, o: number, d: Float32Array, at: number, spin: number): void {
  view.setInt16(o, clamp(d[at + F_X] * 100, 32767), true);
  view.setInt16(o + 2, clamp(d[at + F_Y] * 100, 32767), true);
  view.setInt16(o + 4, clamp(d[at + F_Z] * 100, 32767), true);
  view.setInt8(o + 6, clamp(d[at + F_VX] * 20, 127));
  view.setInt8(o + 7, clamp(d[at + F_VZ] * 20, 127));
  view.setUint16(o + 8, Math.round((d[at + F_YAW] / (2 * Math.PI)) * 65536) & 0xffff, true);
  view.setInt16(o + 10, clamp(spin * 1000, 32767), true);
  view.setInt16(o + 12, clamp(d[at + F_PITCH] * 10000, 32767), true);
  view.setUint8(o + 14, Math.round(Math.max(0, Math.min(1, d[at + F_LOW])) * 255));
  const flags = d[at + F_FLAGS];
  // Um fio de vida não pode arredondar para morto.
  view.setUint16(o + 15, (flags & BODY_BITS) | (((flags >> HAND_SHIFT) & 7) << 6) | (Math.max(0, Math.ceil(d[at + F_HP])) << 9), true);
}

/** Lê e esvazia o registro da partida: no servidor ele nunca passa de um passo. Um por sala. */
export class RoundTape {
  private readonly yaw = new Float32Array(PLAYERS);
  private round = -1;

  take(m: LiveMatchState): Slice | null {
    const { sim } = m;
    const log = sim?.log;
    if (!sim || !log?.frames) return null;
    const { data, frames } = log;
    const tick = sim.tick - frames + 1;
    const over = m.roundPhase === 'ended';
    const each = new Uint16Array(frames);
    const first = Math.ceil(tick / SAMPLE_TICKS);
    const count = Math.floor(sim.tick / SAMPLE_TICKS) - first + 1;
    const raw = new Uint8Array(Math.max(0, count) * PLAYERS * RECORD_BYTES);
    const open = new Uint16Array(Math.max(0, count));
    const view = new DataView(raw.buffer);
    // Round novo: o giro do primeiro quadro não vem da mira do round passado.
    const turned = this.round !== m.round;
    this.round = m.round;
    for (let f = 0; f < frames; f++) {
      const n = (tick + f) / SAMPLE_TICKS - first;
      for (let i = 0; i < PLAYERS; i++) {
        const at = (f * PLAYERS + i) * FRAME;
        if (over || data[at + F_HP] <= 0 || data[at + F_FLAGS] & SPOTTED) each[f] |= 1 << i;
        const yaw = data[at + F_YAW];
        if (Number.isInteger(n) && n >= 0) writePose(view, (n * PLAYERS + i) * RECORD_BYTES, data, at, turned && f === 0 ? 0 : wrap(yaw - this.yaw[i]) * 30);
        this.yaw[i] = yaw;
      }
      if (n > -1) open[Math.ceil(n)] |= each[f];
    }
    const events = log.events.slice();
    log.frames = log.events.length = sim.frames = sim.events = 0;
    return count > 0 || events.length ? { round: m.round, at: first, raw, open, tick, each, events, over } : null;
  }
}

/** Metros em que uma granada abrindo é ouvida por quem não a vê, e em que o TR ouve a mão no kit. */
const POP_HEARD_M = 30;
const DEFUSE_HEARD_M = 45;
/** Quanto do risco da bala aparece quando ninguém vê quem atirou. */
const BLIND_TRACER_M = 4;
/** Metade do campo de visão do CS. */
const SEEN_COS = Math.cos(0.925);

interface Point { x: number; y: number; z: number }

/** Alguém vivo daquele lado tem o ponto à vista: no campo de visão, sem parede e sem fumaça no meio. */
function inSight({ world }: Stage, s: Sim, side: Side, p: Point, up: number): boolean {
  return s.bots.some((b) => {
    if (!b.alive || b.side !== side || s.t < b.blind) return false;
    const [dx, dz] = [p.x - b.x, p.z - b.z];
    const eye = b.y + eyeHeight(b.low);
    return dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw) > SEEN_COS * Math.hypot(dx, dz)
      && world.clear(b.x, eye, b.z, p.x, p.y + up, p.z) && !smoked(s, b.x, eye, b.z, p.x, p.y + up, p.z);
  });
}
const near = (s: Sim, side: Side, p: Point, metres: number) => s.bots.some((b) => b.alive && b.side === side && Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) < metres);

/** O round de um dos jogadores: guarda o que ele já recebeu e o que o time dele já viu. */
export class SeatTape {
  /** Onde começam os cinco dele na ordem da engine: 0 ou 5. */
  private readonly base: number;
  private readonly sent = new Uint8Array(PLAYERS * RECORD_BYTES);
  /** Quem já tem posição do lado de lá, e quem estava no último quadro. Um bit por jogador. */
  private known = 0;
  private here = 0;
  private round = -1;
  /** Número do último quadro. */
  private last = -1;
  /** Granadas do rival que o time já viu no ar, e de quem é cada uma. */
  private readonly flying = new Set<number>();
  private readonly owner = new Map<number, number>();
  /** Fumaça e fogo que ele conhece, e os do rival que ainda ninguém achou. */
  private readonly clouds = new Map<number, DemoPop>();
  private secret: DemoPop[] = [];
  /** Onde ele acha que a C4 está no chão, e se está plantada. */
  private bomb: (Point & { planted: boolean }) | null = null;
  /** Round decidido, ou o time dele inteiro no chão: não sobrou o que esconder dele. */
  private all = false;

  constructor(seat: 0 | 1) {
    this.base = seat * 5;
  }

  /** Jogador da engine na ordem de quem recebe: 0 a 4 são os dele. */
  private seat(i: number): number { return i < 0 ? -1 : (i + this.base) % PLAYERS; }
  private mine(i: number): boolean { return i >= 0 && this.seat(i) < 5; }

  /** O pedaço do round que este jogador recebe. Chame a cada passo, mesmo sem ninguém do outro lado: é aqui que o time dele descobre as coisas. */
  cut(slice: Slice, m: LiveMatchState, stage: Stage): TapePacket {
    const s = m.sim!;
    const fresh = slice.round !== this.round;
    if (fresh) {
      this.round = slice.round;
      this.known = this.here = 0;
      this.flying.clear();
      this.owner.clear();
      this.clouds.clear();
      this.secret = [];
      this.bomb = null;
    }
    const events: TapeEvent[] = [];
    const side = s.bots[this.base].side;
    this.all = slice.over || !s.bots.some((b) => b.alive && b.side === side);
    for (const e of slice.events) if (travels(e)) this.tell(e, slice, s, stage, side, events);
    this.discover(s, stage, side, events);
    return {
      ...(fresh ? { from: stage.world.metre } : {}), round: slice.round, at: slice.at, data: toText(this.frames(slice)),
      ...(events.length ? { events } : {}),
    };
  }

  /** O último quadro e o que está no chão, para quem voltou de uma queda ou perdeu um envio começar dali. null antes do primeiro. */
  still({ world }: Stage, t: number): TapePacket | null {
    if (this.last < 0) return null;
    const out = new Uint8Array(HEAD_BYTES + PLAYERS * RECORD_BYTES);
    let o = HEAD_BYTES;
    for (let p = 0; p < PLAYERS; p++) {
      if (!((this.here >> p) & 1)) continue;
      out.set(this.sent.subarray(p * RECORD_BYTES, (p + 1) * RECORD_BYTES), o);
      o += RECORD_BYTES;
    }
    new DataView(out.buffer).setUint32(0, this.here | (this.here << 16), true);
    this.known = this.here;
    const events = this.recap(t);
    return { from: world.metre, round: this.round, at: this.last, data: toText(out.subarray(0, o)), ...(events.length ? { events } : {}) };
  }

  private frames({ raw, open, at }: Slice): Uint8Array {
    const out = new Uint8Array(open.length * (HEAD_BYTES + PLAYERS * RECORD_BYTES));
    const view = new DataView(out.buffer);
    let o = 0;
    open.forEach((free, n) => {
      const head = o;
      let [here, moved] = [0, 0];
      o += HEAD_BYTES;
      for (let p = 0; p < PLAYERS; p++) {
        const i = this.seat(p);
        if (p >= 5 && !this.all && !((free >> i) & 1)) continue;
        here |= 1 << p;
        const from = (n * PLAYERS + i) * RECORD_BYTES;
        const to = p * RECORD_BYTES;
        let equal = ((this.known >> p) & 1) === 1;
        for (let k = 0; equal && k < RECORD_BYTES; k++) equal = this.sent[to + k] === raw[from + k];
        if (equal) continue;
        moved |= 1 << p;
        for (let k = 0; k < RECORD_BYTES; k++) out[o + k] = this.sent[to + k] = raw[from + k];
        o += RECORD_BYTES;
      }
      this.known |= moved;
      this.here = here;
      view.setUint16(head, here, true);
      view.setUint16(head + 2, moved, true);
    });
    this.last = at + open.length - 1;
    return out.subarray(0, o);
  }

  /** Conta de novo o que está no mapa. */
  private recap(t: number): TapeEvent[] {
    const list = [...this.clouds.values()].filter((c) => c.ends > t).map((c) => packEvent(c));
    if (this.bomb) list.push(packEvent({ k: this.bomb.planted ? 'planted' : 'drop', t, by: -1, x: this.bomb.x, y: this.bomb.y, z: this.bomb.z }));
    return list;
  }

  private tell(e: Lance, slice: Slice, s: Sim, stage: Stage, side: Side, out: TapeEvent[]): void {
    const free = (i: number) => this.all || this.mine(i) || ((slice.each[Math.max(0, Math.min(slice.each.length - 1, Math.round(e.t * 30) - slice.tick))] >> i) & 1) === 1;
    const by = 'by' in e ? this.seat(e.by) : -1;
    const push = (event: Lance) => out.push(packEvent(event));
    switch (e.k) {
      case 'shot': {
        const to = this.seat(e.to);
        if (free(e.by)) {
          if (e.to < 0 || free(e.to)) return void push({ ...e, by, to });
          // Acertou alguém que o time não vê, pela fumaça: a bala segue até a parede de trás, e não conta onde ele está.
          const wall = stage.world.hit(e.x, e.y, e.z, e.x + e.dx * 70, e.y + e.dy * 70, e.z + e.dz * 70);
          return void push({ ...e, by, to: -1, damage: 0, plate: false, d: (wall ?? 1) * 70, nx: 0, ny: 0, nz: 0 });
        }
        // De quem ninguém vê, só o fim do risco que chegou num dos nossos: o rumo ele sente, a distância não.
        if (!this.mine(e.to)) return undefined;
        const d = Math.min(e.d, BLIND_TRACER_M);
        return void push({ ...e, by: -1, to, x: e.x + e.dx * (e.d - d), y: e.y + e.dy * (e.d - d), z: e.z + e.dz * (e.d - d), d });
      }
      // Machucou quem o time não vê: ele só fica sabendo quando o encontrar.
      case 'hurt': return free(e.to) ? void push({ ...e, by: free(e.by) ? by : -1, to: this.seat(e.to) }) : undefined;
      case 'kill': return void push({ ...e, by, to: this.seat(e.to) });
      case 'throw':
        this.owner.set(e.id, e.by);
        if (!free(e.by)) return undefined;
        this.flying.add(e.id);
        return void push({ ...e, by });
      case 'arc': return this.flying.has(e.id) ? void push(e) : undefined;
      case 'pop':
        if (this.all || this.mine(this.owner.get(e.id) ?? -1) || this.flying.has(e.id) || near(s, side, e, POP_HEARD_M) || inSight(stage, s, side, e, 1.2)) return this.show(e, out);
        if (e.ends > s.t) this.secret.push(e);
        return undefined;
      case 'reload': return free(e.by) ? void push({ ...e, by }) : undefined;
      // O TR sabe da C4 dele; o CT, só do que alguém do time vê (discover). Plantada, os dois ouvem.
      case 'drop':
        if (side === 'CT') return undefined;
        this.bomb = { x: e.x, y: e.y, z: e.z, planted: false };
        return void push({ ...e, by });
      case 'pickup':
        if (side === 'CT') return undefined;
        this.bomb = null;
        return void push({ ...e, by });
      case 'planted':
        this.bomb = { x: e.x, y: e.y, z: e.z, planted: true };
        return void push({ ...e, by });
      case 'defused': case 'explode':
        if (e.k === 'explode') this.bomb = null;
        return void push({ ...e, by });
    }
  }

  private show(e: DemoPop, out: TapeEvent[]): void {
    if (e.ends > e.t) this.clouds.set(e.id, e);
    out.push(packEvent(e));
  }

  /** O que o time passou a ver desde o último envio: granada do rival no ar, nuvem que já estava lá, C4 no chão. */
  private discover(s: Sim, stage: Stage, side: Side, out: TapeEvent[]): void {
    const { all } = this;
    for (const n of s.nades) {
      if (this.mine(n.by) || this.flying.has(n.id) || !(all || inSight(stage, s, side, n, 0))) continue;
      this.flying.add(n.id);
      out.push(packEvent({ k: 'arc', t: s.t, id: n.id, kind: n.kind, x: n.x, y: n.y, z: n.z, vx: n.vx, vy: n.vy, vz: n.vz }));
    }
    this.secret = this.secret.filter((c) => {
      if (c.ends <= s.t) return false;
      if (!all && !inSight(stage, s, side, c, 1.2)) return true;
      this.show(c, out);
      return false;
    });
    for (const [id, c] of this.clouds) if (c.ends <= s.t) this.clouds.delete(id);
    if (side !== 'CT' || this.bomb?.planted) return;
    const real = s.bomb && !s.bomb.planted ? s.bomb : null;
    // Pegaram de volta, ou caiu em outro canto: ele só descobre quando alguém olha o lugar.
    if (this.bomb && (real?.x !== this.bomb.x || real.z !== this.bomb.z) && (all || inSight(stage, s, side, this.bomb, 0.3))) {
      out.push(packEvent({ k: 'pickup', t: s.t, by: -1, ...this.bomb }));
      this.bomb = null;
    }
    if (real && !this.bomb && (all || inSight(stage, s, side, real, 0.3))) {
      this.bomb = { x: real.x, y: real.y, z: real.z, planted: false };
      out.push(packEvent({ k: 'drop', t: s.t, by: -1, x: real.x, y: real.y, z: real.z }));
    }
  }

  /** O que o time dele sabe agora, para a mensagem da partida (pvp.ts). */
  sight({ world }: Stage, m: LiveMatchState): Sight {
    const s = m.sim;
    const sees = (i: number) => i < 5 || ((this.here >> i) & 1) === 1;
    const places = (kind: 'smoke' | 'molotov') => [...new Set([...this.clouds.values()].filter((c) => c.kind === kind && s && c.ends > s.t)
      .map((c) => world.landmarkOf(Math.max(0, world.below(c.x, c.z, c.y, 1)))))];
    const defuser = m.units.findIndex((u) => u.id === m.defuserId);
    return {
      sees, place: (i) => (s ? world.landmarkOf(s.bots[this.seat(i)].cell) : ''), smokes: places('smoke'), fire: places('molotov').at(-1) ?? null,
      defuse: defuser >= 0 && (sees(this.seat(defuser)) || (!!s?.bomb && near(s, s.bots[this.base].side, s.bomb, DEFUSE_HEARD_M))),
    };
  }
}
