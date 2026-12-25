// Conta o que chega à placa e quanto cada quadro ocupa a thread da tela. Mede por fora: o jogo não sabe que está sendo medido.
export interface Frame { t: number; gap: number; js: number; gpu: number; calls: number; tris: number; binds: number; w: number; h: number }
const query = new URLSearchParams(location.search);
const noDraw = query.get('gpu') === 'off';
const now = { calls: 0, tris: 0, binds: 0, w: 0, h: 0 };
export const probe = {
  frames: [] as Frame[], long: [] as { t: number; ms: number }[], loaf: [] as { t: number; ms: number; block: number; top: string }[],
  shaders: 0, uploads: 0, textures: 0, total: { calls: 0, tris: 0 }, gl: null as WebGL2RenderingContext | null,
  marks: {} as Record<string, number>, targets: {} as Record<string, number>,
};
Object.assign(window, { __probe: probe });

const seed = Number(query.get('seed') ?? 7);
let state = seed;
Math.random = () => { state = (state + 0x6d2b79f5) | 0; let x = Math.imul(state ^ (state >>> 15), 1 | state); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };

const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: never[]) => unknown>;
const wrap = (name: string, before: (args: number[]) => void, skip = false) => {
  const real = proto[name];
  proto[name] = function (this: WebGL2RenderingContext, ...args: never[]) {
    probe.gl = this;
    before(args as unknown as number[]);
    return skip ? undefined : real.apply(this, args);
  };
};
// ?check=1: em produção o jogo não lê o resultado da compilação, e shader quebrado só some da tela. Aqui ele vira aviso.
if (query.get('check')) {
  const link = proto.linkProgram;
  proto.linkProgram = function (this: WebGL2RenderingContext, ...args: never[]) {
    link.apply(this, args);
    if (!this.getProgramParameter(args[0], this.LINK_STATUS)) console.error('Shader quebrado:', this.getProgramInfoLog(args[0]), ...(this.getAttachedShaders(args[0]) ?? []).map((s) => this.getShaderInfoLog(s)));
  };
}
// ?gi=off: sem a luz assada, a cena usa a malha e a luz de reserva.
if (query.get('gi') === 'off') {
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => (/_gi\./.test(String(input)) ? Promise.resolve(new Response(null, { status: 404 })) : real(input, init));
}
// ?renderer=<nome>: finge outra placa, para ver o automático escolher.
const alias = query.get('renderer');
if (alias) {
  const ask = proto.getParameter;
  proto.getParameter = function (this: WebGL2RenderingContext, ...args: never[]) { return (args[0] as number) === 0x9246 ? alias : ask.apply(this, args); };
}
const count = (mode: number, n: number, times = 1) => { probe.total.calls++; if (mode === 4) probe.total.tris += (n / 3) * times; now.calls++; if (mode === 4) now.tris += (n / 3) * times; };
wrap('drawElements', ([mode, n]) => count(mode, n), noDraw);
wrap('drawArrays', ([mode, , n]) => count(mode, n), noDraw);
wrap('drawElementsInstanced', ([mode, n, , , times]) => count(mode, n, times), noDraw);
wrap('drawArraysInstanced', ([mode, , n, times]) => count(mode, n, times), noDraw);
wrap('blitFramebuffer', () => {}, noDraw);
wrap('bindFramebuffer', () => { now.binds++; });
wrap('linkProgram', () => { probe.shaders++; });
wrap('createTexture', () => { probe.textures++; });
wrap('texSubImage3D', () => { probe.uploads++; });
wrap('texSubImage2D', () => { probe.uploads++; });
wrap('viewport', ([, , w, h]) => { if (w * h > now.w * now.h) [now.w, now.h] = [w, h]; });

const ask = window.requestAnimationFrame.bind(window);
let last = 0, stamp = -1, js = 0;
/** Soma os callbacks do mesmo quadro; o quadro só conta se desenhou. */
window.requestAnimationFrame = (run) => ask((t) => {
  if (t !== stamp) {
    if (now.calls > 0) {
      const { frames } = probe;
      frames.push({ t: stamp, gap: last ? stamp - last : 0, js, gpu: 0, ...now });
      last = stamp;
    }
    Object.assign(now, { calls: 0, tris: 0, binds: 0, w: 0, h: 0 });
    js = 0;
    stamp = t;
  }
  const began = performance.now();
  run(t);
  js += performance.now() - began;
});
const see = (type: string, tell: (e: PerformanceEntry) => void) => { try { new PerformanceObserver((l) => l.getEntries().forEach(tell)).observe({ type, buffered: true }); } catch { /* navegador sem este tipo */ } };
see('longtask', (e) => probe.long.push({ t: e.startTime, ms: e.duration }));
see('long-animation-frame', (e) => {
  const { blockingDuration = 0, scripts = [] } = e as unknown as { blockingDuration?: number; scripts?: { duration: number; invoker: string; sourceFunctionName: string }[] };
  const top = [...scripts].sort((a, b) => b.duration - a.duration)[0];
  probe.loaf.push({ t: e.startTime, ms: e.duration, block: blockingDuration, top: top ? `${top.invoker} ${top.sourceFunctionName} ${Math.round(top.duration)}` : '' });
});
