// Som em Web Audio: procedural, com gravações CC0 por cima nos tiros, passos e na C4. A UI chama; a engine nunca importa este módulo.
// Sem AudioContext (SSR, teste, navegador bloqueado) toda função vira um no-op silencioso.

import { assetUrl } from '../assets.ts';
import type { VenueThemeId } from '../data/tournaments.ts';
import type { WeaponId } from '../types.ts';

const STORAGE_KEY = 'rtm-v3-muted';
const VOLUME_KEY = 'rtm-v3-volume';
const MASTER_GAIN = 0.5;
const OPEN_HZ = 20000;
const MUFFLED_HZ = 620;

let context: AudioContext | null = null;
let master: GainNode | null = null;
/** Tudo que toca passa por aqui: aberto não muda nada, fechado abafa o jogo na câmera lenta. */
let veil: BiquadFilterNode | null = null;
let muffled = false;
let noise: AudioBuffer | null = null;
let muted = readMuted();
let volume = readVolume();

function readMuted(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function readVolume(): number {
  try {
    const saved = globalThis.localStorage?.getItem(VOLUME_KEY);
    const value = Number(saved ?? 1);
    return value >= 0 && value <= 1 ? value : 1;
  } catch {
    return 1;
  }
}

/** 0..1, por cima do mudo. */
export const getVolume = (): number => volume;

export function setVolume(value: number): void {
  volume = clamp01(value);
  try {
    globalThis.localStorage?.setItem(VOLUME_KEY, String(volume));
  } catch {
    // Modo privado: vale só para esta sessão.
  }
  try {
    if (context && master && !muted) master.gain.setTargetAtTime(MASTER_GAIN * volume, context.currentTime, 0.01);
  } catch {
    // Contexto fechado pelo navegador.
  }
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, value ? '1' : '0');
  } catch {
    // Modo privado: vale só para esta sessão.
  }
  try {
    // Corta também o que já está tocando.
    if (context && master) master.gain.setTargetAtTime(value ? 0 : MASTER_GAIN * volume, context.currentTime, 0.01);
  } catch {
    // Contexto fechado pelo navegador.
  }
  if (value) cancelSpeech();
  // Quem abriu a partida no mudo ouve a arena assim que liga o som.
  else if (wantedArena && !arenaNodes) startArenaAmbience(wantedArena.theme, wantedArena.crowd);
}

/** Devolve o novo estado: true = mudo. */
export function toggleMute(): boolean {
  setMuted(!muted);
  return muted;
}

interface Output {
  ctx: AudioContext;
  out: GainNode;
  now: number;
}

/** Teto da espera pelo serviço de som, em ms. Curto demais, com a máquina cheia, criava o contexto antes da hora e travava do mesmo jeito. */
const WAKE_CAP_MS = 6000;
/** Sons pedidos enquanto o serviço de som do navegador sobe; null depois que ele respondeu. */
let waking: ((output: Output) => void)[] | null = null;
let awake = false;

/**
 * O primeiro AudioContext para a página até o serviço de som do navegador subir: de 360 ms a mais de 1 s na abertura da partida.
 * Perguntar pelos dispositivos sobe o mesmo serviço sem travar e sem pedir permissão. Num clique o contexto nasce na hora:
 * alguns navegadores só liberam o som ali.
 */
function serviceUp(play: (output: Output) => void): boolean {
  if (awake || (typeof UIEvent !== 'undefined' && globalThis.event instanceof UIEvent)) return true;
  if (waking) {
    waking.push(play);
    return false;
  }
  const devices = globalThis.navigator?.mediaDevices;
  if (typeof devices?.enumerateDevices !== 'function') return (awake = true);
  waking = [play];
  const up = () => {
    if (awake) return;
    awake = true;
    const late = waking ?? [];
    waking = null;
    late.forEach(withAudio);
  };
  devices.enumerateDevices().then(up, up);
  setTimeout(up, WAKE_CAP_MS);
  return false;
}

let paused = false;
/** Segura tudo o que já está marcado para tocar, e solta de onde parou. */
export function pauseAudio(on: boolean): void {
  paused = on;
  if (context) void (on ? context.suspend() : context.resume()).catch(() => undefined);
}

/** O contexto nasce no primeiro som. */
function withAudio(play: (output: Output) => void): void {
  if (muted) return;
  try {
    if (!context) {
      if (!serviceUp(play)) return;
      const scope = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
      const Context = scope.AudioContext ?? scope.webkitAudioContext;
      if (!Context) return;
      context = new Context();
      master = context.createGain();
      master.gain.value = MASTER_GAIN * volume;
      veil = context.createBiquadFilter();
      veil.type = 'lowpass';
      veil.frequency.value = muffled ? MUFFLED_HZ : OPEN_HZ;
      master.connect(veil).connect(context.destination);
    }
    if (context.state === 'suspended' && !paused) void context.resume().catch(() => undefined);
    play({ ctx: context, out: master!, now: context.currentTime });
  } catch {
    // Som é enfeite: nunca derruba a partida.
  }
}

interface Tone {
  freq: number;
  /** Frequência no fim do som. Sem isso, fica parada. */
  to?: number;
  at?: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

function tone({ ctx, out, now }: Output, { freq, to, at = 0, duration, gain, type = 'sine' }: Tone): void {
  const start = now + at;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + duration);
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.008, duration / 4));
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(env).connect(out);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

interface NoiseBurst {
  at?: number;
  duration: number;
  gain: number;
  filter: BiquadFilterType;
  freq: number;
  q?: number;
  /** Segundos até o pico. */
  attack?: number;
}

function burst(output: Output, { at = 0, duration, gain, filter, freq, q = 1, attack = 0.004 }: NoiseBurst): void {
  const { ctx, out, now } = output;
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const start = now + at;
  const source = ctx.createBufferSource();
  const biquad = ctx.createBiquadFilter();
  const env = ctx.createGain();
  source.buffer = noise;
  source.loop = true;
  biquad.type = filter;
  biquad.frequency.value = freq;
  biquad.Q.value = q;
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(gain, start + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(biquad).connect(env).connect(out);
  source.start(start);
  source.stop(start + duration + 0.02);
}

// ─── Amostras ────────────────────────────────────────────────────────────────

/** Gravações CC0 de public/audio/sfx. Enquanto uma não chega, ou sem rede, vale o som sintetizado. */
export const SFX_FILES = ['awp_fire', 'ak47_distant_b', 'c4_explode', 'step_concrete_1', 'step_stone_2', 'impact_concrete_1', 'ricochet_1'] as const;
export type SfxId = (typeof SFX_FILES)[number];
const samples = new Map<SfxId, AudioBuffer | null>();
let samplesAsked = false;

function requestSamples(ctx: AudioContext): void {
  if (samplesAsked) return;
  samplesAsked = true;
  if (typeof window === 'undefined' || typeof fetch !== 'function' || !/^https?:$/.test(window.location?.protocol ?? '')) return;
  for (const id of SFX_FILES) {
    void fetch(assetUrl(`audio/sfx/${id}.ogg`))
      .then((r) => (r.ok && !r.headers.get('content-type')?.includes('text/html') ? r.arrayBuffer() : Promise.reject(new Error(id))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => samples.set(id, buffer))
      // Safari antigo não lê ogg: fica o sintetizador.
      .catch(() => samples.set(id, null));
  }
}

/** Toca a gravação e devolve true; false = quem chamou sintetiza. */
function sample({ ctx, out, now }: Output, id: SfxId, { gain, at = 0, rate = 1, cut = 20000 }: { gain: number; at?: number; rate?: number; cut?: number }): boolean {
  requestSamples(ctx);
  const buffer = samples.get(id);
  if (!buffer) return false;
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  filter.type = 'lowpass';
  filter.frequency.value = cut;
  env.gain.value = gain;
  source.connect(filter).connect(env).connect(out);
  source.start(now + at);
  return true;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Intervalo entre bipes da C4: de 1 s com 40 s no relógio até 0,15 s no fim. */
export function c4BeepIntervalSec(secondsLeft: number): number {
  return 0.15 + 0.85 * clamp01(secondsLeft / 40) ** 1.3;
}

/** Câmera lenta: o mundo fica abafado, como debaixo d'água, e abre de uma vez quando o lance acontece. */
export function setMuffled(on: boolean): void {
  if (on === muffled) return;
  muffled = on;
  // Sem som ainda não há o que abafar.
  if (!context || !veil) return;
  veil.frequency.cancelScheduledValues(context.currentTime);
  veil.frequency.setTargetAtTime(on ? MUFFLED_HZ : OPEN_HZ, context.currentTime, on ? 0.12 : 0.02);
}

/** O tempo começa a desacelerar: um sopro que desce. */
export function playSlowIn(): void {
  withAudio((o) => {
    tone(o, { freq: 210, to: 46, duration: 0.9, gain: 0.3 });
    burst(o, { duration: 0.75, gain: 0.16, filter: 'lowpass', freq: 420, attack: 0.3 });
  });
}

/** O lance que decide o round: o estalo do abate por cima de uma pancada grave que ecoa. */
export function playClimax(headshot: boolean): void {
  playKillDink(headshot);
  withAudio((o) => {
    tone(o, { freq: 96, to: 28, duration: 1.1, gain: 0.6 });
    burst(o, { duration: 0.05, gain: 0.3, filter: 'highpass', freq: 2600, attack: 0.001 });
    burst(o, { duration: 1.3, gain: 0.2, filter: 'lowpass', freq: 300, attack: 0.02 });
  });
}

/** O celular toca: dois trinados curtos, baixos o bastante para não assustar. */
export function playPhoneRing(): void {
  withAudio((o) => {
    for (const at of [0, 0.42]) for (let i = 0; i < 4; i++) tone(o, { freq: i % 2 ? 1180 : 940, at: at + i * 0.07, duration: 0.075, gain: 0.07, type: 'triangle' });
  });
}

/** A vinheta que entra e sai do replay. */
export function playWipe(): void {
  withAudio((o) => burst(o, { duration: 0.42, gain: 0.2, filter: 'bandpass', freq: 1500, q: 0.7, attack: 0.18 }));
}

/** Um bipe. Mais agudo e mais alto conforme o tempo acaba. */
export function playC4Beep(secondsLeft: number): void {
  const urgency = 1 - clamp01(secondsLeft / 40);
  withAudio((o) => tone(o, { freq: 1350 + urgency * 550, duration: 0.07, gain: 0.12 + urgency * 0.16, type: 'square' }));
}

export function playKillDink(headshot: boolean): void {
  withAudio((o) => {
    if (headshot) {
      tone(o, { freq: 2350, to: 2100, duration: 0.22, gain: 0.35, type: 'triangle' });
      tone(o, { freq: 3720, duration: 0.12, gain: 0.14 });
      burst(o, { duration: 0.03, gain: 0.25, filter: 'highpass', freq: 4000 });
    } else {
      tone(o, { freq: 190, to: 85, duration: 0.11, gain: 0.35, type: 'triangle' });
      burst(o, { duration: 0.05, gain: 0.2, filter: 'bandpass', freq: 900 });
    }
  });
}

export function playRoundStart(): void {
  withAudio((o) => {
    [0, 0.16, 0.32].forEach((at) => tone(o, { freq: 520, at, duration: 0.09, gain: 0.16, type: 'triangle' }));
    tone(o, { freq: 1040, at: 0.5, duration: 0.3, gain: 0.2, type: 'triangle' });
  });
}

export function playRoundEnd(userWon: boolean): void {
  const notes = userWon ? [392, 494, 587, 784] : [392, 349, 311, 233];
  withAudio((o) => notes.forEach((freq, i) => {
    tone(o, { freq, at: i * 0.11, duration: i === 3 ? 0.55 : 0.18, gain: 0.2, type: 'triangle' });
  }));
}

/** Toque seco da caneta na prancheta. */
export function playWhiteboardClick(): void {
  withAudio((o) => {
    burst(o, { duration: 0.035, gain: 0.3, filter: 'bandpass', freq: 2600, q: 3 });
    tone(o, { freq: 420, to: 260, duration: 0.04, gain: 0.1 });
  });
}

/** Torcida. intensity 0..1 controla volume, brilho e duração. */
export function playCrowdRoar(intensity: number): void {
  const level = clamp01(intensity);
  if (level === 0) return;
  const duration = 1.2 + level * 2;
  withAudio((o) => {
    burst(o, { duration, gain: 0.08 + level * 0.3, filter: 'bandpass', freq: 520 + level * 380, q: 0.6, attack: 0.25 });
    burst(o, { duration: duration * 0.8, gain: 0.03 + level * 0.12, filter: 'bandpass', freq: 1700, q: 0.8, attack: 0.4 });
  });
}

const REVEAL_NOTES: Record<string, number[]> = {
  BASE: [440, 554],
  DESTAQUE: [440, 554, 659],
  'MVP EVENTO': [440, 554, 659, 880],
  'MAJOR FOIL': [440, 554, 659, 880, 1109, 1319],
};

/** Só o Ultimate Team usa. Raridade desconhecida soa como BASE. */
export function playPackReveal(rarity: string): void {
  const notes = REVEAL_NOTES[rarity.toUpperCase()] ?? REVEAL_NOTES.BASE;
  withAudio((o) => {
    burst(o, { duration: 0.35, gain: 0.12, filter: 'highpass', freq: 3000, attack: 0.2 });
    notes.forEach((freq, i) => tone(o, { freq, at: 0.2 + i * 0.09, duration: 0.45, gain: 0.16, type: 'triangle' }));
  });
}

/** Mapa banido: pancada grave, a maquete quebrando e os pedaços caindo. */
export function playMapBan(): void {
  withAudio((o) => {
    tone(o, { freq: 130, to: 34, duration: 0.5, gain: 0.55 });
    burst(o, { duration: 0.09, gain: 0.35, filter: 'highpass', freq: 1800, attack: 0.001 });
    burst(o, { duration: 1.1, gain: 0.3, filter: 'lowpass', freq: 620, attack: 0.01 });
    [0.18, 0.31, 0.4, 0.57, 0.7, 0.86].forEach((at, i) => burst(o, { at, duration: 0.07, gain: 0.16 - i * 0.02, filter: 'bandpass', freq: 900 + (i % 3) * 700, q: 2 }));
  });
}

/** O mapa da partida saiu: subida curta e um acorde aberto. */
export function playMapDecided(): void {
  withAudio((o) => {
    burst(o, { duration: 0.7, gain: 0.16, filter: 'bandpass', freq: 1200, q: 0.7, attack: 0.55 });
    tone(o, { freq: 98, to: 49, at: 0.6, duration: 1.1, gain: 0.5 });
    [294, 440, 587].forEach((freq) => tone(o, { freq, at: 0.62, duration: 1.2, gain: 0.1, type: 'triangle' }));
  });
}

export function playUiTick(): void {
  withAudio((o) => tone(o, { freq: 880, duration: 0.03, gain: 0.07, type: 'triangle' }));
}

/** Rádio do time: abre com um estalo, dois toques por cima do chiado, e fecha. */
export function playRadio(): void {
  withAudio((o) => {
    burst(o, { duration: 0.035, gain: 0.18, filter: 'bandpass', freq: 2100, q: 0.9 });
    burst(o, { at: 0.03, duration: 0.42, gain: 0.05, filter: 'bandpass', freq: 1700, q: 0.7, attack: 0.02 });
    tone(o, { at: 0.07, freq: 1180, duration: 0.07, gain: 0.07, type: 'square' });
    tone(o, { at: 0.17, freq: 1580, duration: 0.09, gain: 0.07, type: 'square' });
    burst(o, { at: 0.44, duration: 0.03, gain: 0.13, filter: 'bandpass', freq: 1500, q: 0.9 });
  });
}

/** O que a música do karaokê precisa: tempo, tônica, baixo por compasso e a melodia de cada voz. */
export interface Song { bpm: number; length: number; root: number; chords: readonly number[]; chorus: readonly number[]; notes: readonly { at: number; lane: 0 | 1; pitch: number }[] }
/**
 * Toca a música inteira a partir de agora e devolve como parar. Tudo é sintetizado: bumbo, caixa, chimbal, baixo, acorde e o guia das vozes.
 * Vai marcando compasso a compasso, para sair no meio não deixar meio minuto de som na fila.
 */
export function playSong({ bpm, length, root, chords, chorus, notes }: Song, now: () => number): () => void {
  const beat = 60 / bpm, bar = beat * 4, hz = (semi: number) => root * 2 ** (semi / 12), begun = now();
  let next = 0;
  const lay = () => {
    const past = (now() - begun) / 1000;
    while (next < chords.length && next * bar < past + bar * 0.75 && next * bar < length) {
      const b = next++, from = b * bar - past, sung = chorus.includes(b), chord = chords[b] - 12;
      withAudio((o) => {
        const at = (x: number) => Math.max(0, from + x * beat);
        for (const x of [0, 2, ...(sung ? [2.5] : [])]) tone(o, { at: at(x), freq: 130, to: 44, duration: 0.17, gain: 0.34 });
        if (b) for (const x of [1, 3]) burst(o, { at: at(x), duration: 0.12, gain: 0.13, filter: 'bandpass', freq: 1900, q: 0.7 });
        for (let x = 0; x < 4; x += sung ? 0.5 : 1) burst(o, { at: at(x + (sung ? 0 : 0.5)), duration: 0.04, gain: 0.05, filter: 'highpass', freq: 7600 });
        for (const x of [0, 1.5, 2.5]) tone(o, { at: at(x), freq: hz(chord - 12), duration: beat * 0.9, gain: 0.17, type: 'triangle' });
        for (const third of [0, chords[b] === 9 ? 3 : 4, 7]) for (const x of sung ? [0, 1.5, 3] : [0, 2]) tone(o, { at: at(x), freq: hz(chord + third), duration: beat * 1.1, gain: 0.032, type: 'sawtooth' });
        for (const n of notes) if (n.at >= b * bar && n.at < (b + 1) * bar) tone(o, { at: Math.max(0, n.at - past), freq: hz(n.pitch), duration: beat * 0.42, gain: 0.07, type: n.lane ? 'square' : 'triangle' });
      });
    }
    if (next >= chords.length) clearInterval(timer);
  };
  const timer = setInterval(lay, 120);
  lay();
  return () => clearInterval(timer);
}

/** A chamada virou alguma coisa: dois toques que sobem quando deu certo e descem quando deu errado. */
export function playCallTurn(turn: 'good' | 'bad' | 'flat' | 'wait'): void {
  const notes = turn === 'good' ? [587, 880] : turn === 'bad' ? [440, 311] : [523];
  withAudio((o) => notes.forEach((freq, i) => tone(o, { at: i * 0.09, freq, duration: 0.17, gain: 0.09, type: 'triangle' })));
}

// ─── Disparos e utilitárias ──────────────────────────────────────────────────

export type ShotSoundId = WeaponId | 'KNIFE';

interface ShotVoice {
  /** Corpo grave: frequência inicial e final. */
  body: [from: number, to: number];
  bodyGain: number;
  /** Estalo do cano: corte do filtro, duração e volume. */
  crack: [freq: number, duration: number, gain: number];
  /** Cauda que ecoa no mapa. */
  tail: [freq: number, duration: number, gain: number];
  /** Ferrolho ou ciclo mecânico depois do tiro. */
  action?: number;
  silenced?: boolean;
}

/** Cada arma tem timbre próprio: dá para reconhecer de olhos fechados. */
export const SHOT_VOICES: Record<ShotSoundId, ShotVoice> = {
  'AK-47': { body: [165, 48], bodyGain: 0.5, crack: [1900, 0.09, 0.55], tail: [620, 0.42, 0.16], action: 0.06 },
  'M4A1-S': { body: [120, 60], bodyGain: 0.2, crack: [950, 0.06, 0.22], tail: [420, 0.16, 0.05], action: 0.045, silenced: true },
  M4A4: { body: [185, 62], bodyGain: 0.4, crack: [2500, 0.075, 0.5], tail: [820, 0.34, 0.13], action: 0.05 },
  AWP: { body: [92, 26], bodyGain: 0.8, crack: [1150, 0.17, 0.75], tail: [300, 1.5, 0.34], action: 0.55 },
  'Desert Eagle': { body: [138, 36], bodyGain: 0.62, crack: [1500, 0.12, 0.62], tail: [470, 0.6, 0.2], action: 0.1 },
  'USP-S': { body: [150, 80], bodyGain: 0.14, crack: [1300, 0.045, 0.18], tail: [600, 0.1, 0.03], action: 0.04, silenced: true },
  'Glock-18': { body: [230, 90], bodyGain: 0.28, crack: [3100, 0.05, 0.36], tail: [1100, 0.2, 0.07], action: 0.04 },
  MP9: { body: [240, 95], bodyGain: 0.26, crack: [3400, 0.042, 0.32], tail: [1250, 0.16, 0.05], action: 0.03 },
  FAMAS: { body: [200, 66], bodyGain: 0.36, crack: [2800, 0.066, 0.44], tail: [900, 0.3, 0.11], action: 0.045 },
  Galil: { body: [178, 54], bodyGain: 0.42, crack: [2150, 0.08, 0.46], tail: [700, 0.36, 0.12], action: 0.055 },
  'SSG 08': { body: [128, 40], bodyGain: 0.5, crack: [2000, 0.12, 0.6], tail: [520, 0.9, 0.2], action: 0.5 },
  KNIFE: { body: [420, 180], bodyGain: 0.05, crack: [5200, 0.11, 0.2], tail: [3000, 0.12, 0.05] },
};

/** `distance` 0 na mão da câmera, 1 do outro lado do mapa: longe perde agudo e volume. `delay` em segundos. */
export function playWeaponShot(weapon: ShotSoundId, distance = 0, delay = 0): void {
  const v = SHOT_VOICES[weapon];
  const far = clamp01(distance);
  const level = (1 - far * 0.82) * 0.75;
  withAudio((output) => {
    const o = { ...output, now: output.now + delay };
    const cut = 18000 - far * 15000;
    if (weapon === 'AWP' && sample(o, 'awp_fire', { gain: 0.95 * level, cut })) return;
    // Rajada do outro lado do mapa: a gravação já vem com o eco da distância.
    if (far > 0.22 && !v.silenced && weapon !== 'KNIFE' && v.tail[1] > 0.25
      && sample(o, 'ak47_distant_b', { gain: 0.85 * level, rate: weapon === 'AK-47' ? 1 : 1.12, cut })) return;
    tone(o, { freq: v.body[0], to: v.body[1], duration: 0.11 + v.tail[1] * 0.18, gain: v.bodyGain * level, type: 'triangle' });
    burst(o, { duration: v.crack[1], gain: v.crack[2] * level * (1 - far * 0.55), filter: v.silenced ? 'bandpass' : 'highpass', freq: v.crack[0] * (1 - far * 0.5), attack: 0.001 });
    if (!v.silenced) burst(o, { duration: 0.045, gain: v.crack[2] * level * 0.8, filter: 'lowpass', freq: 900, attack: 0.001 });
    burst(o, { at: 0.012 + far * 0.05, duration: v.tail[1], gain: v.tail[2] * (0.55 + level), filter: 'lowpass', freq: v.tail[0], attack: 0.012 });
    if (v.action !== undefined && far < 0.25) {
      burst(o, { at: v.action, duration: 0.03, gain: 0.07, filter: 'bandpass', freq: 3600, q: 4 });
      if (v.action > 0.3) burst(o, { at: v.action + 0.32, duration: 0.04, gain: 0.08, filter: 'bandpass', freq: 2700, q: 4 });
    }
  });
}

export function playReload(): void {
  withAudio((o) => {
    ([[0.28, 1800, 0.12], [1.05, 1300, 0.16], [1.5, 2900, 0.12], [1.62, 2200, 0.1]] as const)
      .forEach(([at, freq, gain]) => burst(o, { at, duration: 0.05, gain, filter: 'bandpass', freq, q: 5 }));
  });
}

export function playSmokePop(distance = 0): void {
  const level = 1 - clamp01(distance) * 0.75;
  withAudio((o) => {
    tone(o, { freq: 210, to: 70, duration: 0.12, gain: 0.2 * level, type: 'triangle' });
    burst(o, { duration: 1.5, gain: 0.13 * level, filter: 'highpass', freq: 2600, attack: 0.05 });
  });
}

export function playMolotov(distance = 0): void {
  const level = 1 - clamp01(distance) * 0.75;
  withAudio((o) => {
    burst(o, { duration: 0.16, gain: 0.26 * level, filter: 'highpass', freq: 4200, attack: 0.001 });
    burst(o, { at: 0.05, duration: 1.7, gain: 0.3 * level, filter: 'lowpass', freq: 520, attack: 0.1 });
    for (let i = 0; i < 7; i++) burst(o, { at: 0.35 + i * 0.19, duration: 0.03, gain: 0.07 * level, filter: 'bandpass', freq: 1500 + (i % 3) * 700, q: 3 });
  });
}

/** Passo de bota. `surface` escolhe a gravação; quem anda devagar não faz barulho e nem chega aqui. */
export function playFootstep(distance = 0, surface: 'concrete' | 'stone' = 'stone', left = false): void {
  const level = (1 - clamp01(distance)) ** 1.6;
  if (level < 0.03) return;
  withAudio((o) => {
    if (sample(o, surface === 'concrete' ? 'step_concrete_1' : 'step_stone_2', { gain: 0.4 * level, rate: left ? 0.94 : 1.05, cut: 2500 + level * 9000 })) return;
    burst(o, { duration: 0.07, gain: 0.12 * level, filter: 'lowpass', freq: left ? 520 : 610 });
    burst(o, { at: 0.012, duration: 0.03, gain: 0.05 * level, filter: 'bandpass', freq: 1900 });
  });
}

/** Bala na parede. De vez em quando, ricochete. */
export function playImpact(distance = 0, ricochet = false): void {
  const level = 1 - clamp01(distance) * 0.85;
  withAudio((o) => {
    if (sample(o, ricochet ? 'ricochet_1' : 'impact_concrete_1', { gain: 0.3 * level, cut: 4000 + level * 12000 })) return;
    burst(o, { duration: 0.05, gain: 0.1 * level, filter: 'bandpass', freq: 2100 });
  });
}

export function playExplosion(distance = 0): void {
  const level = 1 - clamp01(distance) * 0.7;
  withAudio((o) => {
    if (sample(o, 'c4_explode', { gain: 1.1 * level, cut: 3000 + level * 15000 })) return;
    tone(o, { freq: 88, to: 24, duration: 0.7, gain: 0.75 * level });
    burst(o, { duration: 0.12, gain: 0.5 * level, filter: 'highpass', freq: 1400, attack: 0.001 });
    burst(o, { duration: 1.3, gain: 0.42 * level, filter: 'lowpass', freq: 420, attack: 0.008 });
  });
}

/** Estouro da flash e o zumbido no ouvido. `intensity` 0..1 é quanto ela pegou. */
export function playFlashbang(intensity: number): void {
  const level = clamp01(intensity);
  withAudio((o) => {
    burst(o, { duration: 0.1, gain: 0.25 + level * 0.3, filter: 'highpass', freq: 2300, attack: 0.001 });
    if (level < 0.15) return;
    tone(o, { freq: 3150, duration: 0.8 + level * 2.2, gain: 0.1 * level });
    tone(o, { freq: 4720, duration: 0.6 + level * 1.7, gain: 0.05 * level });
  });
}

/** Intervalo entre batidas no clutch: de 1 s a 0,45 s. */
export function heartbeatIntervalSec(intensity: number): number {
  return 1 - 0.55 * clamp01(intensity);
}

/** Uma batida dupla. */
export function playHeartbeat(intensity: number): void {
  const level = clamp01(intensity);
  if (level === 0) return;
  withAudio((o) => {
    tone(o, { freq: 62, to: 38, duration: 0.16, gain: 0.2 + level * 0.45 });
    tone(o, { freq: 54, to: 34, at: 0.17 - level * 0.03, duration: 0.18, gain: 0.14 + level * 0.32 });
  });
}

// ─── Ambiência de arena ──────────────────────────────────────────────────────

/** Paris não tem etapa no calendário, mas o som da Accor Arena já existe para quando tiver. */
export type ArenaSoundId = VenueThemeId | 'paris';
type Groove = 'batucada' | 'claps' | 'drums' | 'stomps' | 'none';

export interface ArenaTheme {
  id: ArenaSoundId;
  label: string;
  /** Cauda da reverberação em segundos. */
  reverb: number;
  /** Centro do murmúrio da torcida em Hz: baixo = arena funda, alto = público agudo. */
  murmur: number;
  /** Volume do grave de fundo. */
  rumble: number;
  /** Notas do coro em Hz. Vazio = sem canto. */
  chant: number[];
  /** Batidas por minuto do canto e do ritmo. */
  bpm: number;
  groove: Groove;
  /** Quanto a torcida reage a uma jogada, 0..1. */
  passion: number;
}

export const ARENA_THEMES: Record<ArenaSoundId, ArenaTheme> = {
  rio: { id: 'rio', label: 'Rio de Janeiro', reverb: 1.9, murmur: 720, rumble: 0.05, chant: [196, 196, 247, 220, 196, 165], bpm: 132, groove: 'batucada', passion: 1 },
  katowice: { id: 'katowice', label: 'Cracóvia, TAURON Arena', reverb: 4.6, murmur: 380, rumble: 0.13, chant: [110, 110, 131, 98], bpm: 84, groove: 'stomps', passion: 0.85 },
  cologne: { id: 'cologne', label: 'Colônia, Lanxess', reverb: 5.4, murmur: 460, rumble: 0.09, chant: [147, 175, 196, 175, 147], bpm: 96, groove: 'claps', passion: 0.95 },
  copenhagen: { id: 'copenhagen', label: 'Copenhague, Royal Arena', reverb: 2.8, murmur: 600, rumble: 0.05, chant: [165, 165, 220, 196], bpm: 108, groove: 'claps', passion: 0.75 },
  paris: { id: 'paris', label: 'Paris, Accor Arena', reverb: 3.2, murmur: 660, rumble: 0.07, chant: [175, 220, 262, 220, 175], bpm: 116, groove: 'drums', passion: 0.95 },
  shanghai: { id: 'shanghai', label: 'Xangai, Oriental Sports Center', reverb: 3.6, murmur: 840, rumble: 0.05, chant: [220, 262, 294, 330, 294], bpm: 120, groove: 'drums', passion: 0.9 },
  budapest: { id: 'budapest', label: 'Budapeste, MVM Dome', reverb: 3.8, murmur: 620, rumble: 0.06, chant: [165, 196, 220, 196], bpm: 112, groove: 'claps', passion: 0.9 },
  austin: { id: 'austin', label: 'Austin, Moody Center', reverb: 2.4, murmur: 560, rumble: 0.07, chant: [131, 131, 165], bpm: 100, groove: 'stomps', passion: 0.85 },
  riyadh: { id: 'riyadh', label: 'Riad, Boulevard City', reverb: 2.1, murmur: 540, rumble: 0.06, chant: [147, 156, 185, 156], bpm: 104, groove: 'claps', passion: 0.7 },
  cluj: { id: 'cluj', label: 'Cluj-Napoca, BT Arena', reverb: 2.6, murmur: 610, rumble: 0.06, chant: [147, 165, 196, 165], bpm: 110, groove: 'claps', passion: 0.85 },
  astana: { id: 'astana', label: 'Astana, Barys Arena', reverb: 3.4, murmur: 500, rumble: 0.08, chant: [131, 147, 196, 147], bpm: 100, groove: 'drums', passion: 0.85 },
  belgrade: { id: 'belgrade', label: 'Belgrado, Belgrade Arena', reverb: 4.2, murmur: 470, rumble: 0.1, chant: [110, 147, 165, 147], bpm: 104, groove: 'stomps', passion: 0.95 },
  gaia: { id: 'gaia', label: 'Vila Nova de Gaia, SAW Esports Arena', reverb: 0.8, murmur: 560, rumble: 0.03, chant: [], bpm: 90, groove: 'none', passion: 0.5 },
  buenosAires: { id: 'buenosAires', label: 'Buenos Aires, Movistar Arena', reverb: 2.6, murmur: 700, rumble: 0.06, chant: [165, 196, 220, 196, 165], bpm: 128, groove: 'drums', passion: 1 },
  malta: { id: 'malta', label: 'Estúdio de Malta', reverb: 0.9, murmur: 520, rumble: 0.03, chant: [], bpm: 90, groove: 'none', passion: 0.4 },
  bootcamp: { id: 'bootcamp', label: 'Estúdio técnico', reverb: 0.4, murmur: 260, rumble: 0.025, chant: [], bpm: 90, groove: 'none', passion: 0.1 },
};

const ARENA_ALIASES: [RegExp, ArenaSoundId][] = [
  [/paris|accor|bercy/, 'paris'], [/rio|jeunesse|farmasi/, 'rio'], [/crac[oó]via|krak[oó]w|tauron|katowice|spodek/, 'katowice'], [/col[oô]nia|cologne|lanxess/, 'cologne'],
  [/copen|royal arena/, 'copenhagen'], [/xangai|shanghai|oriental/, 'shanghai'], [/budapest|mvm/, 'budapest'], [/austin|moody/, 'austin'], [/riad|riyadh|boulevard/, 'riyadh'], [/malta/, 'malta'],
];

/** O nome da arena ou da cidade manda, porque o mesmo tema visual pode servir a mais de uma sede. */
export function resolveArenaTheme(venue?: { venueId?: VenueThemeId; arenaLabel?: string; city?: string } | null): ArenaTheme {
  const text = `${venue?.arenaLabel ?? ''} ${venue?.city ?? ''}`.toLowerCase();
  const named = ARENA_ALIASES.find(([pattern]) => pattern.test(text));
  return ARENA_THEMES[named?.[1] ?? venue?.venueId ?? 'bootcamp'];
}

interface ArenaNodes {
  theme: ArenaTheme;
  crowd: number;
  bus: GainNode;
  /** Só o murmúrio: cai no clutch, quando a arena prende a respiração. */
  bed: GainNode;
  wet: AudioNode;
  sources: AudioScheduledSourceNode[];
  timer: ReturnType<typeof setInterval>;
  step: number;
  nextAt: number;
}

let arenaNodes: ArenaNodes | null = null;
let wantedArena: { theme: ArenaTheme; crowd: number } | null = null;
let arenaTension = 0;
let arenaHush = 0;
let arenaHeat = 0;
/** Calor mínimo da torcida: em jogo de mata-mata ela não esfria entre as jogadas. */
let arenaFloor = 0;

/** Tema tocando ou à espera do som ser ligado. */
export function currentArenaTheme(): ArenaTheme | null {
  return wantedArena?.theme ?? null;
}

function impulse(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.6;
  }
  return buffer;
}

/** Vozes da torcida em uma nota: serras desafinadas por dois formantes. */
function chantNote(o: Output, freq: number, at: number, duration: number, gain: number): void {
  for (const [detune, formant] of [[-14, 520], [9, 780], [21, 1080]] as const) {
    const start = o.now + at;
    const osc = o.ctx.createOscillator();
    const filter = o.ctx.createBiquadFilter();
    const env = o.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    osc.detune.value = detune;
    filter.type = 'bandpass';
    filter.frequency.value = formant;
    filter.Q.value = 3;
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(gain, start + duration * 0.3);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(filter).connect(env).connect(o.out);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }
}

/** Uma semicolcheia do ritmo da arena. */
function grooveStep(o: Output, groove: Groove, step: number, at: number, gain: number): void {
  const s = step % 16;
  if (groove === 'batucada') {
    // Surdo no 1 e no 3, caixa corrida com acento e tamborim no telecoteco.
    if (s === 0 || s === 8) tone(o, { freq: s ? 98 : 68, to: s ? 82 : 52, at, duration: 0.3, gain: gain * 1.5 });
    burst(o, { at, duration: 0.05, gain: gain * (s % 4 === 3 ? 0.42 : 0.16), filter: 'bandpass', freq: 2100, q: 1.4 });
    if ([0, 3, 5, 7, 10, 12, 14].includes(s)) burst(o, { at, duration: 0.035, gain: gain * 0.5, filter: 'bandpass', freq: 4300, q: 5 });
  } else if (groove === 'drums') {
    if (s % 8 === 0) tone(o, { freq: 92, to: 54, at, duration: 0.24, gain: gain * 1.4 });
    if (s === 6 || s === 12 || s === 14) tone(o, { freq: 148, to: 98, at, duration: 0.14, gain: gain * 0.7, type: 'triangle' });
  } else if (groove === 'claps') {
    if ([0, 4, 8, 10, 12].includes(s)) for (let i = 0; i < 3; i++) burst(o, { at: at + i * 0.011, duration: 0.07, gain: gain * 0.4, filter: 'bandpass', freq: 1350 + i * 260, q: 1.2 });
  } else if (groove === 'stomps') {
    if (s === 0 || s === 4) tone(o, { freq: 74, to: 42, at, duration: 0.2, gain: gain * 1.5 });
    if (s === 8) burst(o, { at, duration: 0.1, gain: gain * 0.6, filter: 'bandpass', freq: 1500, q: 1 });
  }
}

/** Agenda o ritmo e o canto com folga de meio segundo, porque setInterval atrasa. */
function scheduleArena(): void {
  const nodes = arenaNodes;
  if (!nodes || !context || context.state !== 'running') return;
  const { theme } = nodes;
  arenaHeat = Math.max(arenaFloor, arenaHeat * 0.985);
  const sixteenth = 60 / theme.bpm / 4;
  if (nodes.nextAt < context.currentTime) nodes.nextAt = context.currentTime + 0.05;
  try {
    while (nodes.nextAt < context.currentTime + 0.5) {
      const bar = Math.floor(nodes.step / 16);
      const at = nodes.nextAt - context.currentTime;
      const out: Output = { ctx: context, out: nodes.bus, now: context.currentTime };
      // Dois compassos de pausa a cada oito, e silêncio no clutch.
      const alive = (bar % 8 < 6 ? 1 : 0.25) * (1 - arenaTension) * nodes.crowd;
      const energy = alive * (0.35 + arenaHeat * 0.65);
      if (theme.groove !== 'none' && energy > 0.03) grooveStep(out, theme.groove, nodes.step, at, 0.085 * energy);
      if (theme.chant.length && nodes.step % 4 === 0 && bar % 8 >= 2 && bar % 8 < 6 && energy > 0.05) {
        const note = theme.chant[(nodes.step / 4) % theme.chant.length];
        chantNote(out, note, at, sixteenth * 3.7, 0.05 * energy * theme.passion);
      }
      nodes.step++;
      nodes.nextAt += sixteenth;
    }
  } catch {
    // Contexto fechado no meio: a próxima partida abre outro.
  }
}

/** Liga o som da arena. `crowdSize` 0 deixa só o ar do estúdio. Chamar de novo troca de sede. */
export function startArenaAmbience(theme: ArenaTheme | ArenaSoundId, crowdSize = 12000): void {
  const chosen = typeof theme === 'string' ? ARENA_THEMES[theme] : theme;
  // Até 1 a pontuação é direta: quem religa o som passa de volta o valor já normalizado.
  const crowd = crowdSize <= 1 ? clamp01(crowdSize) : clamp01(crowdSize / 15000);
  stopArenaAmbience();
  const wanted = wantedArena = { theme: chosen, crowd };
  withAudio(({ ctx, out, now }) => {
    // Enquanto o som subia, a partida pode ter fechado ou trocado de sede.
    if (wantedArena !== wanted) return;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.exponentialRampToValueAtTime(1, now + 1.5);
    bus.connect(out);
    const wet = ctx.createConvolver();
    wet.buffer = impulse(ctx, chosen.reverb);
    const send = ctx.createGain();
    send.gain.value = Math.min(0.9, 0.25 + chosen.reverb * 0.12);
    bus.connect(send).connect(wet).connect(out);
    const bed = ctx.createGain();
    bed.gain.value = 1;
    bed.connect(bus);
    const sources: AudioScheduledSourceNode[] = [];
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      low = low * 0.97 + (Math.random() * 2 - 1) * 0.03;
      data[i] = (Math.random() * 2 - 1) * 0.5 + low * 4;
    }
    const layer = (type: BiquadFilterType, freq: number, q: number, gain: number, wobble: number) => {
      if (gain <= 0) return;
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const level = ctx.createGain();
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      level.gain.value = gain;
      lfo.frequency.value = wobble;
      depth.gain.value = gain * 0.35;
      lfo.connect(depth).connect(level.gain);
      source.connect(filter).connect(level).connect(bed);
      source.start(now, Math.random() * 3);
      lfo.start(now);
      sources.push(source, lfo);
    };
    layer('lowpass', 95, 0.7, chosen.rumble * (0.4 + crowd * 0.6), 0.07);
    layer('bandpass', chosen.murmur, 0.7, 0.012 + 0.09 * crowd, 0.13);
    layer('bandpass', chosen.murmur * 2.3, 0.9, 0.035 * crowd, 0.21);
    arenaNodes = { theme: chosen, crowd, bus, bed, wet, sources, timer: setInterval(scheduleArena, 180), step: 0, nextAt: now + 1 };
    setArenaTension(arenaTension);
  });
}

export function stopArenaAmbience(): void {
  wantedArena = null;
  arenaHeat = 0;
  const nodes = arenaNodes;
  arenaNodes = null;
  if (!nodes) return;
  clearInterval(nodes.timer);
  try {
    const now = context!.currentTime;
    nodes.bus.gain.setTargetAtTime(0, now, 0.15);
    nodes.sources.forEach((s) => s.stop(now + 0.8));
    setTimeout(() => {
      nodes.bus.disconnect();
      nodes.wet.disconnect();
    }, 6000);
  } catch {
    // Contexto já fechado: não há o que parar.
  }
}

/** 0 = jogo comum, 1 = final. A torcida canta mais alto e não para. */
export function setArenaStakes(value: number): void {
  arenaFloor = clamp01(value) * 0.7;
  setArenaTension(arenaTension);
}

/** A arena prende a respiração nos segundos antes do lance que decide o round. */
export function setArenaHush(on: boolean): void {
  arenaHush = on ? 0.9 : 0;
  setArenaTension(arenaTension);
}

/** 0 = arena normal, 1 = silêncio de clutch. */
export function setArenaTension(value: number): void {
  arenaTension = clamp01(value);
  try {
    if (arenaNodes && context) arenaNodes.bed.gain.setTargetAtTime((1 - Math.max(arenaTension, arenaHush) * 0.75) * (1 + arenaFloor * 0.6), context.currentTime, 0.4);
  } catch {
    // Sem contexto, vale só o número.
  }
}

export type ArenaMoment = 'KILL' | 'PLANT' | 'DEFUSE' | 'CLUTCH' | 'ACE' | 'ROUND' | 'UNDERDOG' | 'EXPLOSION';

const MOMENT_POWER: Record<ArenaMoment, number> = { KILL: 0.18, PLANT: 0.4, EXPLOSION: 0.55, ROUND: 0.5, DEFUSE: 0.75, CLUTCH: 0.95, ACE: 1, UNDERDOG: 1 };

/** Força da reação, 0..1, já com a paixão da sede e o tamanho do público. */
export function arenaReaction(moment: ArenaMoment, theme: ArenaTheme, crowdSize: number): number {
  return MOMENT_POWER[moment] * (0.45 + 0.55 * theme.passion) * clamp01(crowdSize / 15000);
}

/** Pico da torcida. Arena vazia não reage. */
export function reactArena(moment: ArenaMoment, crowdSize: number): void {
  const power = arenaReaction(moment, currentArenaTheme() ?? ARENA_THEMES.bootcamp, crowdSize);
  if (power < 0.02) return;
  arenaHeat = Math.min(1, arenaHeat + power);
  playCrowdRoar(power);
  if (power < 0.6) return;
  const theme = currentArenaTheme();
  if (theme?.chant.length) withAudio((o) => [0, 0.32, 0.64].forEach((at, i) => chantNote(o, theme.chant[i % theme.chant.length] * 1.5, at, 0.42, 0.09 * power)));
}

// ─── Narração ────────────────────────────────────────────────────────────────

export type CasterHype = 'LOW' | 'MID' | 'HIGH' | 'LEGENDARY';

export interface CasterCue {
  id: string;
  text: string;
  hype: CasterHype;
  /** Quando a fala entra no ar, em milissegundos de Date.now(). */
  at: number;
}

const HYPE_RANK: Record<CasterHype, number> = { LOW: 0, MID: 1, HIGH: 2, LEGENDARY: 3 };
/** Fala velha não entra: o jogo já andou. */
const HYPE_TTL_MS: Record<CasterHype, number> = { LOW: 2500, MID: 4000, HIGH: 7000, LEGENDARY: 12000 };
const HYPE_AIR_MS: Record<CasterHype, number> = { LOW: 2200, MID: 2800, HIGH: 3600, LEGENDARY: 5000 };

/** Fila de falas: a mais importante entra primeiro, e uma lendária corta a que está no ar. */
export class CasterQueue {
  private queue: CasterCue[] = [];
  private seen = new Set<string>();
  private onAir: { cue: CasterCue; until: number } | null = null;

  /** false se a fala já passou por aqui. */
  push(cue: CasterCue): boolean {
    if (this.seen.has(cue.id)) return false;
    this.seen.add(cue.id);
    this.queue.push(cue);
    return true;
  }

  get pending(): readonly CasterCue[] {
    return this.queue;
  }

  /** Avança o relógio e devolve a fala no ar. `started` marca o instante em que ela entrou. */
  tick(now: number): { cue: CasterCue | null; started: boolean } {
    this.queue = this.queue.filter((c) => now - c.at <= HYPE_TTL_MS[c.hype]);
    const ready = this.queue.filter((c) => c.at <= now).sort((a, b) => HYPE_RANK[b.hype] - HYPE_RANK[a.hype] || a.at - b.at)[0];
    if (this.onAir && now >= this.onAir.until) this.onAir = null;
    const interrupts = ready && this.onAir && HYPE_RANK[ready.hype] === 3 && HYPE_RANK[this.onAir.cue.hype] < 3;
    if (ready && (!this.onAir || interrupts)) {
      this.queue = this.queue.filter((c) => c !== ready);
      this.onAir = { cue: ready, until: now + HYPE_AIR_MS[ready.hype] };
      return { cue: ready, started: true };
    }
    return { cue: this.onAir?.cue ?? null, started: false };
  }

  clear(): void {
    this.queue = [];
    this.seen.clear();
    this.onAir = null;
  }
}

let casterVoice = false;

function speech(): SpeechSynthesis | null {
  try {
    return globalThis.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined' ? globalThis.speechSynthesis : null;
  } catch {
    return null;
  }
}

function cancelSpeech(): void {
  speech()?.cancel();
}

export function isCasterVoiceAvailable(): boolean {
  return speech() !== null;
}

/** A voz sintetizada começa desligada: a legenda e o som de transmissão bastam. */
export function isCasterVoiceEnabled(): boolean {
  return casterVoice;
}

/** Devolve o estado final: continua false se o navegador não tem voz. */
export function setCasterVoiceEnabled(value: boolean): boolean {
  casterVoice = value && isCasterVoiceAvailable();
  if (!casterVoice) cancelSpeech();
  return casterVoice;
}

/** Som de entrada da fala e, se ligada, a voz no idioma do texto. */
export function playCasterCue(cue: CasterCue, lang = 'pt-BR'): void {
  const rank = HYPE_RANK[cue.hype];
  withAudio((o) => {
    // Chiado curto de rádio e um acorde que cresce com a empolgação.
    burst(o, { duration: 0.09, gain: 0.05 + rank * 0.012, filter: 'bandpass', freq: 2400, q: 2 });
    [523, 659, 784, 1047].slice(0, rank + 1).forEach((freq, i) => tone(o, { freq, at: 0.05 + i * 0.05, duration: 0.14 + rank * 0.05, gain: 0.05 + rank * 0.014, type: 'triangle' }));
  });
  const synth = speech();
  if (!casterVoice || muted || !synth) return;
  if (rank >= 2) synth.cancel();
  else if (synth.speaking) return;
  const line = new SpeechSynthesisUtterance(cue.text);
  line.lang = lang;
  line.rate = 1.12 + rank * 0.09;
  line.pitch = 0.95 + rank * 0.12;
  synth.speak(line);
}

/** Fim da transmissão: arena e voz param. */
export function stopBroadcastAudio(): void {
  stopArenaAmbience();
  arenaTension = 0;
  cancelSpeech();
}
