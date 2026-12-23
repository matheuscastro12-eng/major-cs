// Sobe o Xash3D (WASM) num canvas, com o mapa e os modelos do projeto, e devolve a memória por onde a partida entra.
import filesystemUrl from 'xash3d-fwgs/filesystem_stdio.wasm?url';
import menuUrl from 'xash3d-fwgs/libmenu.wasm?url';
import rendererUrl from 'xash3d-fwgs/libref_webgl2.wasm?url';
import engineUrl from 'xash3d-fwgs/xash.wasm?url';
import type { MapId } from '../../types.ts';
import { CONFIG, DELTA, GAMEINFO } from './files.ts';
import { AT, STATE_FLOATS, VERSION } from './protocol.ts';
import clientUrl from './wasm/client.wasm?url';
import serverUrl from './wasm/server.wasm?url';

export interface EngineFile { path: string; data: Uint8Array | string }
export interface GotvEngine {
  /** Rascunho do quadro, no formato de protocol.ts. */
  readonly state: Float32Array;
  /** Entrega o rascunho à engine. */
  flush(): void;
  command(line: string): void;
  /** Avança e desenha um quadro. A engine não tem relógio próprio: quem manda é o quadro da página. */
  step(now: number): void;
  /** Carrega um .mdl que já está nos arquivos, com este número. */
  model(slot: number, path: string): Promise<void>;
  /** Resolve quando o motor aceita corpos: alguns quadros depois de o mapa abrir. */
  readonly live: Promise<void>;
  /** Tamanho do canvas mudou. */
  resize(width: number, height: number): void;
  stop(): void;
}

const START_MS = 45_000;

export async function startEngine(canvas: HTMLCanvasElement, mapId: MapId, files: readonly EngineFile[], onLog?: (line: string) => void): Promise<GotvEngine> {
  const { Xash3D } = await import('xash3d-fwgs');
  // A tela cheia e o mouse são da página. Sem isto a engine toma os dois no primeiro clique.
  canvas.requestFullscreen = canvas.requestPointerLock = () => Promise.resolve();
  // Sem suavização a borda dos prédios serrilha; o motor não pede, então o pedido é feito aqui.
  const open = HTMLCanvasElement.prototype.getContext;
  canvas.getContext = ((kind: string, options?: WebGLContextAttributes) => open.call(canvas, kind, { ...options, antialias: true, powerPreference: 'high-performance' })) as typeof canvas.getContext;
  let address = 0;
  const listeners = new Set<(line: string) => void>();
  const log = (line: string) => {
    onLog?.(line);
    for (const l of listeners) l(line);
  };
  /** A engine só fala pelo console: espera a linha que casa. */
  const said = (pattern: RegExp, what: string) => new Promise<RegExpExecArray>((resolve, reject) => {
    const timer = setTimeout(() => { listeners.delete(check); reject(new Error(`engine: ${what} não respondeu`)); }, START_MS);
    const check = (line: string) => {
      const found = pattern.exec(line);
      if (!found) return;
      clearTimeout(timer);
      listeners.delete(check);
      resolve(found);
    };
    listeners.add(check);
  });

  // A engine pede o próximo quadro dentro do anterior. Guardar o pedido dela, em vez de deixar o navegador chamar, põe as
  // duas camadas no mesmo quadro: sem isto a de cima anda um quadro à frente da de baixo.
  let next: FrameRequestCallback | null = null;
  const real = window.requestAnimationFrame;
  const capture = () => { window.requestAnimationFrame = (callback) => { next = callback; return 0; }; };
  const release = () => { window.requestAnimationFrame = real; };
  const step = (now: number) => {
    const callback = next;
    if (!callback) return;
    next = null;
    capture();
    try { callback(now); } finally { release(); }
  };
  const x = new Xash3D({
    canvas,
    arguments: ['-dev', '1', '-noenginejoy', '-nosound', '-windowed', '-width', String(canvas.width), '-height', String(canvas.height)],
    libraries: {
      filesystem: filesystemUrl, xash: engineUrl, menu: menuUrl, client: clientUrl, server: serverUrl,
      render: { gles3compat: rendererUrl, gl4es: rendererUrl },
    },
    module: {
      print: log,
      printErr: log,
      // O programa principal roda logo depois disto e sai lançando exceção: a microtarefa devolve o relógio da página.
      onRuntimeInitialized: () => { capture(); queueMicrotask(release); },
    } as never,
  });
  await x.init();
  if (!x.em) throw new Error('engine: WASM não iniciou');
  const { FS } = x.em as unknown as { FS: { mkdirTree(path: string): void; writeFile(path: string, data: Uint8Array | string): void; chdir(path: string): void } };
  const all: EngineFile[] = [
    // A engine só confere se a fonte do console existe; ela nunca aparece.
    { path: 'gfx/conchars', data: new Uint8Array(16) }, { path: 'gameinfo.txt', data: GAMEINFO }, { path: 'delta.lst', data: DELTA }, { path: 'rtm.cfg', data: `${CONFIG}\n` }, ...files,
  ];
  for (const { path, data } of all) {
    const full = `/rwdir/valve/${path}`;
    FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
    FS.writeFile(full, data);
  }
  FS.chdir('/rwdir');
  const live = said(/rtm_live/, 'a partida').then(() => {});
  live.catch(() => {});
  const loaded = said(/rtm_state (\d+) (\d+)/, 'o cliente');
  x.main();
  /** Até o mapa abrir ninguém desenha: o relógio daqui empurra o carregamento. */
  const boot = setInterval(() => step(performance.now()), 8);
  // O comando só existe depois que o cliente carrega; até lá ele cai no vazio.
  const ask = setInterval(() => x.Cmd_ExecuteString('rtm_state'), 100);
  try {
    const [, at, size] = await loaded;
    if (Number(size) !== STATE_FLOATS * 4) throw new Error(`engine: memória de ${size} bytes, esperava ${STATE_FLOATS * 4}. Rode gotv-engine/build.sh`);
    address = Number(at);
    clearInterval(ask);
    const opened = said(/Host_Error.*|rtm_vidinit/, 'o mapa');
    x.Cmd_ExecuteString('exec rtm.cfg');
    x.Cmd_ExecuteString(`map ${mapId}`);
    const [line] = await opened;
    if (line.includes('Host_Error')) throw new Error(`engine: ${line}`);
  } catch (error) {
    clearInterval(boot);
    throw error;
  } finally {
    clearInterval(ask);
  }
  const memory = x.em as unknown as { getValue(at: number, type: 'float'): number; writeArrayToMemory(bytes: Uint8Array, at: number): void };
  // Daqui em diante quem chama o quadro é a página.
  void live.finally(() => clearInterval(boot)).catch(() => {});
  if (memory.getValue(address + AT.version * 4, 'float') !== VERSION) throw new Error('engine: versão do protocolo diferente');
  const state = new Float32Array(STATE_FLOATS);
  const bytes = new Uint8Array(state.buffer);
  state[AT.version] = VERSION;
  state[AT.fov] = 90;
  return {
    state,
    live,
    flush: () => memory.writeArrayToMemory(bytes, address),
    command: (line) => x.Cmd_ExecuteString(line),
    step,
    async model(slot, path) {
      const answer = said(new RegExp(`rtm_model ${slot} (ok|falhou)`), path);
      x.Cmd_ExecuteString(`rtm_model ${slot} ${path}`);
      if ((await answer)[1] !== 'ok') throw new Error(`engine: ${path} não carregou`);
    },
    resize(width, height) {
      canvas.width = width;
      canvas.height = height;
      x.Cmd_ExecuteString(`vid_setmode ${width} ${height}`);
    },
    stop() {
      clearInterval(boot);
      next = null;
      try { x.quit(); } catch { /* o motor sai lançando exceção */ }
    },
  };
}
