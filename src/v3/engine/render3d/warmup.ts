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
