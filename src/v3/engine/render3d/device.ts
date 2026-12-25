// O que esta máquina aguenta. Um contexto de prova diz se há WebGL2 e qual é a placa. Ele é largado na hora: o navegador
// limita quantos ficam vivos.
import type { Quality } from './environment.ts';

export interface Gpu {
  /** O navegador abre uma cena agora. */
  ok: boolean;
  /** Sem aceleração de vídeo quem desenha é o processador, a uns dois quadros por segundo. */
  software: boolean;
  name: string;
}

const SOFTWARE = /swiftshader|llvmpipe|basic render/i;
/** Vídeo embutido no processador, de celular e de notebook de entrada. "Radeon Graphics" sem número é sempre o embutido. */
const WEAK = /\bU?HD Graphics\b|\bIris\b|\bRadeon(\(TM\))? (Vega \d+ |R\d )?Graphics\b|\bAdreno\b|\bMali\b|\bPowerVR\b|\bVideoCore\b|\bGeForce (MX|GT )\d/i;
/** Destes, os que não alisam serrilhado de graça: a multiamostragem é metade do quadro. */
const FRAIL = /\bU?HD Graphics\b/i;
let known: Gpu | null = null;

/** `again` pergunta de novo: o navegador que recusou agora pode aceitar daqui a um minuto. */
export function readGpu(again = false): Gpu {
  if (known && !again) return known;
  const gl = document.createElement('canvas').getContext('webgl2'),
    info = gl?.getExtension('WEBGL_debug_renderer_info'),
    name = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : (known?.name ?? '');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  known = { ok: !!gl, software: SOFTWARE.test(name), name };
  return known;
}

let fps: number | null = null;
/** Quadros por segundo da última partida em 3D desta visita, para o relato de problema. */
export const lastFps = (): number | null => fps;
export const noteFps = (now: number | null): void => void (fps = now ?? fps);

/** Placa que, no automático, abre no gráfico leve. */
export const weakGpu = ({ software, name }: Pick<Gpu, 'software' | 'name'>): boolean => software || WEAK.test(name);
/** Placa em que nem o gráfico leve multiamostra. */
export const frailGpu = ({ software, name }: Pick<Gpu, 'software' | 'name'>): boolean => software || FRAIL.test(name);

export const deviceQuality = (): Quality =>
  (window.innerWidth < 760 || (navigator.hardwareConcurrency ?? 8) <= 4 || weakGpu(readGpu()) ? 'low' : 'high');
