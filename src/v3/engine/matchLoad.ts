// Carga da partida: em que etapa está, quanto já chegou e se falhou. Quem carrega avisa com `loadStep`, de onde estiver;
// a tela de carregamento só lê. Há uma partida na tela por vez, então o estado é um só.
import { remoteSize } from '../assets.ts';

/** Na ordem em que a pessoa vê acontecer: o mapa baixa, os dez entram, a luz assenta, o round é simulado. */
export const LOAD_STEPS = ['map', 'teams', 'light', 'round'] as const;
export type LoadStep = (typeof LOAD_STEPS)[number];
/** Parte da espera que cada etapa costuma levar. */
export const LOAD_SHARE: Record<LoadStep, number> = { map: 0.4, teams: 0.1, light: 0.4, round: 0.1 };

export interface MatchLoad {
  /** A partida que está abrindo; vazio quando não há nenhuma. */
  id: string;
  /** De 0 a 1 em cada etapa. Nunca anda para trás. */
  parts: Readonly<Record<LoadStep, number>>;
  /** Peso do que já chegou, em bytes. */
  bytes: number;
  failed: boolean;
  /** Sobe a cada nova tentativa: quem carrega recomeça quando ele muda. */
  attempt: number;
  /** A entrada dos times está na frente, e a carga segue por trás dela. */
  covered: boolean;
  /** A pessoa cansou de esperar pelo 3D: esta partida abre pelo minimapa. */
  flat: boolean;
}

/** Onde a etapa da luz muda de assunto. Quem anda com ela é `lit`, em matchScene.ts. */
const LIGHT_MARKS = [['scene', 0.35], ['shaders', 0.9]] as const;
/** Em quantos ms, desde Jogar ou Tentar de novo, a carga passou de cada ponto. */
export type LoadTimes = Partial<Record<LoadStep | (typeof LIGHT_MARKS)[number][0] | 'photos' | 'flat', number>>;

const START: MatchLoad = { id: '', parts: { map: 0, teams: 0, light: 0, round: 0 }, bytes: 0, failed: false, attempt: 0, covered: false, flat: false };
/** Arquivos que contam no peso, e quanto os de um mapa somam em média. */
const COUNTED = /\/(maps3d|models|textures)\//;
const OF_MAP = /\/maps3d\//;
const MAP_BYTES = 11e6;

let load = START;
let mapBytes = 0;
let began = 0;
let times: LoadTimes = {};
let watch: PerformanceObserver | null = null;
let scene = new AbortController();
let stirredUntil = 0;
const listeners = new Set<() => void>();
const publish = (change: Partial<MatchLoad>): void => {
  load = { ...load, ...change };
  for (const tell of listeners) tell();
};

export const readMatchLoad = (): MatchLoad => load;
export const onMatchLoad = (tell: () => void): (() => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

function startClock(): void {
  began = performance.now();
  times = {};
}
const clock = (mark: keyof LoadTimes): void => { times[mark] ??= performance.now() - began; };

/** A pessoa pediu para abrir esta partida. */
export function beginLoad(id: string): void {
  endLoad();
  startClock();
  publish({ id });
  if (typeof PerformanceObserver === 'undefined') return;
  // O navegador conta o que baixou, sem que cada carregador precise saber desta tela.
  watch = new PerformanceObserver((list) => {
    for (const file of list.getEntries() as PerformanceResourceTiming[]) if (COUNTED.test(file.name)) loadBytes(file.encodedBodySize || remoteSize(file.name), OF_MAP.test(file.name));
  });
  watch.observe({ type: 'resource' });
}

/** Saiu da partida, abrindo ou aberta. */
export function endLoad(): void {
  watch?.disconnect();
  watch = null;
  mapBytes = 0;
  load = START;
}

/** Uma etapa andou: `part` de 0 a 1, ou terminou, sem `part`. */
export function loadStep(step: LoadStep, part = 1): void {
  const to = Math.min(1, part);
  if (!load.id || !(to > load.parts[step])) return;
  if (step === 'light') for (const [mark, at] of LIGHT_MARKS) if (to >= at) clock(mark);
  if (to === 1) clock(step);
  publish({ parts: { ...load.parts, [step]: to } });
  if (isReady(load)) watch?.disconnect();
}

/** Tudo que a cena baixa chegou. É no meio da montagem dos materiais, e a barra não muda por isso. */
export function photosArrived(): void {
  if (load.id) clock('photos');
}

/** Chegaram mais `bytes`. Worker que baixa por conta própria avisa por aqui: o navegador não conta os dele nesta página. */
export function loadBytes(bytes: number, map = true): void {
  if (!load.id || !(bytes > 0)) return;
  publish({ bytes: load.bytes + bytes });
  if (!map) return;
  mapBytes += bytes;
  // O último pedaço é de quem carrega: só ele sabe que o mapa abriu.
  loadStep('map', Math.min(0.95, mapBytes / MAP_BYTES));
}

/** Um arquivo que faltou. Com a partida já na tela, quem carrega resolve sozinho. */
export function loadFailed(): void {
  if (load.id && !isReady(load)) publish({ failed: true });
}
export function retryLoad(): void {
  mapBytes = 0;
  startClock();
  publish({ ...START, id: load.id, attempt: load.attempt + 1, flat: load.flat });
}
/** Sinal de quem baixa o que só a cena 3D usa. Pegue um a cada pedido: quando a pessoa escolhe o minimapa, ele corta o que está no caminho. */
export const sceneSignal = (): AbortSignal => scene.signal;
/** A mesma partida, pelo minimapa. O que já chegou continua valendo, e a rede fica para o que falta dele. */
export function goFlat(): void {
  if (!load.id || load.flat) return;
  clock('flat');
  scene.abort();
  scene = new AbortController();
  publish({ flat: true, failed: false });
}
/** A entrada dos times cobre a tela de carregamento, ou devolve a vez a ela. */
export function coverLoad(covered: boolean): void {
  if (load.id && load.covered !== covered) publish({ covered });
}

/** A entrada dos times se mexe pelos próximos `ms`. */
export const stir = (ms: number): void => { stirredUntil = performance.now() + ms; };
/** A entrada dos times está no meio de um movimento: quem prende a placa de vídeo espera ele acabar. */
export const isStirring = (): boolean => load.covered && performance.now() < stirredUntil;

/** A cena está pronta: falta só o round andar. */
export const isStaged = ({ parts }: MatchLoad): boolean => parts.map === 1 && parts.teams === 1 && parts.light === 1;
export const isReady = (state: MatchLoad): boolean => isStaged(state) && state.parts.round === 1;
/** A tela de carregamento está parada na frente: ninguém vê a partida nem a entrada dos times. */
export const isWaiting = (): boolean => !!load.id && !load.covered && !isReady(load);
/** Os tempos da última carga. Ficam depois de sair da partida: vão no relato de quem achou um problema, e só nele. */
export const lastLoad = (): Readonly<LoadTimes> => times;
export const loadedPart = ({ parts }: MatchLoad): number => LOAD_STEPS.reduce((sum, step) => sum + parts[step] * LOAD_SHARE[step], 0);
/** A primeira etapa que ainda não acabou. */
export const currentStep = ({ parts }: MatchLoad): LoadStep => LOAD_STEPS.find((step) => parts[step] < 1) ?? 'round';
