import { describe, expect, it } from 'vitest';
import { warmInSlices, withCap } from './warmup.ts';
import type { WarmScheduler } from './warmup.ts';

/** Fatias na mão: `tick()` roda a próxima fatia agendada. */
function manual(): WarmScheduler & { tick(): boolean; pending(): number } {
  const queue: (() => void)[] = [];
  return {
    idle(run) {
      queue.push(run);
      return () => { const i = queue.indexOf(run); if (i >= 0) queue.splice(i, 1); };
    },
    tick() { const run = queue.shift(); run?.(); return !!run; },
    pending: () => queue.length,
  };
}

describe('aquecimento em fatias', () => {
  it('roda um item por fatia, na ordem', async () => {
    const s = manual();
    const ran: number[] = [];
    const warm = warmInSlices([0, 1, 2].map((i) => () => { ran.push(i); }), s);
    expect(ran).toEqual([]);
    s.tick();
    expect(ran).toEqual([0]);
    s.tick();
    s.tick();
    expect(ran).toEqual([0, 1, 2]);
    s.tick();
    await warm.done;
    expect(s.pending()).toBe(0);
  });

  it('item com promessa segura a fila até resolver', async () => {
    const s = manual();
    let release = () => {};
    const ran: string[] = [];
    warmInSlices([() => new Promise<void>((r) => { ran.push('a'); release = r; }), () => { ran.push('b'); }], s);
    s.tick();
    expect(s.pending()).toBe(0);
    release();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    s.tick();
    expect(ran).toEqual(['a', 'b']);
  });

  it('cancelar para a fila e um item que quebra não para', async () => {
    const s = manual();
    const ran: number[] = [];
    const warm = warmInSlices([() => { throw new Error('x'); }, () => { ran.push(1); }, () => { ran.push(2); }], s);
    s.tick();
    s.tick();
    warm.cancel();
    expect(s.pending()).toBe(0);
    await warm.done;
    expect(ran).toEqual([1]);
    expect(warm.cancelled).toBe(true);
  });

  it('withCap não espera além do teto', async () => {
    expect(await withCap(new Promise(() => {}), 5)).toBe(false);
    expect(await withCap(Promise.resolve(), 50)).toBe(true);
  });
});
