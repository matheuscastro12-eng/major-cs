// O relógio dos jogos: parado na pergunta de sair, nada vence e nada se ganha.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock, hold, isHeld, later } from "./kitText";

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); });
afterEach(() => { hold(false); vi.useRealTimers(); });

describe("relógio dos jogos", () => {
  it("não anda durante a pausa e segue de onde parou", () => {
    const t0 = clock();
    vi.advanceTimersByTime(1000);
    hold(true);
    vi.advanceTimersByTime(60_000);
    expect([isHeld(), clock() - t0]).toEqual([true, 1000]);
    hold(true);
    hold(false);
    vi.advanceTimersByTime(500);
    expect([isHeld(), clock() - t0]).toEqual([false, 1500]);
  });
  it("o que espera por ele vence só pelo tempo jogado, uma vez", () => {
    const run = vi.fn();
    later(run, 1000);
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(300);
      hold(true);
      vi.advanceTimersByTime(5000);
      hold(false);
    }
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(1);
    hold(true); hold(false);
    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("marcado durante a pausa espera ela acabar, e desistir vale nos dois lados", () => {
    const run = vi.fn(), never = vi.fn();
    hold(true);
    later(run, 200);
    const drop = later(never, 200);
    vi.advanceTimersByTime(1000);
    drop();
    hold(false);
    vi.advanceTimersByTime(199);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(never).not.toHaveBeenCalled();
  });
});
