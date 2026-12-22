// Som procedural em Web Audio, sem arquivos. A UI chama; a engine nunca importa este módulo.
// Sem AudioContext (SSR, teste, navegador bloqueado) toda função vira um no-op silencioso.

const STORAGE_KEY = 'rtm-v3-muted';
const MASTER_GAIN = 0.5;

let context: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let muted = readMuted();

function readMuted(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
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
    if (context && master) master.gain.setTargetAtTime(value ? 0 : MASTER_GAIN, context.currentTime, 0.01);
  } catch {
    // Contexto fechado pelo navegador.
  }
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

/** O contexto nasce no primeiro som, que costuma vir de um clique e por isso é liberado pelo navegador. */
function withAudio(play: (output: Output) => void): void {
  if (muted) return;
  try {
    if (!context) {
      const scope = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
      const Context = scope.AudioContext ?? scope.webkitAudioContext;
      if (!Context) return;
      context = new Context();
      master = context.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(context.destination);
    }
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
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

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Intervalo entre bipes da C4: de 1 s com 40 s no relógio até 0,15 s no fim. */
export function c4BeepIntervalSec(secondsLeft: number): number {
  return 0.15 + 0.85 * clamp01(secondsLeft / 40) ** 1.3;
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

export function playUiTick(): void {
  withAudio((o) => tone(o, { freq: 880, duration: 0.03, gain: 0.07, type: 'triangle' }));
}
