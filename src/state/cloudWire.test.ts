import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudError, pullTogether, pushSave } from "./cloudWire";

const SAVE = JSON.stringify({ nome: "Faísca 🏆", x: "\ufeffa".repeat(900) });
const packed = (text: string) => ({ data: gzipSync(text).toString("base64"), encoding: "gzip-base64", originalBytes: Buffer.byteLength(text) });
type Body = { action: string; slot?: string; accept?: string; saves?: { slot: string; since: number }[] };

/** Uma conta de mentira: reply responde a cada pedido. */
function server(reply: (body: Body) => Response | object) {
  const seen: Body[] = [];
  vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as Body;
    seen.push(body);
    const answer = reply(body);
    return answer instanceof Response ? answer : Response.json(answer);
  });
  return seen;
}
afterEach(() => vi.unstubAllGlobals());

describe("conferir os saves da conta", () => {
  it("quem pergunta na mesma hora divide um pedido, e cada um recebe o seu", async () => {
    const seen = server(() => ({ saves: [{ slot: "b", unchanged: true, updatedAt: 7 }, { slot: "a", ...packed(SAVE), updatedAt: 5 }, { slot: "c", data: null, updatedAt: 0 }, { slot: "d", data: "", updatedAt: 3 }] }));
    expect(await Promise.all([pullTogether("t", "a", 0), pullTogether("t", "b", 7), pullTogether("t", "c", 0), pullTogether("t", "d", 1)])).toEqual([
      { at: 5, data: SAVE },
      { at: 7, data: "same" },
      { at: 0, data: null },
      { at: 3, data: null },
    ]);
    expect(seen).toEqual([{ action: "pull-many", accept: "gzip-base64", token: "t", saves: [{ slot: "a", since: 0 }, { slot: "b", since: 7 }, { slot: "c", since: 0 }, { slot: "d", since: 1 }] }]);
  });

  it("um só vai pelo caminho de sempre, e duas contas nunca se misturam", async () => {
    const seen = server(() => ({ data: SAVE, updatedAt: 4 }));
    expect(await Promise.all([pullTogether("t1", "a", 0), pullTogether("t2", "a", 0)])).toEqual([{ at: 4, data: SAVE }, { at: 4, data: SAVE }]);
    expect(seen.map((x) => x.action)).toEqual(["pull", "pull"]);
  });

  it("servidor de antes, ou save grande demais para vir junto: busca um por um", async () => {
    for (const many of [() => new Response("{}", { status: 400 }), () => ({ saves: [{ slot: "a", later: true }] })]) {
      const seen = server((b) => (b.action === "pull-many" ? many() : { data: `"${b.slot}"`, updatedAt: 1 }));
      expect(await Promise.all([pullTogether("t", "a", 0), pullTogether("t", "b", 0)])).toEqual([{ at: 1, data: '"a"' }, { at: 1, data: '"b"' }]);
      expect(seen).toHaveLength(3);
    }
  });

  it("a recusa vale para todos, com o tempo de espera que o servidor pediu, e ninguém insiste", async () => {
    const seen = server(() => new Response("{}", { status: 429, headers: { "retry-after": "60" } }));
    for (const r of await Promise.allSettled([pullTogether("t", "a", 0), pullTogether("t", "b", 0)])) expect(r).toMatchObject({ status: "rejected", reason: { status: 429, wait: 60_000 } });
    expect(seen).toHaveLength(1);
  });

  it("save que chega estragado conta como não ter chegado: nada é trocado, e só ele tenta de novo", async () => {
    const good = packed(SAVE);
    server(() => ({ saves: [{ slot: "a", ...good, data: good.data.slice(0, 40), updatedAt: 1 }, { slot: "b", ...good, originalBytes: 3, updatedAt: 1 }, { slot: "c", ...good, updatedAt: 1 }] }));
    const [a, b, c] = await Promise.allSettled(["a", "b", "c"].map((slot) => pullTogether("t", slot, 0)));
    for (const r of [a, b]) expect(r).toMatchObject({ status: "rejected", reason: { status: 0 } });
    expect(c).toEqual({ status: "fulfilled", value: { at: 1, data: SAVE } });
  });

  it("o save da conta que vem na recusa do envio também chega comprimido", async () => {
    server(() => Response.json({ conflict: true, updatedAt: 8, ...packed(SAVE) }, { status: 409 }));
    const e = await pushSave("t", "a", "{}", 1).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(CloudError);
    expect((e as CloudError).there).toEqual({ at: 8, data: SAVE });
  });
});
