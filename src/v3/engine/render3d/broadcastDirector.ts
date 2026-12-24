// O observador da transmissão: decide de quem é a tela e onde fica a câmera de canto, como num Major.
// Puro: sem three, sem DOM, com relógio próprio somado por `dt`. A cena entrega a partida e desenha o que ele escolher.
import type { PlayerRole, RoundPhase, Side } from '../../types.ts';
import { AngleSpring } from './angles.ts';
import { canSee } from './playerMotion.ts';
import { solidAt, solidBetween } from './solids.ts';
import type { Point3, SolidIndex } from './solids.ts';

export interface DirectorSnapshot {
  mode: 'POV' | 'CINEMATIC';
  focusPlayerId: string | null;
  focusPlayerNick: string | null;
  focusSide: Side | null;
  cameraLabel: string;
  reason: string;
  xrayActive: boolean;
  /** Que plano é: `mode` só diz se é o olho do jogador ou uma câmera de fora. */
  shot: 'ROLLOUT' | 'POV' | 'CORNER' | 'CHASE';
}

export interface DirectorUnit {
  id: string;
  nick: string;
  side: Side;
  role: PlayerRole;
  alive: boolean;
  /** Pés, na cena. */
  at: Point3;
  hasC4: boolean;
  /** Para onde ele olha, em radianos. 0 = +Z. */
  yaw?: number;
  /** Metros por segundo. Na calmaria, quem se mexe rende mais que quem está parado. */
  speed?: number;
  /** De faca na mão ninguém está para trocar tiro. */
  knife?: boolean;
  /** Com a cabeça dentro da fumaça: pelos olhos dele a tela fica toda branca. */
  smoked?: boolean;
  /** Rival numa partida contra gente: conta como alvo de quem está na tela, mas a câmera não vai até ele. */
  guest?: boolean;
}

export interface DirectorInput {
  /** Segundos reais desde o último quadro: o corte tem ritmo de TV também em 2x e 4x. */
  dt: number;
  round: number;
  phase: RoundPhase;
  /** Segundos de round na simulação. */
  elapsedSec: number;
  units: readonly DirectorUnit[];
  /** Disparos novos neste quadro: [atirador, alvo], índices de `units`; alvo -1 é bala na parede. */
  shots: readonly (readonly [number, number])[];
  /** Quem está abrindo o ângulo contra quem, antes do primeiro tiro. Índices de `units`; `star` é quem vai levar a melhor, quando já se sabe. */
  contacts?: readonly { tr: number; ct: number; in: number; star?: number }[];
  /** Todos os abates do round, na ordem. O diretor separa os novos. */
  kills: readonly { killerId: string; victimId: string }[];
  /** Onde a C4 está ou vai ser plantada. */
  bombAt: Point3;
  planting: boolean;
  defusing: boolean;
  /** Quem está com o kit na mão. Sem ele, vale o CT mais perto da bomba. */
  defuserId?: string | null;
  clutchId: string | null;
  /** Granadas que abriram neste quadro. */
  utility?: readonly Point3[];
  /** Chamada do banco, ou alguém que caiu nela: `id` novo pede a tela para este jogador. */
  call?: { id: string; index: number; reason: string } | null;
  /** O lado de quem está jogando. A partida é contada pelos olhos dele; sem isto a câmera não torce para ninguém. */
  own?: Side;
  /** Quem vai decidir o round em instantes: a tela é dele até o lance acabar. */
  spotlight?: Spotlight | null;
  xray?: boolean;
  /** Largura sobre altura da tela. */
  aspect?: number;
}

export interface Spotlight {
  index: number;
  /** O replay, visto de fora. */
  outside?: boolean;
  /** Onde quem faz e quem cai vão estar no instante do lance. O replay já sabe, e a câmera se põe para ele. */
  pair?: { star: Point3; victim: number; fall: Point3 } | null;
}

export interface CinematicCamera { position: Point3; target: Point3; fov: number }

/** Como um jogador aparece numa câmera: fração da altura da tela que ele ocupa, e se está inteiro no quadro. */
export interface Framing { share: number; inside: boolean }

export interface DirectorOptions {
  solids: SolidIndex;
  /** Unidades de cena por metro. */
  metre: number;
  /** Nomes dos lugares, para o rótulo da câmera. */
  places?: readonly { name: string; at: Point3 }[];
  /** Segunda testemunha da linha de visão, contra a malha desenhada: as caixas não cobrem o que está acima dos corredores. */
  clear?: (from: Point3, to: Point3) => boolean;
  /** 0..1: fumaça no ponto. Lente dentro dela é tela branca. */
  haze?: (at: Point3) => number;
}

export const ROLLOUT_SECONDS = 3.5;
/** Tempo mínimo de cada plano: curto na trocação, longo na calmaria. */
export const HOLD_SECONDS: readonly [number, number] = [2.8, 4];
/** Altura da câmera de canto, em metros acima do chão da ação. */
export const CINEMATIC_HEIGHT_M: readonly [number, number] = [3.6, 5.4];
/** Fração da altura da tela que o jogador em foco ocupa numa câmera de fora: abaixo é um ponto, acima tampa a ação. */
export const FOCUS_SHARE: readonly [number, number] = [0.08, 0.42];
const CORNER_SHARE = 0.21;
/** Câmera de ombro, em metros: atrás, acima do pé, e o mínimo antes de desistir do plano. */
const CHASE = { back: 3.9, up: 2.35, least: 2.1, fov: 62 };
/** Braço mais curto que isto e o corpo tampa a tela: a câmera troca de lado ou sai do plano. */
const CHASE_TIGHT_M = 1.7;
/** Fumaça acima disto num ponto da linha de visão e a câmera não enxerga através. */
const HAZE_LIMIT = 0.35;
/** Passo da amostragem da linha de visão e teto de amostras por linha. */
const HAZE_STEP_M = 1.2;
const HAZE_SAMPLES = 32;
/** Vão livre embaixo da câmera de canto, em metros. */
const ALOFT_M = 1.6;
/** O rollout abre como grua, alto e longe, e desce até a câmera de ombro. */
const CRANE = { back: 6.4, up: 3.95 };
/** Fora do eixo das costas, para ver a arma e o que há na frente dele. */
const CHASE_SIDES = [0.42, -0.42, 0.12, 0.85, -0.85];
/** A queda do jogador filmado fica na tela antes do corte para quem o matou. Pelos olhos dele, só o bastante para entender que caiu. */
export const DEATH_HOLD_SECONDS = 1.3;
export const POV_FALL_SECONDS = 0.7;
/** Quanto a tela prefere o time de quem joga. Menos que um duelo: o lance do rival ainda aparece quando nada nosso acontece. */
const OWN_LEAN = 12;
/** Um dos nossos a menos disto de trocar tiro já é ação. */
const SOON_SECONDS = 1.4;
/** Lados da câmera do replay em volta de quem está em primeiro plano, do melhor para o pior. */
const STAGE_SIDES = [0.42, -0.42, 0.24, -0.24, 0.66, -0.66, 0.95, -0.95];
/** Abaixo desta nota ninguém está em ação: o plano cansa mais cedo. */
const CALM = 26;
const BODY_M = 1.8;
/** Além disto um plano cansa, mesmo sem nada melhor. */
const TIRED_SECONDS = 8.5;
/** Nem um abate corta antes disto, a não ser a morte de quem está na tela. */
const FLASH_CUT_SECONDS = 1;
const HOT_SECONDS = 1.5;
/** O plant leva três segundos: a câmera chega no meio dele sem atropelar o plano que estava no ar. */
const HANDS_SECONDS = 1.6;
const DUEL_M = 28;
const CLOSE_M = 12;
/** Quem está a esta distância da granada já faz parte da entrada. */
const ENTRY_M = 26;
const CROWD_M = 17;
/** Quanto um plano novo precisa ser melhor que o atual. */
const MARGIN = 14;
const EYE_M = 1.55;
/** Tempo de tela que um jogador tem na calmaria antes de a câmera preferir os outros, em segundos. */
const FAIR_SHARE = 4;
/** A partir desta nota o lance manda, e o rodízio não opina. */
const DECISIVE = 34;
/** Parede a menos disto na linha dos olhos enche a tela: na calmaria, quem está de cara para ela perde `WALL_COST`. */
const WALL_M = 2.5;
const WALL_COST = 12;
/** O plano atual só dá lugar a um duelo que vai começar depois disto. Quem acabou de chegar a uma tela nova precisa de tempo para entendê-la. */
const ANTICIPATE_SECONDS = 2.2;
/** Com o tiro a menos de `SOON_SECONDS`, basta isto: perder o duelo é pior que um plano curto. */
const HURRY_SECONDS = 1.1;

type Kind = DirectorSnapshot['shot'];
/** `score` é o que está acontecendo com ele; `pull`, o que a câmera faz com isso, já com a preferência pelo nosso time. */
interface Choice { index: number; score: number; pull: number; reason: string }

/** Vivo, e a câmera pode ir até ele. */
const open = (u: DirectorUnit | undefined): u is DirectorUnit => Boolean(u?.alive && !u.guest);
const flat = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.z - b.z);
const far = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, (a.y - b.y) * 2, a.z - b.z);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (v: number) => v * v * (3 - 2 * v);

/** Projeta pés e cabeça na câmera. `metre` são unidades de cena por metro. */
export function frameOf(camera: CinematicCamera, feet: Point3, metre: number, aspect = 16 / 9): Framing {
  const { position: p, target: t, fov } = camera;
  const d = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) || 1;
  const f = { x: (t.x - p.x) / d, y: (t.y - p.y) / d, z: (t.z - p.z) / d };
  const side = Math.hypot(f.x, f.z) || 1e-6;
  const right = { x: -f.z / side, z: f.x / side };
  const up = { x: -f.x * f.y / side, y: side, z: -f.z * f.y / side };
  const half = Math.tan((fov * Math.PI) / 360);
  const [low, high] = [0, BODY_M].map((h) => {
    const v = { x: feet.x - p.x, y: feet.y + h * metre - p.y, z: feet.z - p.z };
    const depth = v.x * f.x + v.y * f.y + v.z * f.z;
    if (depth < 0.1 * metre) return null;
    return { x: (v.x * right.x + v.z * right.z) / depth / half / aspect, y: (v.x * up.x + v.y * up.y + v.z * up.z) / depth / half };
  });
  if (!low || !high) return { share: 0, inside: false };
  return { share: Math.abs(high.y - low.y) / 2, inside: [low, high].every((q) => Math.abs(q.x) < 0.92 && Math.abs(q.y) < 0.98) };
}

export class BroadcastDirector {
  private readonly solids: SolidIndex;
  private readonly metre: number;
  private readonly places: readonly { name: string; at: Point3 }[];
  private readonly clear: (from: Point3, to: Point3) => boolean;
  private readonly haze: (at: Point3) => number;
  private now = 0;
  private cutAt = 0;
  private hold = HOLD_SECONDS[0];
  private kind: Kind | null = null;
  private round: number | null = null;
  private killsSeen = 0;
  private focus = -1;
  /** Abate visto cedo demais para cortar: entra assim que o plano respirar. */
  private pending: { index: number; until: number } | null = null;
  private lastShot: number[] = [];
  private lastHit: number[] = [];
  private lastUtility = -99;
  private handsSeen = -1;
  private entrySeen = false;
  /** Última chamada do banco que já ganhou a tela. */
  private callSeen = '';
  /** Onde caiu a última granada. */
  private utilityAt: Point3 | null = null;
  /** Segundos recentes de tela de cada um; esvazia devagar quando a câmera sai dele. */
  private airtime: number[] = [];
  private povs = 0;
  private blocked = 0;
  private lookedAt = 0;
  private anchor: Point3 = { x: 0, y: 0, z: 0 };
  private drift = { x: 0, z: 0 };
  private aim: Point3 = { x: 0, y: 0, z: 0 };
  private aimSpeed: Point3 = { x: 0, y: 0, z: 0 };
  private fov = 50;
  private aspect = 16 / 9;
  /** Instante em que o jogador do plano caiu. */
  private fellAt: number | null = null;
  private readonly arm = { yaw: new AngleSpring(), side: 0, sideGoal: 0, length: 0, limit: Infinity, checked: -99, tight: 0 };
  /** O braço não cabe em lado nenhum: o plano acabou. */
  private cramped = false;
  /** O plano no ar é o do lance decisivo. */
  private shining = false;
  /** Câmera do replay: segue `on`, sempre virada para `yaw`, com a mira `ahead` à frente e `rise` acima dele. */
  private staged: { on: number; ahead: number; rise: number } | null = null;
  /** Segundos com a lente na fumaça, ou com o jogador da câmera de ombro dentro dela. */
  private fogged = 0;
  private pivot: Point3 = { x: 0, y: 0, z: 0 };
  private snap: DirectorSnapshot = {
    mode: 'CINEMATIC', focusPlayerId: null, focusPlayerNick: null, focusSide: null, cameraLabel: '', reason: '', xrayActive: true, shot: 'CORNER',
  };

  constructor({ solids, metre, places = [], clear = () => true, haze = () => 0 }: DirectorOptions) {
    this.solids = solids;
    this.metre = metre;
    this.places = places;
    this.clear = clear;
    this.haze = haze;
  }

  /** O mesmo objeto até o próximo corte: comparar por referência basta para saber se cortou. */
  get snapshot(): DirectorSnapshot { return this.snap; }
  /** Segundos do plano atual. */
  get age(): number { return this.now - this.cutAt; }

  /** Troca de clipe ou volta à transmissão: o próximo quadro abre um plano novo. */
  reset(): void {
    this.kind = this.round = this.pending = null;
    this.focus = -1;
    this.killsSeen = 0;
    this.lastShot = [];
    this.lastHit = [];
    this.lastUtility = -99;
    this.handsSeen = -1;
    this.entrySeen = false;
    this.airtime = [];
    this.povs = 0;
  }

  update(input: DirectorInput): DirectorSnapshot {
    this.now += input.dt;
    this.aspect = input.aspect ?? this.aspect;
    const fresh = this.round !== input.round;
    if (fresh) {
      this.reset();
      this.round = input.round;
      // Entrando no meio do round, os abates antigos não são notícia.
      this.killsSeen = input.elapsedSec < ROLLOUT_SECONDS ? 0 : input.kills.length;
    }
    for (const [a, b] of input.shots) {
      this.lastShot[a] = this.now;
      if (b >= 0) this.lastHit[b] = this.now;
    }
    if (input.utility?.length) [this.lastUtility, this.utilityAt] = [this.now, input.utility[input.utility.length - 1]];
    input.units.forEach((_, i) => {
      this.airtime[i] = Math.max(0, (this.airtime[i] ?? 0) + (i === this.focus ? input.dt : -input.dt * 0.25));
    });
    const news = input.kills.slice(this.killsSeen);
    this.killsSeen = input.kills.length;

    if (this.kind === null) {
      if (input.phase === 'setup' && input.elapsedSec < ROLLOUT_SECONDS) this.openRound(input);
      if (this.kind === null && input.spotlight && input.units[input.spotlight.index]?.alive) this.shine(input, input.spotlight);
      if (this.kind === null) this.next(input);
    } else this.direct(input, news);
    this.track(input);

    const xrayActive = input.xray ?? true;
    if (this.snap.xrayActive !== xrayActive) this.snap = { ...this.snap, xrayActive };
    return this.snap;
  }

  /** Câmera do plano aberto. Só vale com `mode === 'CINEMATIC'`. */
  camera(): CinematicCamera {
    if (this.kind === 'CHASE' || this.kind === 'ROLLOUT') return { position: { ...this.anchor }, target: { ...this.aim }, fov: this.fov };
    // Trilho lento de ponta a ponta do plano: chega sem parar de repente.
    const t = clamp(this.age / TIRED_SECONDS, 0, 1);
    const k = Math.sin((t - 0.5) * Math.PI);
    return {
      position: { x: this.anchor.x + this.drift.x * k, y: this.anchor.y, z: this.anchor.z + this.drift.z * k },
      target: { ...this.aim }, fov: this.fov,
    };
  }

  // ── Corte ──

  private direct(input: DirectorInput, news: DirectorInput['kills']): void {
    const { units, own, spotlight } = input;
    const hot = (i: number) => this.now - (this.lastShot[i] ?? -99) < HOT_SECONDS;
    const indexOf = (id: string) => units.findIndex((u) => u.id === id);

    // O lance que decide o round: a câmera chega antes dele, e nada a tira de lá.
    if (spotlight && units[spotlight.index]?.alive) return this.shine(input, spotlight);

    // 1. Abate: a tela é de quem matou, na hora. O do rival só interessa a quem viu o seu cair, e se nenhum dos nossos está brigando.
    const fighting = own !== undefined && units.some((u, i) => open(u) && u.side === own && (hot(i) || input.contacts?.some((c) => c.in < SOON_SECONDS && (c.tr === i || c.ct === i))));
    for (const k of news) {
      const killer = indexOf(k.killerId);
      if (own && units[killer]?.side !== own && (fighting || k.victimId !== units[this.focus]?.id)) continue;
      if (open(units[killer])) this.pending = { index: killer, until: this.now + DEATH_HOLD_SECONDS + 0.4 };
    }
    const lost = this.focus >= 0 && !open(units[this.focus]);
    if (lost) {
      // A queda é o plano: fica até o corpo assentar.
      this.fellAt ??= this.now;
      if (this.now - this.fellAt < (this.kind === 'POV' ? POV_FALL_SECONDS : DEATH_HOLD_SECONDS)) return;
    }
    if (this.pending && (this.pending.until < this.now || !open(units[this.pending.index]))) this.pending = null;
    if (this.pending) {
      const { index } = this.pending;
      const watching = this.kind === 'POV' && this.focus === index;
      // Quem está na tela no meio do próprio duelo não perde a câmera para um abate do outro lado do mapa.
      const busy = (this.kind === 'POV' || this.kind === 'CHASE') && !lost && hot(this.focus);
      if (watching || busy) this.pending = null;
      else if (lost || this.age >= FLASH_CUT_SECONDS) {
        this.pending = null;
        return this.cutToPlayer(input, index, `Abate de ${units[index].nick}`);
      }
    }
    if (lost) return this.next(input);

    // 2. O rollout termina no primeiro contato ou no fim do tempo.
    if (this.kind === 'ROLLOUT') {
      const peek = this.peeker(input);
      if (peek && this.age >= 1) return this.cutToPlayer(input, peek.index, peek.reason);
      if (this.age < ROLLOUT_SECONDS && !input.shots.length && !this.lostSight) return;
      const opener = this.opener(input);
      if (opener >= 0) this.cutToPlayer(input, opener, input.shots.length ? 'Primeiro contato' : `${units[opener].nick} chega primeiro no contato`);
      else this.next(input);
      return;
    }

    // 3. Tiroteio à queima-roupa não espera o plano acabar.
    if (this.age >= 1) {
      const busy = (this.kind === 'POV' || this.kind === 'CHASE') && hot(this.focus);
      const brawl = busy ? undefined : input.shots.find(([a, b]) => open(units[a]) && units[b] && a !== this.focus && b !== this.focus && far(units[a].at, units[b].at) < CLOSE_M * this.metre);
      if (brawl) return this.cutToPlayer(input, brawl[0], `${units[brawl[0]].nick} em duelo à queima-roupa`);
    }

    // A câmera chega antes do tiro: corta para quem está abrindo o ângulo.
    if (this.age >= HURRY_SECONDS && !hot(this.focus) && !input.contacts?.some((c) => c.tr === this.focus || c.ct === this.focus)) {
      const peek = this.peeker(input);
      if (peek && (this.age >= ANTICIPATE_SECONDS || peek.in < SOON_SECONDS)) return this.cutToPlayer(input, peek.index, peek.reason);
    }

    // A chamada do banco vira imagem: a tela vai para quem cumpre a ordem. No meio de um tiroteio, espera ele acabar.
    const { call } = input;
    if (call && call.id !== this.callSeen && open(units[call.index]) && !hot(this.focus)) {
      this.callSeen = call.id;
      if (this.cutToChase(input, call.index, call.reason) || this.cutToCorner(input, call.index, call.reason)) return;
      return this.cutToPlayer(input, call.index, call.reason);
    }

    // Plant e defuse são o round: a câmera de fora mostra o jogador agachado na bomba, uma vez por tentativa.
    const hands = this.handsOnBomb(input);
    if (hands !== this.handsSeen && !hot(this.focus) && this.age >= (hands >= 0 ? HANDS_SECONDS : 0)) {
      this.handsSeen = hands;
      if (hands >= 0) {
        const reason = `${units[hands].nick} ${input.planting ? 'plantando' : 'desarmando'}`;
        if (this.cutToCorner(input, hands, reason) || this.cutToChase(input, hands, reason)) return;
        return this.cutToPlayer(input, hands, reason);
      }
    }

    // A execução prometida aparece: quando as granadas caem com o time na porta, a tela vai para a entrada.
    if (input.phase === 'execute' && !this.entrySeen && hands < 0 && this.now - this.lastUtility < 3 && !hot(this.focus) && this.age >= FLASH_CUT_SECONDS) {
      const entry = this.entryMan(units);
      if (entry >= 0) {
        this.entrySeen = true;
        const reason = 'Entrada com utilitárias';
        if (this.cutToCorner(input, entry, reason) || this.cutToChase(input, entry, reason)) return;
      }
    }

    // 4. Parede na frente da lente, ou fumaça em volta dos olhos: não há plano para segurar.
    if (this.kind !== 'POV' && this.lostSight) return this.next(input);
    if (this.kind === 'POV' && units[this.focus].smoked && this.age >= FLASH_CUT_SECONDS) return this.next(input);
    if (this.age < this.hold) return;

    const best = this.rank(input)[0];
    if (!best) return;
    if (this.kind === 'POV') {
      const current = this.score(input, this.focus);
      const better = best.index !== this.focus && best.pull > current.pull + MARGIN;
      // Corredor vazio na tela cansa logo: a câmera de fora mostra quem está correndo.
      if (!better && current.score >= CALM && this.age < TIRED_SECONDS) return;
    } else if (this.kind === 'CHASE' && hot(this.focus) && this.age < TIRED_SECONDS) return;
    else if (best.score < CALM && this.age < TIRED_SECONDS * 0.6) return;
    this.next(input);
  }

  /** A tela é de quem decide: pelos olhos dele, ou de fora quando é replay. Um corte só. */
  private shine(input: DirectorInput, { index, outside, pair }: Spotlight): void {
    this.pending = null;
    if (this.focus === index && (outside ? this.shining && (this.staged || !this.lostSight) : this.kind === 'POV')) return;
    const reason = 'Lance decisivo';
    if (outside && !(this.shining && this.focus === index && this.kind === 'POV')
      && ((pair && this.stage(input, index, reason, pair)) || this.cutToChase(input, index, reason) || this.cutToCorner(input, index, reason))) this.shining = true;
    else {
      this.cutToPlayer(input, index, reason);
      this.shining = true;
    }
  }

  /**
   * Põe a câmera onde os dois vão aparecer no instante do lance: por cima do ombro de quem atira ou, sem espaço ali, por
   * cima do ombro de quem cai.
   */
  private stage(input: DirectorInput, index: number, reason: string, { star, victim, fall }: NonNullable<Spotlight['pair']>): boolean {
    const m = this.metre;
    const chest = (p: Point3) => ({ x: p.x, y: p.y + 1.2 * m, z: p.z });
    const turn = Math.atan2(fall.x - star.x, fall.z - star.z);
    const gap = Math.max(1e-6, flat(star, fall));
    const ahead = clamp(gap * 0.3, 1.7 * m, 5 * m);
    let best: { on: number; yaw: number; side: number; length: number; rise: number; value: number } | null = null;
    for (const [k, [on, at, other, yaw]] of ([[index, star, fall, turn], [victim, fall, star, turn + Math.PI]] as const).entries()) {
      const rise = 1.3 * m + (other.y - at.y) * Math.min(1, ahead / gap);
      const aim = { x: at.x + Math.sin(yaw) * ahead, y: at.y + rise, z: at.z + Math.cos(yaw) * ahead };
      for (const [n, side] of STAGE_SIDES.entries()) {
        const { head, tip, full } = this.armTip(at, 0, yaw + side);
        const length = this.reach(head, tip, full, false);
        const value = length / full - n * 0.05 - k * 0.45;
        if (length < CHASE.least || (best && value <= best.value)) continue;
        const t = length / full;
        const lens = { x: head.x + (tip.x - head.x) * t, y: head.y + (tip.y - head.y) * t, z: head.z + (tip.z - head.z) * t };
        const view = { position: lens, target: aim, fov: CHASE.fov };
        if (![star, fall].every((p) => frameOf(view, p, m, this.aspect).inside && this.sees(lens, chest(p)) && this.clear(lens, chest(p)))) continue;
        best = { on, yaw, side, length, rise, value };
      }
    }
    if (!best || !input.units[best.on]) return false;
    const { on, yaw, side, length, rise } = best;
    this.arm.yaw.snap(yaw);
    Object.assign(this.arm, { side, sideGoal: side, length, limit: Infinity, checked: this.now, tight: 0 });
    this.pivot = { ...input.units[on].at };
    this.fov = CHASE.fov;
    this.cut('CHASE', input, index, `3ª pessoa ${input.units[index].nick}`, reason, 4.2);
    this.staged = { on, ahead, rise };
    this.aim = this.stageAim(input.units[on].at);
    this.aimSpeed = { x: 0, y: 0, z: 0 };
    this.poseArm(0);
    return true;
  }

  private stageAim(at: Point3): Point3 {
    const { ahead, rise } = this.staged!;
    return { x: at.x + Math.sin(this.arm.yaw.value) * ahead, y: at.y + rise, z: at.z + Math.cos(this.arm.yaw.value) * ahead };
  }

  /** Parede na lente ou foco fora do quadro por tempo demais. */
  private get lostSight(): boolean { return (this.blocked > 0.45 && this.age > 1) || this.cramped || this.fogged > 0.15; }

  /** O melhor plano para agora, sem repetir o que está no ar. */
  private next(input: DirectorInput): void {
    const { units } = input;
    const ranked = this.rank(input);
    if (!ranked.length) return;
    const best = ranked[0];
    const crowd = units.filter((u, i) => u.alive && this.now - (this.lastShot[i] ?? -99) < 2.2 && far(u.at, units[best.index].at) < CROWD_M * this.metre).length;
    // Entrada é quem está chegando onde as granadas caem. Com o time ainda longe, a câmera mostraria gente andando.
    const entry = this.now - this.lastUtility < 3 ? this.entryMan(units) : -1;
    const smoked = this.kind === 'POV' && Boolean(units[this.focus]?.smoked);
    const objective = input.planting || input.defusing || input.clutchId !== null;
    const calm = best.score < CALM;
    if (this.kind === 'POV' || this.kind === null) {
      const crowded = !objective && (crowd >= 3 || entry >= 0);
      if (crowded && this.cutToCorner(input, crowd >= 3 ? best.index : entry, crowd >= 3 ? 'Trocação aberta' : 'Entrada com utilitárias')) return;
      if (this.kind === 'POV' && (crowded || calm || smoked || this.povs >= 2 || (best.index === this.focus && this.age >= TIRED_SECONDS))) {
        const reason = calm ? (input.phase === 'postplant' ? `${units[best.index].nick} no pós-plant` : `${units[best.index].nick} ${(units[best.index].speed ?? 5) > 1.2 ? 'avançando' : 'segurando posição'}`) : best.reason;
        if (!units[best.index].smoked && this.cutToChase(input, best.index, reason)) return;
        if (!objective && this.cutToCorner(input, best.index, input.phase === 'postplant' ? 'Pós-plant' : 'Leitura de mapa')) return;
      }
    }
    // Plano gasto e ninguém melhor: outro jogador, para a tela não congelar.
    const again = this.kind === 'POV' && best.index === this.focus && (calm || smoked || this.age >= TIRED_SECONDS);
    const pick = again ? ranked[1] ?? best : best;
    this.cutToPlayer(input, pick.index, pick.reason);
  }

  /** O TR vivo mais perto da última granada, se já está na entrada e com alguém do lado. -1 sem ninguém: lurker sozinho não é entrada. */
  private entryMan(units: DirectorInput['units']): number {
    let [man, least] = [-1, ENTRY_M * this.metre];
    units.forEach((u, i) => {
      if (!this.utilityAt || !open(u) || u.side !== 'TR') return;
      const d = far(u.at, this.utilityAt);
      if (!units.some((o, j) => j !== i && o.alive && o.side === 'TR' && far(o.at, u.at) < CROWD_M * this.metre)) return;
      if (d < least) [man, least] = [i, d];
    });
    return man;
  }

  private cut(kind: Kind, input: DirectorInput, index: number, cameraLabel: string, reason: string, hold: number): void {
    const u = input.units[index];
    this.kind = kind;
    this.focus = index;
    this.cutAt = this.now;
    this.hold = hold;
    this.blocked = 0;
    this.cramped = false;
    this.shining = false;
    this.staged = null;
    this.fogged = 0;
    this.fellAt = null;
    this.povs = kind === 'POV' ? this.povs + 1 : 0;
    this.snap = {
      mode: kind === 'POV' ? 'POV' : 'CINEMATIC', focusPlayerId: u?.id ?? null, focusPlayerNick: u?.nick ?? null, focusSide: u?.side ?? null,
      cameraLabel, reason, xrayActive: input.xray ?? true, shot: kind,
    };
  }

  private cutToPlayer(input: DirectorInput, index: number, reason: string): void {
    if (this.kind === 'POV' && this.focus === index) {
      // O mesmo jogador não é corte: só renova o plano.
      this.cutAt = this.now;
      return;
    }
    const heat = clamp(this.score(input, index).score / 90, 0, 1);
    this.cut('POV', input, index, `POV ${input.units[index].nick}`, reason, HOLD_SECONDS[1] + (HOLD_SECONDS[0] - HOLD_SECONDS[1]) * heat);
  }

  private cutToCorner(input: DirectorInput, index: number, reason: string): boolean {
    const centre = this.actionCentre(input, index);
    const spot = this.findAnchor(centre, input.units);
    if (!spot) return false;
    this.place(spot, centre, input.units[index].at);
    this.cut('CORNER', input, index, `Câmera ${this.placeName(centre)}`, reason, 3.4);
    return true;
  }

  private openRound(input: DirectorInput): void {
    // A saída que aparece é a do time de quem joga.
    const side = input.own ?? (input.units.some((u) => u.guest && u.side === 'TR') ? 'CT' : 'TR');
    const runners = input.units.map((u, i) => ({ u, i })).filter(({ u }) => open(u) && u.side === side);
    if (!runners.length) return;
    const mid = this.centroid(runners.map(({ u }) => u.at));
    // O homem do meio do grupo: a câmera segue gente, não um ponto vazio.
    const lead = runners.reduce((a, b) => (flat(a.u.at, mid) <= flat(b.u.at, mid) ? a : b));
    if (!this.startArm(input, lead.i, true)) {
      const spot = this.findAnchor(lead.u.at, input.units);
      if (!spot) return;
      // Spawn apertado: tripé no canto, sem grua.
      this.place(spot, lead.u.at, lead.u.at);
      this.cut('CORNER', input, lead.i, `Rollout ${this.placeName(lead.u.at)}`, 'Saída do spawn', ROLLOUT_SECONDS);
      return;
    }
    this.cut('ROLLOUT', input, lead.i, `Rollout ${this.placeName(lead.u.at)}`, 'Saída do spawn', ROLLOUT_SECONDS);
  }

  private cutToChase(input: DirectorInput, index: number, reason: string): boolean {
    if (!this.startArm(input, index, false)) return false;
    this.cut('CHASE', input, index, `3ª pessoa ${input.units[index].nick}`, reason, 4.2);
    return true;
  }

  // ── Câmera de ombro ──

  /** Quanto do braço cabe entre a cabeça e a lente, em metros: caixas sempre, malha quando `mesh`. */
  private reach(head: Point3, to: Point3, full: number, mesh: boolean): number {
    for (const k of [1, 0.88, 0.76, 0.64, 0.52, 0.4]) {
      const p = { x: head.x + (to.x - head.x) * k, y: head.y + (to.y - head.y) * k, z: head.z + (to.z - head.z) * k };
      if (this.sees(head, p, 0.22) && this.lensFree(p) && (!mesh || this.clear(head, p))) return full * k;
    }
    return 0;
  }

  private armOf(crane: number): { back: number; up: number } {
    return { back: CHASE.back + (CRANE.back - CHASE.back) * crane, up: CHASE.up + (CRANE.up - CHASE.up) * crane };
  }

  /** Ponta do braço cheio e o ombro de onde ele sai. */
  private armTip(feet: Point3, crane: number, yaw = this.arm.yaw.value + this.arm.side): { head: Point3; tip: Point3; full: number } {
    const m = this.metre;
    const { back, up } = this.armOf(crane);
    const head = { x: feet.x, y: feet.y + EYE_M * m, z: feet.z };
    return { head, tip: { x: feet.x - Math.sin(yaw) * back * m, y: feet.y + up * m, z: feet.z - Math.cos(yaw) * back * m }, full: Math.hypot(back, up - EYE_M) };
  }

  /** Escolhe o lado livre atrás do jogador. false = não cabe câmera ali. */
  private startArm({ units }: DirectorInput, index: number, crane: boolean): boolean {
    const u = units[index];
    const yaw = u.yaw ?? 0;
    let best = { side: 0, length: 0, value: 0 };
    // Plano que morre na próxima parede não vale o corte: o braço tem de caber também um segundo à frente.
    const soon = crane ? u.at : this.ahead(u, 1);
    for (const [n, side] of CHASE_SIDES.entries()) {
      const { head, tip, full } = this.armTip(u.at, Number(crane), yaw + side);
      const later = this.armTip(soon, Number(crane), yaw + side);
      const length = Math.min(this.reach(head, tip, full, true), this.reach(later.head, later.tip, later.full, false));
      const k = length / full;
      if (this.hazy({ x: head.x + (tip.x - head.x) * k, y: head.y + (tip.y - head.y) * k, z: head.z + (tip.z - head.z) * k }, head)) continue;
      const value = k - n * 0.06;
      if (value > best.value) best = { side, length, value };
    }
    if (best.length < (crane ? 5.6 : CHASE.least)) return false;
    this.arm.yaw.snap(yaw);
    Object.assign(this.arm, { side: best.side, sideGoal: best.side, length: best.length, limit: Infinity, checked: this.now, tight: 0 });
    this.pivot = { ...u.at };
    this.fov = CHASE.fov;
    this.aim = this.chaseAim(u, units, crane);
    this.aimSpeed = { x: 0, y: 0, z: 0 };
    this.poseArm(Number(crane));
    return true;
  }

  /** Olha um pouco à frente dele: o corpo fica no terço de baixo e o caminho aparece. Na saída, olha para o grupo. */
  private chaseAim(u: DirectorUnit, units: readonly DirectorUnit[], crane: boolean): Point3 {
    const m = this.metre;
    const ahead = u.alive ? 1.7 * m : 0;
    const aim = { x: u.at.x + Math.sin(this.arm.yaw.value) * ahead, y: u.at.y + (u.alive ? 1.3 : 0.6) * m, z: u.at.z + Math.cos(this.arm.yaw.value) * ahead };
    if (!crane) return aim;
    const mid = this.centroid(units.filter((o) => o.alive && o.side === u.side && far(o.at, u.at) < 8 * m).map((o) => o.at));
    return { x: aim.x * 0.6 + mid.x * 0.4, y: aim.y - 0.3 * m, z: aim.z * 0.6 + mid.z * 0.4 };
  }

  private poseArm(crane: number): void {
    const { head, tip, full } = this.armTip(this.pivot, crane);
    const k = clamp(this.arm.length / full, 0, 1);
    this.anchor = { x: head.x + (tip.x - head.x) * k, y: head.y + (tip.y - head.y) * k, z: head.z + (tip.z - head.z) * k };
  }

  private trackArm(input: DirectorInput): void {
    const { dt } = input;
    const { arm, pivot } = this;
    const { staged } = this;
    const u = input.units[staged?.on ?? this.focus];
    const crane = this.kind === 'ROLLOUT' ? 1 - ease(clamp(this.age / (ROLLOUT_SECONDS * 0.85), 0, 1)) : 0;
    if (!staged && u.alive && u.yaw !== undefined) arm.yaw.step(u.yaw, 0.75, dt);
    // Troca de lado em arco, como o operador que passa para o outro ombro.
    arm.side += (arm.sideGoal - arm.side) * (1 - Math.exp(-7 * dt));
    // Segue o pé com um fio de atraso; degrau de escada não balança a câmera.
    const k = 1 - Math.exp(-14 * dt);
    pivot.x += (u.at.x - pivot.x) * k;
    pivot.z += (u.at.z - pivot.z) * k;
    pivot.y += (u.at.y - pivot.y) * (1 - Math.exp(-7 * dt));
    const { head, tip, full } = this.armTip(pivot, crane);
    let room = this.reach(head, tip, full, false);
    if (this.now - arm.checked > 0.12) {
      arm.checked = this.now;
      const mesh = room > 0 ? this.reach(head, tip, full, true) : 0;
      arm.limit = mesh < room ? mesh : Infinity;
    }
    room = Math.min(room, arm.limit);
    // Encolhe rápido para não entrar na parede; estica devagar.
    arm.length = room < arm.length ? Math.max(room, arm.length - 16 * dt) : arm.length + (Math.min(room, full) - arm.length) * (1 - Math.exp(-2.6 * dt));
    this.poseArm(crane);
    if (this.kind !== 'CHASE' || staged) return;
    // Parede no ombro: o corpo encheria a tela. Primeiro o outro lado; sem lado livre, o plano acabou.
    // Olha meio segundo à frente: a parede que vem aí já conta, antes de o braço encolher até a nuca.
    const ahead = this.ahead(u);
    const soon = () => { const { head: h, tip: t, full: f } = this.armTip(ahead, 0); return this.reach(h, t, f, false); };
    arm.tight = arm.length < CHASE_TIGHT_M || soon() < CHASE_TIGHT_M ? arm.tight + dt : 0;
    if (arm.tight > 0.35) this.cramped = true;
    if (arm.tight === 0 || Math.abs(arm.sideGoal - arm.side) > 0.05) return;
    const free = this.freeSide([pivot, ahead]);
    if (free === null) this.cramped = true;
    else arm.sideGoal = free;
  }

  /** Onde o pé estará daqui a `seconds`, no passo de agora. */
  private ahead(u: DirectorUnit, seconds = 0.5): Point3 {
    const step = u.alive ? (u.speed ?? 0) * seconds * this.metre : 0;
    const yaw = u.yaw ?? this.arm.yaw.value;
    return { x: u.at.x + Math.sin(yaw) * step, y: u.at.y, z: u.at.z + Math.cos(yaw) * step };
  }

  /** Outro lado das costas onde o braço cabe quase inteiro agora e daqui a pouco, ou null. */
  private freeSide(feet: readonly Point3[]): number | null {
    const { arm } = this;
    let best: { side: number; length: number } | null = null;
    for (const side of CHASE_SIDES) {
      if (Math.abs(side - arm.sideGoal) < 0.05) continue;
      const length = Math.min(...feet.map((at) => {
        const { head, tip, full } = this.armTip(at, 0, arm.yaw.value + side);
        return this.reach(head, tip, full, true);
      }));
      if (length >= CHASE.least && (!best || length > best.length + 0.3)) best = { side, length };
    }
    return best?.side ?? null;
  }

  /** O jogador em foco no quadro atual. */
  framing(at: Point3): Framing {
    return frameOf(this.camera(), at, this.metre, this.aspect);
  }

  /** Quem abre o primeiro contato: entrada ou AWP mais perto de um inimigo; sem eles, quem estiver mais perto. */
  private opener({ units, shots }: DirectorInput): number {
    const shooter = shots.find(([a]) => open(units[a]));
    if (shooter) return shooter[0];
    let best = -1;
    let least = Infinity;
    units.forEach((u, i) => {
      if (!open(u)) return;
      const d = (this.nearestEnemy(units, i).distance / (u.role === 'ENTRY' || u.role === 'AWP' ? 1.8 : 1)) * (this.walled(u) ? 2 : 1);
      if (d < least) [best, least] = [i, d];
    });
    return best;
  }

  /** No contato que está para estourar, o nosso: ganhando ou perdendo, é dele que a partida fala. Sem torcida, quem abre, que é o que se mexe. */
  private peeker({ units, contacts = [], own }: DirectorInput): { index: number; in: number; reason: string } | null {
    const next = contacts.filter((c) => units[c.tr]?.alive && units[c.ct]?.alive).sort((a, b) => a.in - b.in)[0];
    if (!next) return null;
    const star = own ? (own === 'TR' ? next.tr : next.ct) : next.star ?? ((units[next.tr].speed ?? 1) >= (units[next.ct].speed ?? 0) ? next.tr : next.ct);
    const lead = open(units[star]) ? star : star === next.tr ? next.ct : next.tr;
    const [index, foe] = [lead, lead === next.tr ? next.ct : next.tr];
    return { index, in: next.in, reason: `${units[index].nick} abre o ângulo contra ${units[foe].nick}` };
  }

  // ── Pontuação ──

  private nearestEnemy(units: readonly DirectorUnit[], i: number): { index: number; distance: number } {
    let index = -1;
    let distance = Infinity;
    units.forEach((u, j) => {
      if (!u.alive || u.side === units[i].side) return;
      const d = far(u.at, units[i].at) / this.metre;
      if (d < distance) [index, distance] = [j, d];
    });
    return { index, distance };
  }

  private score(input: DirectorInput, i: number): Choice {
    const { units } = input;
    const u = units[i];
    if (!open(u)) return { index: i, score: -1, pull: -1, reason: '' };
    const mine = input.own === u.side, rival = input.own !== undefined && !mine;
    let score = u.role === 'ENTRY' ? 5 : u.role === 'AWP' ? 4 : 0;
    // Nada acontecendo com ele: sem motivo para dar.
    let reason = '';
    let weight = 0;
    const add = (value: number, why: string) => {
      score += value;
      if (value > weight) [weight, reason] = [value, why];
    };
    const fade = (at: number | undefined, span: number) => clamp(1 - (this.now - (at ?? -99)) / span, 0, 1);
    const enemy = this.nearestEnemy(units, i);
    if (enemy.distance < DUEL_M && !u.knife) {
      const near = 1 - enemy.distance / DUEL_M;
      if (canSee(u.at, units[enemy.index].at, this.solids, this.metre)) add(18 + near * 20, `${u.nick} encara ${units[enemy.index].nick}`);
      else add(near * 14, `${u.nick} perto do contato`);
    }
    const contact = input.contacts?.find((c) => c.tr === i || c.ct === i);
    if (contact) add(mine || (!rival && contact.star === i) ? 40 : 30, `${u.nick} abre o ângulo contra ${units[contact.tr === i ? contact.ct : contact.tr]?.nick}`);
    add(fade(this.lastShot[i], 2.4) * 46, `${u.nick} trocando tiro`);
    add(fade(this.lastHit[i], 2) * 16, `${u.nick} sob fogo`);
    // O último deles é a caça dos nossos: o drama está em quem procura.
    if (input.clutchId === u.id) add(rival ? 16 : 34, `Clutch de ${u.nick}`);
    if (input.planting && u.side === 'TR' && u.hasC4) add(rival ? 30 : 52, `${u.nick} plantando`);
    if (input.defusing && this.handsOnBomb(input) === i) add(56, `${u.nick} desarmando`);
    if (input.phase === 'execute' && u.side === 'TR') score += clamp(1 - flat(u.at, input.bombAt) / (30 * this.metre), 0, 1) * 10;
    if (input.phase === 'postplant') score += clamp(1 - flat(u.at, input.bombAt) / (30 * this.metre), 0, 1) * 8;
    // Quem está na fumaça só ganha a tela quando não sobra mais ninguém.
    if (u.smoked) score *= 0.2;
    return { index: i, score, pull: score + (mine ? OWN_LEAN : 0), reason };
  }

  /** Quem planta ou desarma agora. -1 sem ninguém. */
  private handsOnBomb({ units, planting, defusing, defuserId, bombAt }: DirectorInput): number {
    if (planting) return units.findIndex((u) => open(u) && u.side === 'TR' && u.hasC4);
    if (!defusing) return -1;
    if (defuserId) return units.findIndex((u) => open(u) && u.id === defuserId);
    let best = -1;
    units.forEach((u, i) => { if (open(u) && u.side === 'CT' && (best < 0 || flat(u.at, bombAt) < flat(units[best].at, bombAt))) best = i; });
    return best;
  }

  /** De cara para a parede: os olhos dele não têm o que mostrar. */
  private walled(u: DirectorUnit): boolean {
    if (u.yaw === undefined) return false;
    const eye = { x: u.at.x, y: u.at.y + EYE_M * this.metre, z: u.at.z };
    return !this.sees(eye, { x: eye.x + Math.sin(u.yaw) * WALL_M * this.metre, y: eye.y, z: eye.z + Math.cos(u.yaw) * WALL_M * this.metre });
  }

  /** Na calmaria a tela roda entre os dez: quem se mexe sobe, quem já apareceu bastante ou olha uma parede desce. */
  private rank(input: DirectorInput): Choice[] {
    const rotate = (c: Choice): Choice => {
      if (c.score < 0 || c.score >= DECISIVE) return c;
      const tired = clamp(((this.airtime[c.index] ?? 0) - FAIR_SHARE) * 4, 0, 24);
      const wall = this.walled(input.units[c.index]) ? WALL_COST : 0;
      const score = clamp(c.score + clamp((input.units[c.index].speed ?? 0) / 5, 0, 1) * 9 - tired - wall, 0, DECISIVE);
      return { ...c, score, pull: c.pull + score - c.score };
    };
    return input.units.map((_, i) => rotate(this.score(input, i))).filter((c) => c.score >= 0).sort((a, b) => b.pull - a.pull || a.index - b.index);
  }

  // ── Câmera de canto ──

  private centroid(points: readonly Point3[]): Point3 {
    const sum = points.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y, z: s.z + p.z }), { x: 0, y: 0, z: 0 });
    return { x: sum.x / points.length, y: sum.y / points.length, z: sum.z / points.length };
  }

  /** O foco puxado para quem está na mesma trocação: o plano enquadra o duelo, não um homem só. */
  private actionCentre({ units }: DirectorInput, index: number): Point3 {
    const focus = units[index];
    const near = units.filter((u, i) => i !== index && u.alive && far(u.at, focus.at) < CROWD_M * this.metre
      && (this.now - (this.lastShot[i] ?? -99) < 3 || this.now - (this.lastHit[i] ?? -99) < 3));
    if (!near.length) return { ...focus.at };
    const mid = this.centroid(near.map((u) => u.at));
    return { x: focus.at.x * 0.6 + mid.x * 0.4, y: focus.at.y * 0.6 + mid.y * 0.4, z: focus.at.z * 0.6 + mid.z * 0.4 };
  }

  private placeName(p: Point3): string {
    let best = 'geral';
    let least = Infinity;
    for (const { name, at } of this.places) {
      const d = far(at, p);
      if (d < least) [best, least] = [name, d];
    }
    return best;
  }

  /** A lente vê o ponto: raio fino contra as caixas. */
  private sees(from: Point3, to: Point3, radius = 0.1): boolean {
    const m = this.metre;
    return solidBetween(from, to, this.solids, { radius: radius * m, step: 0, height: 0.1 * m }) === null;
  }

  /** Lente dentro da fumaça, ou uma nuvem no meio do caminho até `to`. */
  private hazy(lens: Point3, to: Point3): boolean {
    // Amostra a cada HAZE_STEP_M: de 5 em 5 pontos fixos, uma nuvem cortada de raspão no meio de um plano longo passava entre dois deles.
    const steps = Math.min(HAZE_SAMPLES, Math.max(5, Math.ceil(far(lens, to) / (HAZE_STEP_M * this.metre))));
    for (let i = 0; i < steps; i++) {
      const k = (i / steps) * 0.95;
      if (this.haze({ x: lens.x + (to.x - lens.x) * k, y: lens.y + (to.y - lens.y) * k, z: lens.z + (to.z - lens.z) * k }) > HAZE_LIMIT) return true;
    }
    return false;
  }

  /** Nada logo abaixo da lente: câmera rente a um teto ou a um vagão enche a metade de baixo da tela com ele. */
  private aloft(p: Point3): boolean {
    const m = this.metre;
    return solidAt({ x: p.x, y: p.y - ALOFT_M * m, z: p.z }, this.solids, { radius: 0.7 * m, step: 0, height: (ALOFT_M - 0.3) * m }) === null;
  }

  private lensFree(p: Point3): boolean {
    const m = this.metre;
    return solidAt({ x: p.x, y: p.y - 0.35 * m, z: p.z }, this.solids, { radius: 0.45 * m, step: 0, height: 0.7 * m }) === null;
  }

  /** Um canto elevado com linha de visão limpa para a ação e para o máximo de jogadores vivos, ou null em lugar fechado. */
  findAnchor(centre: Point3, units: readonly DirectorUnit[] = []): Point3 | null {
    const m = this.metre;
    const chest = { x: centre.x, y: centre.y + 1.2 * m, z: centre.z };
    const close = units.filter((u) => u.alive && far(u.at, centre) < 22 * m);
    const options: { p: Point3; value: number }[] = [];
    for (const [k, radius] of [6.5, 5, 8.5].entries()) {
      for (const [h, height] of [4.2, 5.2, 3.6].entries()) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + k * 0.2;
          const p = { x: centre.x + Math.sin(a) * radius * m, y: centre.y + height * m, z: centre.z + Math.cos(a) * radius * m };
          if (!this.lensFree(p) || !this.aloft(p) || !this.sees(p, chest) || this.hazy(p, chest)) continue;
          const framed = close.filter((u) => this.sees(p, { x: u.at.x, y: u.at.y + 1.2 * m, z: u.at.z })).length;
          // Voltar ao mesmo canto parece replay: o próximo plano vem de outro lado.
          const stale = this.kind !== null && flat(p, this.anchor) < 4 * m ? 1.5 : 0;
          options.push({ p, value: framed * 1.1 - k * 0.35 - h * 0.3 - stale });
        }
      }
    }
    options.sort((a, b) => b.value - a.value);
    // O raio contra a malha é caro: só nos melhores, até o primeiro que passa.
    return options.slice(0, 24).find(({ p }) => this.clear(p, chest))?.p ?? null;
  }

  private place(anchor: Point3, centre: Point3, focus: Point3): void {
    const m = this.metre;
    this.anchor = anchor;
    this.aim = { x: centre.x, y: centre.y + 1.1 * m, z: centre.z };
    this.aimSpeed = { x: 0, y: 0, z: 0 };
    const d = flat(anchor, centre) || 1;
    // A lente fecha com a distância: quem está em foco ocupa sempre a mesma fatia da tela.
    const reach = Math.hypot(flat(anchor, focus), anchor.y - focus.y - 0.9 * m) / m;
    this.fov = clamp((Math.atan(BODY_M / (2 * reach * CORNER_SHARE)) * 360) / Math.PI, 34, 58);
    // Trilho de lado, se as duas pontas estiverem livres.
    const side = { x: -(centre.z - anchor.z) / d, z: (centre.x - anchor.x) / d };
    this.drift = { x: 0, z: 0 };
    for (const length of [1.8, 1, 0.5]) {
      const ends = [-1, 1].map((s) => ({ x: anchor.x + side.x * length * m * s, y: anchor.y, z: anchor.z + side.z * length * m * s }));
      if (!ends.every((p) => this.lensFree(p) && this.sees(anchor, p) && this.sees(p, this.aim) && this.clear(anchor, p) && this.clear(p, this.aim))) continue;
      this.drift = { x: side.x * length * m, z: side.z * length * m };
      break;
    }
  }

  /** A mira da câmera acompanha a ação com peso de tripé; a cada quarto de segundo confere se ainda a vê. */
  private track(input: DirectorInput): void {
    if (this.kind === null || this.kind === 'POV' || !input.units[this.focus] || input.dt <= 0) return;
    const arm = this.kind === 'CHASE' || this.kind === 'ROLLOUT';
    const focus = input.units[this.focus];
    let goal: Point3;
    if (arm) {
      this.trackArm(input);
      goal = this.staged ? this.stageAim(this.pivot) : this.chaseAim(focus, input.units, this.kind === 'ROLLOUT');
    } else {
      const centre = this.actionCentre(input, this.focus);
      goal = { x: centre.x, y: centre.y + 1.1 * this.metre, z: centre.z };
      // O duelo entra no quadro até onde o foco não sai dele.
      const { position, fov } = this.camera();
      if (!frameOf({ position, target: goal, fov }, focus.at, this.metre, this.aspect).inside) goal = { x: focus.at.x, y: focus.at.y + this.metre, z: focus.at.z };
    }
    const omega = 2 / (arm ? 0.22 : 0.5);
    const e = Math.exp(-omega * input.dt);
    for (const axis of ['x', 'y', 'z'] as const) {
      const change = this.aim[axis] - goal[axis];
      const temp = (this.aimSpeed[axis] + omega * change) * input.dt;
      this.aimSpeed[axis] = (this.aimSpeed[axis] - omega * temp) * e;
      this.aim[axis] = goal[axis] + (change + temp) * e;
    }
    if (this.now - this.lookedAt < 0.2) return;
    const span = Math.min(0.5, this.now - this.lookedAt);
    this.lookedAt = this.now;
    const head = { x: focus.at.x, y: focus.at.y + (focus.alive ? 1.35 : 0.4) * this.metre, z: focus.at.z };
    const { position } = this.camera();
    const { share, inside } = this.framing(focus.at);
    const seen = inside && share >= FOCUS_SHARE[0] && this.sees(position, head) && this.clear(position, head);
    this.blocked = seen ? 0 : this.blocked + span;
    // Fumaça não é parede para as caixas, mas a tela fica branca do mesmo jeito.
    const fog = this.hazy(position, head) || (arm && focus.alive && Boolean(focus.smoked));
    this.fogged = fog ? this.fogged + span : 0;
  }
}
