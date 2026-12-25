import { describe, expect, it, vi } from 'vitest';
import { beginLoad, coverLoad, endLoad } from '../matchLoad.ts';
import { createPace, warmInSlices, withCap } from './warmup.ts';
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

describe('montagem da cena em fatias', () => {
  it('uma por quadro na frente da pessoa, e uma atrás da outra com a tela de carregamento parada', async () => {
    let frames = 0;
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => { frames++; setTimeout(run); });
    const pace = createPace(), frameAt = async () => { await pace(true); return frames; };
    expect(await frameAt()).toBe(1);
    beginLoad('m1');
    expect(await frameAt()).toBe(1);
    coverLoad(true);
    expect(await frameAt()).toBe(2);
    endLoad();
    vi.unstubAllGlobals();
  });
});
