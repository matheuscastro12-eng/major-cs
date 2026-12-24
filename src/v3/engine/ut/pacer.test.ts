// O compasso da tela contra gente: a rede balança, a tela não.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { JUMP_MS, Pacer, ROOM_MS } from './pacer.ts';

const SPAN = 0.4;
const SPEED = 2;
const EVERY = (SPAN / SPEED) * 1000;

/** Toca `count` pedaços que saem do servidor a cada 200 ms e demoram `lag(n)` ms. Devolve a folga de cada um e a hora de mostrar. */
function play(count: number, lag: (n: number) => number) {
  const pacer = new Pacer();
  let arrived = 0;
  return Array.from({ length: count }, (_, n) => {
    // TCP: um pedaço nunca passa o da frente.
    arrived = Math.max(arrived, n * EVERY + lag(n));
    const before = pacer.at(arrived);
    const due = pacer.due(arrived, n * SPAN, (n + 1) * SPAN, SPEED);
    return { arrived, due, stalled: n > 0 && before > n * SPAN, delay: due - (n + 1) * EVERY };
  });
}
const gaps = (list: { due: number }[]) => list.slice(1).map((p, i) => p.due - list[i].due);

describe('o compasso da tela contra gente', () => {
  it('rede que balança menos que a folga não mexe na tela', () => {
    const rng = makeRng(7);
    const played = play(200, () => 40 + rng() * (ROOM_MS - 20));
    expect(played.some((p) => p.stalled)).toBe(false);
    // Cinco pedaços por segundo, a menos do que se percebe.
    for (const gap of gaps(played).slice(1)) expect(Math.abs(gap - EVERY)).toBeLessThanOrEqual(12);
    // Do servidor à tela: a rede, a folga e um pedaço.
    expect(Math.max(...played.map((p) => p.delay))).toBeLessThan(40 + ROOM_MS * 2);
  });

  it('um atraso grande custa uma parada só, e a tela volta aos poucos para perto do agora', () => {
    const played = play(400, (n) => (n === 50 ? 500 : 40));
    expect(played.filter((p) => p.stalled)).toHaveLength(1);
    const [before, after, end] = [played[49], played[55], played.at(-1)!].map((p) => p.delay);
    expect(after - before).toBeGreaterThan(300);
    expect(end - before).toBeLessThan(20);
    // Sem trancos: nenhum passo da volta foge mais de um décimo do normal.
    for (const gap of gaps(played.slice(53))) expect(gap).toBeGreaterThan(EVERY * 0.9);
  });

  it('rede que travou por segundos não deixa a tela vivendo no passado', () => {
    const played = play(80, (n) => (n >= 30 && n < 45 ? (45 - n) * EVERY + 40 : 40));
    // Chegou tudo junto no pedaço 45: a hora do último está perto da de agora, e as dos antigos já passaram ou passam junto.
    expect(played[45].due - played[45].arrived).toBeLessThanOrEqual(JUMP_MS + EVERY);
    expect(played[45].delay).toBeLessThan(JUMP_MS + EVERY);
  });

  it('round novo e volta de pausa começam com a folga cheia, e o round velho segue no relógio dele', () => {
    const old = new Pacer();
    for (let n = 0; n < 50; n++) old.due(n * EVERY, n * SPAN, (n + 1) * SPAN, SPEED);
    const now = 49 * EVERY + 9000;
    const at = old.at(now);
    const next = old.fork();
    expect(next.due(now, 0, SPAN, SPEED)).toBeCloseTo(now + ROOM_MS + EVERY, 6);
    expect(next.at(now + ROOM_MS)).toBeCloseTo(0, 6);
    expect(old.at(now)).toBe(at);
    // Registro que recomeça no meio do round não muda a hora de nada.
    const same = next.fork();
    expect(same.due(now + EVERY, SPAN, SPAN * 2, SPEED)).toBeCloseTo(next.due(now + EVERY, SPAN, SPAN * 2, SPEED), 6);
  });
});
