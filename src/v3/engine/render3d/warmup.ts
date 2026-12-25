import { isWaiting } from '../matchLoad.ts';

/**
 * Aquecimento da cena em fatias ociosas, um item por fatia (cada item cabe em ~8 ms). Item que devolve
 * promessa (compilação paralela de shader) segura a fila até resolver, sem ocupar o quadro. `cancel()` para tudo, inclusive o que ainda está esperando.
 */
export type WarmItem = () => void | Promise<unknown>;

export interface WarmScheduler {
  /** Agenda `run` para quando o navegador estiver ocioso. Devolve como desmarcar. */
  idle(run: () => void): () => void;
}

const browserScheduler = (): WarmScheduler => ({
  idle(run) {
    const g = globalThis as typeof globalThis & {
      requestIdleCallback?: (cb: (d: { timeRemaining(): number }) => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (g.requestIdleCallback && g.cancelIdleCallback) {
      const id = g.requestIdleCallback(() => run(), { timeout: 200 });
      return () => g.cancelIdleCallback!(id);
    }
    const id = setTimeout(() => run(), 16);
    return () => clearTimeout(id);
  },
});

export interface Warmup {
  cancel(): void;
  /** Resolve quando a fila acaba ou é cancelada. */
  readonly done: Promise<void>;
  readonly cancelled: boolean;
}

export function warmInSlices(items: readonly WarmItem[], scheduler: WarmScheduler = browserScheduler()): Warmup {
  const queue = items.slice();
  let cancelled = false;
  let unschedule: (() => void) | null = null;
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });

  const next = () => {
    if (cancelled) return;
    if (!queue.length) {
      finish();
      return;
    }
    unschedule = scheduler.idle(() => {
      unschedule = null;
      if (cancelled) return;
      const item = queue.shift()!;
      let result: void | Promise<unknown>;
      try {
        result = item();
      } catch {
        result = undefined; // aquecer é opcional: um item ruim não para a fila
      }
      if (result instanceof Promise) {
        void result.catch(() => {}).then(next);
        return;
      }
      next();
    });
  };
  next();

  return {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      unschedule?.();
      unschedule = null;
      queue.length = 0;
      finish();
    },
    done,
    get cancelled() { return cancelled; },
  };
}

/** Espera `promise`, mas nunca mais que `ms`. Resolve `false` no teto. */
export function withCap(promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    promise.then(() => { clearTimeout(timer); resolve(true); }, () => { clearTimeout(timer); resolve(true); });
  });
}

// ─── Trabalho em etapas ──────────────────────────────────────────────────────

/** Roda todas as etapas de uma vez: testes e scripts, que não têm tela para travar. */
export function finishNow<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** O começo do próximo quadro, depois de o navegador pintar o anterior. Aba escondida não pinta: aí vale o relógio. */
const nextFrame = () => new Promise<void>((resolve) => {
  let waiting = true;
  const go = () => {
    if (!waiting) return;
    waiting = false;
    clearTimeout(timer);
    setTimeout(resolve, 0);
  };
  const timer = setTimeout(go, 120);
  requestAnimationFrame(go);
});

/** Devolve a vez ao navegador sem esperar por um quadro, que não vem enquanto a placa de vídeo está presa. */
const nextTurn = () => new Promise<void>((resolve) => { setTimeout(resolve); });

export interface Pace {
  /** Devolve a vez se a fatia atual já gastou a parte dela, ou sempre, com `force`. */
  (force?: boolean): Promise<void>;
  /** Uma etapa por vez, com respiro entre elas. */
  run: <T>(steps: Generator<void, T>) => Promise<T>;
}

/**
 * Divide um trabalho longo da tela em fatias de uns `budget` ms, uma por quadro: a entrada dos times continua andando enquanto a partida
 * monta. Com a tela de carregamento parada na frente não há o que segurar, e as fatias vão uma atrás da outra.
 */
export function createPace(budget = 7): Pace {
  let since = performance.now();
  const pace = async (force = false) => {
    if (!force && performance.now() - since < budget) return;
    await (isWaiting() ? nextTurn() : nextFrame());
    since = performance.now();
  };
  return Object.assign(pace, {
    async run<T>(steps: Generator<void, T>): Promise<T> {
      for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
        await pace();
      }
    },
  });
}
