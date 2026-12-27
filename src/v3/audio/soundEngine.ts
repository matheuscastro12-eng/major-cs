// Som em Web Audio: todo efeito é uma gravação de public/audio/sfx. A UI chama; a engine nunca importa este módulo.
// Gravação que ainda não chegou, ou que falhou, é silêncio. O primeiro clique baixa só os sons de menu; os da partida vêm com ela (preloadMatchAudio). Só a música do karaokê (playSong) é sintetizada.
// Sem AudioContext (SSR, teste, navegador bloqueado) toda função vira um no-op silencioso.

import { assetBytes, assetUrl } from '../assets.ts';
import type { VenueThemeId } from '../data/tournaments.ts';
import type { WeaponId } from '../types.ts';

const STORAGE_KEY = 'rtm-v3-muted';
const VOLUME_KEY = 'rtm-v3-volume';
const CATEGORY_KEYS = { interface: 'rtm-v3-volume-interface', match: 'rtm-v3-volume-match' } as const;
/** Menus, veto, celular e cápsulas de um lado; tudo o que se ouve na partida do outro. */
export type SoundCategory = keyof typeof CATEGORY_KEYS;
const MASTER_GAIN = 0.5;
const OPEN_HZ = 20000;
const MUFFLED_HZ = 620;

let context: AudioContext | null = null;
let master: GainNode | null = null;
/** Tudo que toca passa por aqui: aberto não muda nada, fechado abafa o jogo na câmera lenta. */
let veil: BiquadFilterNode | null = null;
let muffled = false;
/** Uma entrada por categoria, antes do volume geral. */
let buses: Record<SoundCategory, GainNode> | null = null;
let muted = readMuted();
let volume = readVolume(VOLUME_KEY);
const categoryVolume: Record<SoundCategory, number> = { interface: readVolume(CATEGORY_KEYS.interface), match: readVolume(CATEGORY_KEYS.match) };

function readMuted(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function readVolume(key: string): number {
  try {
    const saved = globalThis.localStorage?.getItem(key);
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

/** 0..1, multiplica o volume geral. */
export const getCategoryVolume = (category: SoundCategory): number => categoryVolume[category];

export function setCategoryVolume(category: SoundCategory, value: number): void {
  categoryVolume[category] = clamp01(value);
  try {
    globalThis.localStorage?.setItem(CATEGORY_KEYS[category], String(categoryVolume[category]));
  } catch {
    // Modo privado: vale só para esta sessão.
  }
  try {
    if (context && buses) buses[category].gain.setTargetAtTime(categoryVolume[category], context.currentTime, 0.01);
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
      buses = { interface: context.createGain(), match: context.createGain() };
      for (const category of ['interface', 'match'] as const) {
        buses[category].gain.value = categoryVolume[category];
        buses[category].connect(master);
      }
      requestSamples();
    }
    if (context.state === 'suspended' && !paused) void context.resume().catch(() => undefined);
    play({ ctx: context, out: master!, now: context.currentTime });
  } catch {
    // Som é enfeite: nunca derruba a partida.
  }
}

// ─── Gravações ───────────────────────────────────────────────────────────────

/** Tudo o que há em public/audio/sfx. Trocar um som é trocar o arquivo de mesmo nome; o README de lá diz onde cada um toca. */
export const SFX_FILES = [
  'ui_tick', 'whiteboard_click', 'map_ban', 'map_decided', 'wipe', 'phone_ring', 'call_good', 'call_bad', 'call_flat', 'pack_reveal',
  'round_start', 'round_end_win', 'round_end_loss', 'kill_hit', 'kill_headshot', 'climax_hit', 'slow_in', 'c4_beep', 'c4_explode',
  'crowd_roar', 'crowd_cheer', 'arena_ambience', 'radio_click', 'reload', 'smoke_pop', 'molotov_burn', 'flashbang', 'flashbang_ring', 'heartbeat',
  'shot_ak47', 'shot_rifle', 'shot_rifle_b', 'shot_pistol', 'shot_glock', 'shot_deagle', 'shot_silenced', 'shot_silenced_b', 'shot_smg',
  'shot_sniper', 'shot_scout', 'shot_knife', 'awp_fire', 'ak47_distant_b', 'bolt_cycle',
  'step_concrete_1', 'step_stone_2', 'impact_concrete_1', 'ricochet_1', 'whiz', 'knife_wall',
] as const;
export type SfxId = (typeof SFX_FILES)[number];

const INTERFACE_SFX: ReadonlySet<SfxId> = new Set<SfxId>(['ui_tick', 'whiteboard_click', 'map_ban', 'map_decided', 'wipe', 'phone_ring', 'call_good', 'call_bad', 'call_flat', 'pack_reveal']);
export const sfxCategory = (id: SfxId): SoundCategory => (INTERFACE_SFX.has(id) ? 'interface' : 'match');

const MATCH_SFX: readonly SfxId[] = SFX_FILES.filter((id) => !INTERFACE_SFX.has(id));

const samples = new Map<SfxId, AudioBuffer>();
/** Termina quando a gravação chegou ou falhou. É por onde o som contínuo espera a dele. */
const loads = new Map<SfxId, Promise<void>>();
/** Downloads de som ao mesmo tempo: 50 de uma vez no primeiro clique disputavam a banda com a própria tela. */
const LANES = 5;
const waiting: { id: SfxId; run: () => void }[] = [];
let busy = 0;
/** A partida foi aberta: os sons dela descem assim que houver contexto. */
let matchWanted = false;

/**
 * Ogg Vorbis onde o navegador abre; mp3 no Safari e no iOS, que não leem Vorbis em decodeAudioData. Sem `Audio` (teste, SSR), ogg.
 * Se um ogg baixar e não abrir, o resto vem em mp3: cada arquivo de public/audio/sfx tem os dois.
 */
let format: 'ogg' | 'mp3' = pickFormat();

function pickFormat(): 'ogg' | 'mp3' {
  try {
    if (typeof Audio === 'undefined') return 'ogg';
    return new Audio().canPlayType('audio/ogg; codecs="vorbis"') ? 'ogg' : 'mp3';
  } catch {
    return 'ogg';
  }
}

/** Em que formato os próximos sons vão ser pedidos. */
export const sfxFormat = (): 'ogg' | 'mp3' => format;

// tauri: é o launcher de macOS e Linux, que traz os arquivos com ele.
const canFetch = (): boolean => typeof window !== 'undefined' && typeof fetch === 'function' && /^(https?|tauri):$/.test(window.location?.protocol ?? '');

async function download(id: SfxId, ext: 'ogg' | 'mp3'): Promise<ArrayBuffer> {
  const r = await fetch(assetUrl(`audio/sfx/${id}.${ext}`));
  if (!r.ok || r.headers.get('content-type')?.includes('text/html')) throw new Error(id);
  return assetBytes(r);
}

/** Safari antigo (webkitAudioContext) só responde pelo callback; os outros, pela promessa. */
const decode = (ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> =>
  new Promise((ok, fail) => void ctx.decodeAudioData(data, ok, fail)?.then?.(ok, fail));

async function fetchSample(ctx: AudioContext, id: SfxId): Promise<AudioBuffer> {
  const ext = format;
  // Sem rede: silêncio, e nada de tentar o outro formato.
  const data = await download(id, ext);
  try {
    return await decode(ctx, data);
  } catch (error) {
    if (ext !== 'ogg') throw error;
    format = 'mp3';
    return decode(ctx, await download(id, 'mp3'));
  }
}

function pump(): void {
  while (busy < LANES && waiting.length) {
    busy++;
    waiting.shift()!.run();
  }
}

/** Começa (ou adianta) a gravação e devolve quando ela chegou ou falhou. `urgent` passa na frente da fila: alguém já pediu o som. */
function ensure(id: SfxId, urgent = false): Promise<void> {
  const known = loads.get(id);
  if (known) {
    const at = urgent ? waiting.findIndex((job) => job.id === id) : -1;
    if (at > 0) waiting.unshift(...waiting.splice(at, 1));
    return known;
  }
  const ctx = context;
  if (!ctx || !canFetch()) return Promise.resolve();
  const loaded = new Promise<void>((done) => {
    const job = {
      id,
      run: () => void fetchSample(ctx, id)
        .then((buffer) => void samples.set(id, buffer))
        // Sem rede, ou formato que o navegador não abre: este efeito fica em silêncio.
        .catch(() => undefined)
        .finally(() => {
          busy--;
          done();
          pump();
        }),
    };
    if (urgent) waiting.unshift(job);
    else waiting.push(job);
  });
  loads.set(id, loaded);
  pump();
  return loaded;
}

/** No primeiro som: os de menu. Os da partida só se ela já foi aberta. */
function requestSamples(): void {
  for (const id of INTERFACE_SFX) void ensure(id);
  if (matchWanted) for (const id of MATCH_SFX) void ensure(id);
}

/**
 * Chame ao entrar na partida, no 3D ou no replay: baixa tiros, passos e torcida, poucos de cada vez.
 * Não cria o som: sem contexto ainda (ninguém clicou, ou está no mudo), fica marcado e desce junto com ele.
 */
export function preloadMatchAudio(): void {
  matchWanted = true;
  if (context) for (const id of MATCH_SFX) void ensure(id);
}

// ─── Vozes ───────────────────────────────────────────────────────────────────

/** Teto de gravações tocando juntas. A torcida em volta não conta: ela não passa por sample(). */
export const MAX_VOICES = 20;
/** A mesma gravação marcada duas vezes em menos que isto é uma só: rajada no mesmo quadro vira estalo, não som. */
export const SAME_SFX_GAP_S = 0.03;
/** Cada voz e o instante, no relógio do contexto, em que ela já devia ter acabado. */
const voices = new Map<() => void, number>();
const lastStart = new Map<SfxId, number>();

/** Quantas gravações estão tocando ou marcadas para tocar. */
export const activeVoices = (): number => voices.size;

interface Play {
  gain: number;
  at?: number;
  rate?: number;
  /** Corte do agudo em Hz: longe perde brilho. */
  cut?: number;
  /** Segundos até sumir. Sem isso, a gravação toca inteira. */
  last?: number;
}

/** Toca a gravação. Se ela não está pronta, não toca nada e pede para baixar: a próxima vez já sai. */
function sample({ ctx, now }: Output, id: SfxId, { gain, at = 0, rate = 1, cut = 20000, last }: Play): void {
  const buffer = samples.get(id);
  if (!buffer) return void ensure(id, true);
  if (!buses) return;
  const start = now + at;
  const previous = lastStart.get(id);
  if (previous !== undefined && Math.abs(start - previous) < SAME_SFX_GAP_S) return;
  if (voices.size >= MAX_VOICES) {
    // onended que não veio (contexto interrompido no celular) não pode calar o jogo para sempre.
    for (const [free, end] of voices) if (end < ctx.currentTime - 1) free();
    if (voices.size >= MAX_VOICES) return;
  }
  lastStart.set(id, start);
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();
  let done = false;
  const free = () => {
    if (done) return;
    done = true;
    voices.delete(free);
    try {
      source.disconnect();
      filter.disconnect();
      env.disconnect();
    } catch {
      // Já desligado.
    }
  };
  voices.set(free, start + (last ?? buffer.duration / rate));
  source.onended = free;
  try {
    source.buffer = buffer;
    source.playbackRate.value = rate;
    filter.type = 'lowpass';
    filter.frequency.value = cut;
    env.gain.value = gain;
    source.connect(filter).connect(env).connect(buses[sfxCategory(id)]);
    source.start(start);
    if (last === undefined) return;
    env.gain.setValueAtTime(gain, start + last * 0.6);
    env.gain.linearRampToValueAtTime(0, start + last);
    source.stop(start + last);
  } catch (error) {
    free();
    throw error;
  }
}

const play = (id: SfxId, options: Play): void => withAudio((o) => sample(o, id, options));

/** O mesmo arquivo repetido em seguida soa mecânico: cada disparo sai um fio mais grave ou mais agudo. */
const vary = (rate = 1): number => rate * (0.97 + Math.random() * 0.06);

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

/** O tempo começa a desacelerar: um sopro que passa. */
export function playSlowIn(): void {
  play('slow_in', { gain: 0.45 });
}

/** O lance que decide o round: o estalo do abate por cima de uma pancada. */
export function playClimax(headshot: boolean): void {
  playKillDink(headshot);
  play('climax_hit', { gain: 0.7 });
}

/** O celular toca, baixo o bastante para não assustar. */
export function playPhoneRing(): void {
  play('phone_ring', { gain: 0.3 });
}

/** A vinheta que entra e sai do replay. */
export function playWipe(): void {
  play('wipe', { gain: 0.3 });
}

/** Um bipe. Mais agudo e mais alto conforme o tempo acaba. */
export function playC4Beep(secondsLeft: number): void {
  const urgency = 1 - clamp01(secondsLeft / 40);
  play('c4_beep', { gain: 0.14 + urgency * 0.16, rate: 1 + urgency * 0.25 });
}

export function playKillDink(headshot: boolean): void {
  if (headshot) play('kill_headshot', { gain: 0.6 });
  else play('kill_hit', { gain: 0.4 });
}

export function playRoundStart(): void {
  play('round_start', { gain: 0.45 });
}

export function playRoundEnd(userWon: boolean): void {
  if (userWon) play('round_end_win', { gain: 0.4 });
  else play('round_end_loss', { gain: 0.32 });
}

/** Toque seco da caneta na prancheta. */
export function playWhiteboardClick(): void {
  play('whiteboard_click', { gain: 0.4 });
}

/** Torcida. intensity 0..1 controla volume e duração; acima de 0,6 ela comemora. */
export function playCrowdRoar(intensity: number): void {
  const level = clamp01(intensity);
  if (level === 0) return;
  play(level >= 0.6 ? 'crowd_cheer' : 'crowd_roar', { gain: 0.1 + level * 0.35, rate: vary(), last: 1.8 + level * 2.8 });
}

/** Quanto mais rara a carta, mais alto e mais pesado o rasgo. */
const REVEALS: Record<string, Play> = {
  BASE: { gain: 0.4 },
  DESTAQUE: { gain: 0.48, rate: 0.97 },
  'MVP EVENTO': { gain: 0.56, rate: 0.93 },
  'MAJOR FOIL': { gain: 0.65, rate: 0.88 },
};

/** Só o Ultimate Team usa. Raridade desconhecida soa como BASE. */
export function playPackReveal(rarity: string): void {
  play('pack_reveal', REVEALS[rarity.toUpperCase()] ?? REVEALS.BASE);
}

/** Mapa banido: vidro quebrando. */
export function playMapBan(): void {
  play('map_ban', { gain: 0.45 });
}

/** O mapa da partida saiu. */
export function playMapDecided(): void {
  play('map_decided', { gain: 0.4 });
}

export function playUiTick(): void {
  play('ui_tick', { gain: 0.25 });
}

/** Rádio do time. */
export function playRadio(): void {
  play('radio_click', { gain: 0.3 });
}

/** A chamada virou alguma coisa. Esperar é só um toque bem baixo. */
export function playCallTurn(turn: 'good' | 'bad' | 'flat' | 'wait'): void {
  if (turn === 'wait') play('call_flat', { gain: 0.08 });
  else play(`call_${turn}`, { gain: 0.28 });
}

// ─── Karaokê: a única música sintetizada ─────────────────────────────────────

let noise: AudioBuffer | null = null;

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

// ─── Disparos e utilitárias ──────────────────────────────────────────────────

export type ShotSoundId = WeaponId | 'KNIFE';

interface ShotSound {
  file: SfxId;
  gain: number;
  /** De longe vira a rajada distante, que já vem com o eco. Pistola leve, SMG, silenciada e faca não têm eco: só ficam mais baixas. */
  echoes?: boolean;
  /** Segundos até o ferrolho, ouvido só de perto. */
  bolt?: number;
}

export const SHOT_SOUNDS: Record<ShotSoundId, ShotSound> = {
  'AK-47': { file: 'shot_ak47', gain: 0.85, echoes: true },
  M4A4: { file: 'shot_rifle', gain: 0.8, echoes: true },
  FAMAS: { file: 'shot_rifle_b', gain: 0.85, echoes: true },
  Galil: { file: 'shot_rifle_b', gain: 0.9, echoes: true },
  'M4A1-S': { file: 'shot_silenced_b', gain: 0.45 },
  'USP-S': { file: 'shot_silenced', gain: 0.4 },
  'Glock-18': { file: 'shot_glock', gain: 0.6 },
  'Desert Eagle': { file: 'shot_deagle', gain: 0.85, echoes: true },
  MP9: { file: 'shot_smg', gain: 0.6 },
  'SSG 08': { file: 'shot_scout', gain: 0.85, echoes: true, bolt: 0.5 },
  AWP: { file: 'awp_fire', gain: 0.95, bolt: 0.55 },
  KNIFE: { file: 'shot_knife', gain: 0.4 },
};

/** `distance` 0 na mão da câmera, 1 do outro lado do mapa: longe perde agudo e volume. `delay` em segundos. */
export function playWeaponShot(weapon: ShotSoundId, distance = 0, delay = 0): void {
  const { file, gain, echoes, bolt } = SHOT_SOUNDS[weapon];
  const far = clamp01(distance);
  const level = (1 - far * 0.82) * 0.75;
  const cut = 18000 - far * 15000;
  withAudio((o) => {
    if (echoes && far > 0.22) return sample(o, 'ak47_distant_b', { at: delay, gain: 0.85 * level, rate: vary(weapon === 'AK-47' ? 1 : 1.12), cut });
    sample(o, file, { at: delay, gain: gain * level, rate: vary(), cut });
    if (bolt !== undefined && far < 0.25) sample(o, 'bolt_cycle', { at: delay + bolt, gain: 0.3 * level });
  });
}

export function playReload(): void {
  play('reload', { gain: 0.35 });
}

export function playSmokePop(distance = 0): void {
  play('smoke_pop', { gain: 0.35 * (1 - clamp01(distance) * 0.75) });
}

export function playMolotov(distance = 0): void {
  play('molotov_burn', { gain: 0.4 * (1 - clamp01(distance) * 0.75) });
}

/** Passo de bota. `surface` escolhe a gravação; quem anda devagar não faz barulho e nem chega aqui. */
export function playFootstep(distance = 0, surface: 'concrete' | 'stone' = 'stone', left = false): void {
  const level = (1 - clamp01(distance)) ** 1.6;
  if (level < 0.03) return;
  play(surface === 'concrete' ? 'step_concrete_1' : 'step_stone_2', { gain: 0.4 * level, rate: left ? 0.94 : 1.05, cut: 2500 + level * 9000 });
}

/** Bala na parede. De vez em quando, ricochete. */
export function playImpact(distance = 0, ricochet = false): void {
  const level = 1 - clamp01(distance) * 0.85;
  play(ricochet ? 'ricochet_1' : 'impact_concrete_1', { gain: 0.3 * level, cut: 4000 + level * 12000 });
}

export function playExplosion(distance = 0): void {
  const level = 1 - clamp01(distance) * 0.7;
  play('c4_explode', { gain: 1.1 * level, cut: 3000 + level * 15000 });
}

/** Estouro da flash e, quando ela pega em cheio, o zumbido no ouvido. `intensity` 0..1 é quanto ela pegou. */
export function playFlashbang(intensity: number): void {
  const level = clamp01(intensity);
  play('flashbang', { gain: 0.3 + level * 0.35 });
  if (level >= 0.5) play('flashbang_ring', { gain: 0.25 * level });
}

/** Intervalo entre batidas no clutch: de 1 s a 0,45 s. */
export function heartbeatIntervalSec(intensity: number): number {
  return 1 - 0.55 * clamp01(intensity);
}

/** Uma batida dupla. */
export function playHeartbeat(intensity: number): void {
  const level = clamp01(intensity);
  if (level === 0) return;
  play('heartbeat', { gain: 0.2 + level * 0.5 });
}

// ─── Ambiência de arena ──────────────────────────────────────────────────────

/** Paris não tem etapa no calendário, mas o som da Accor Arena já existe para quando tiver. */
export type ArenaSoundId = VenueThemeId | 'paris';

export interface ArenaTheme {
  id: ArenaSoundId;
  label: string;
  /** Cauda da reverberação em segundos. */
  reverb: number;
  /** Centro do murmúrio da torcida em Hz, realçado na gravação: baixo = arena funda, alto = público agudo. */
  murmur: number;
  /** Quanto a torcida reage a uma jogada, 0..1. */
  passion: number;
}

export const ARENA_THEMES: Record<ArenaSoundId, ArenaTheme> = {
  rio: { id: 'rio', label: 'Rio de Janeiro', reverb: 1.9, murmur: 720, passion: 1 },
  katowice: { id: 'katowice', label: 'Cracóvia, TAURON Arena', reverb: 4.6, murmur: 380, passion: 0.85 },
  cologne: { id: 'cologne', label: 'Colônia, Lanxess', reverb: 5.4, murmur: 460, passion: 0.95 },
  copenhagen: { id: 'copenhagen', label: 'Copenhague, Royal Arena', reverb: 2.8, murmur: 600, passion: 0.75 },
  paris: { id: 'paris', label: 'Paris, Accor Arena', reverb: 3.2, murmur: 660, passion: 0.95 },
  shanghai: { id: 'shanghai', label: 'Xangai, Oriental Sports Center', reverb: 3.6, murmur: 840, passion: 0.9 },
  budapest: { id: 'budapest', label: 'Budapeste, MVM Dome', reverb: 3.8, murmur: 620, passion: 0.9 },
  austin: { id: 'austin', label: 'Austin, Moody Center', reverb: 2.4, murmur: 560, passion: 0.85 },
  riyadh: { id: 'riyadh', label: 'Riad, Boulevard City', reverb: 2.1, murmur: 540, passion: 0.7 },
  cluj: { id: 'cluj', label: 'Cluj-Napoca, BT Arena', reverb: 2.6, murmur: 610, passion: 0.85 },
  astana: { id: 'astana', label: 'Astana, Barys Arena', reverb: 3.4, murmur: 500, passion: 0.85 },
  belgrade: { id: 'belgrade', label: 'Belgrado, Belgrade Arena', reverb: 4.2, murmur: 470, passion: 0.95 },
  gaia: { id: 'gaia', label: 'Vila Nova de Gaia, SAW Esports Arena', reverb: 0.8, murmur: 560, passion: 0.5 },
  buenosAires: { id: 'buenosAires', label: 'Buenos Aires, Movistar Arena', reverb: 2.6, murmur: 700, passion: 1 },
  malta: { id: 'malta', label: 'Estúdio de Malta', reverb: 0.9, murmur: 520, passion: 0.4 },
  bootcamp: { id: 'bootcamp', label: 'Estúdio técnico', reverb: 0.4, murmur: 260, passion: 0.1 },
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
  bus: GainNode;
  /** Só o murmúrio: cai no clutch, quando a arena prende a respiração. */
  bed: GainNode;
  wet: AudioNode;
  source: AudioBufferSourceNode;
}

let arenaNodes: ArenaNodes | null = null;
let wantedArena: { theme: ArenaTheme; crowd: number } | null = null;
let arenaTension = 0;
let arenaHush = 0;
/** Em jogo de mata-mata a torcida não esfria entre as jogadas. */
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

/** Liga o som da arena. `crowdSize` 0 é estúdio sem público: fica em silêncio. Chamar de novo troca de sede. */
export function startArenaAmbience(theme: ArenaTheme | ArenaSoundId, crowdSize = 12000): void {
  const chosen = typeof theme === 'string' ? ARENA_THEMES[theme] : theme;
  // Até 1 a pontuação é direta: quem religa o som passa de volta o valor já normalizado.
  const crowd = crowdSize <= 1 ? clamp01(crowdSize) : clamp01(crowdSize / 15000);
  stopArenaAmbience();
  const wanted = wantedArena = { theme: chosen, crowd };
  withAudio(({ ctx }) => {
    void ensure('arena_ambience', true).then(() => {
      const buffer = samples.get('arena_ambience');
      // Enquanto o som subia, a partida pode ter fechado ou trocado de sede.
      if (!buffer || !buses || wantedArena !== wanted) return;
      const out = buses[sfxCategory('arena_ambience')];
      const now = ctx.currentTime;
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(0.0001, now);
      bus.gain.exponentialRampToValueAtTime(1, now + 1.5);
      bus.connect(out);
      const wet = ctx.createConvolver();
      wet.buffer = impulse(ctx, chosen.reverb);
      const send = ctx.createGain();
      send.gain.value = 0.1 + chosen.reverb * 0.06;
      bus.connect(send).connect(wet).connect(out);
      const bed = ctx.createGain();
      bed.connect(bus);
      const source = ctx.createBufferSource();
      const color = ctx.createBiquadFilter();
      const level = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      // O mp3 do Safari traz um fio de silêncio nas pontas: a volta pula 50 ms de cada lado, e a emenda some nos dois formatos.
      if (buffer.duration > 1) {
        source.loopStart = 0.05;
        source.loopEnd = buffer.duration - 0.05;
      }
      color.type = 'peaking';
      color.frequency.value = chosen.murmur;
      color.Q.value = 0.7;
      color.gain.value = 4;
      level.gain.value = 0.33 * crowd;
      source.connect(color).connect(level).connect(bed);
      source.start(now, buffer.duration > 1 ? 0.05 + Math.random() * (buffer.duration - 0.1) : 0);
      arenaNodes = { bus, bed, wet, source };
      setArenaTension(arenaTension);
    }).catch(() => undefined);
  });
}

export function stopArenaAmbience(): void {
  wantedArena = null;
  const nodes = arenaNodes;
  arenaNodes = null;
  if (!nodes) return;
  try {
    const now = context!.currentTime;
    nodes.bus.gain.setTargetAtTime(0, now, 0.15);
    nodes.source.stop(now + 0.8);
    setTimeout(() => {
      nodes.bus.disconnect();
      nodes.wet.disconnect();
    }, 6000);
  } catch {
    // Contexto já fechado: não há o que parar.
  }
}

/** 0 = jogo comum, 1 = final. A torcida fica mais alta o jogo todo. */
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
  playCrowdRoar(power);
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
  // O rádio abre a fala, mais alto quanto maior a empolgação.
  play('radio_click', { gain: 0.1 + rank * 0.04 });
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
