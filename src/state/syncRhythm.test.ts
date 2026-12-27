// De quanto em quanto tempo o jogo fala com o servidor. Cada volta a mais aqui é função rodando e banco acordado.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CloudSync, SLOTS } from "./cloudSync";
import type { CloudIo } from "./cloudSync";
import { PIX_ASK_EVERY, pixAsks } from "./pixView";

let disk: Map<string, string>, sent: { at: number; leaving: boolean }[], pulls: number, sync: CloudSync, at: number;
beforeEach(async () => {
  vi.useFakeTimers();
  disk = new Map();
  sent = [];
  pulls = 0;
  at = 0;
  sync = new CloudSync({
    slots: Object.fromEntries(SLOTS.map((slot) => [slot, { read: () => disk.get(slot) ?? null, adopt: () => true, mark: (text: string) => ({ story: "s", reach: [Number(text)] }) }])) as unknown as CloudIo["slots"],
    ledger: { read: (slot) => disk.get(`l/${slot}`) ?? null, write: (slot, text) => void disk.set(`l/${slot}`, text) },
    pull: async () => (pulls++, { at: 0, data: null }),
    push: async (_slot, _data, _base, leaving) => (sent.push({ at: Date.now(), leaving }), ++at),
    keep: async () => true,
    lock: (_slot, run) => run(),
    device: () => "A",
    now: () => Date.now(),
    later: (run, ms) => {
      const id = setTimeout(run, ms);
      return () => clearTimeout(id);
    },
    refused: () => {},
  });
  await sync.start("eu");
});
afterEach(() => vi.useRealTimers());
const play = (n: number) => {
  disk.set("solo", String(n));
  sync.touch("solo");
};

it("dez minutos mexendo a cada segundo viram no máximo um envio por minuto, e o último save chega", async () => {
  for (let n = 1; n <= 600; n++) {
    play(n);
    await vi.advanceTimersByTimeAsync(1_000);
  }
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent.length).toBeGreaterThanOrEqual(10);
  expect(sent.length).toBeLessThanOrEqual(12);
  expect(sync.read().solo.phase).toBe("saved");
});

it("nada mudou: nem o relógio, nem sair da aba, nem um aviso à toa mandam ou buscam de novo", async () => {
  play(1);
  await vi.advanceTimersByTimeAsync(5_000);
  const before = pulls;
  play(1);
  await vi.advanceTimersByTimeAsync(600_000);
  await sync.flush(true);
  expect([sent.length, pulls]).toEqual([1, before]);
});

it("sair da aba manda na hora o que faltava, sem esperar o intervalo", async () => {
  play(1);
  await vi.advanceTimersByTimeAsync(3_000);
  play(2);
  await sync.flush(true);
  expect(sent.map((x) => x.leaving)).toEqual([false, true]);
});

it("o fim da partida sobe logo, mesmo com um envio recente", async () => {
  play(1);
  await vi.advanceTimersByTimeAsync(3_000);
  sync.hold(true);
  play(2);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(sent).toHaveLength(1);
  sync.hold(false);
  await vi.advanceTimersByTimeAsync(2_600);
  expect(sent).toHaveLength(2);
});

it("Pix: de 6 em 6 segundos no começo, de 12 em 12 depois de 3 minutos, e para em 15", () => {
  const asks = (from: number, to: number) => Array.from({ length: (to - from) / PIX_ASK_EVERY }, (_, i) => from + i * PIX_ASK_EVERY + 40).filter(pixAsks).length;
  expect([asks(0, 180_000), asks(180_000, 900_000), asks(900_000, 1_800_000)]).toEqual([30, 60, 0]);
});
