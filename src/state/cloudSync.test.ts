import { describe, expect, it } from "vitest";
import { encodeCloudPayload } from "./cloudCodec";
import { decide } from "./cloudRules";
import type { Base, Version } from "./cloudRules";
import { CloudSync, SAVE_NEAR, SLOTS } from "./cloudSync";
import type { CloudIo, SlotId, Views } from "./cloudSync";
import { CloudError, print, SAVE_LIMIT, unwrap, wrap } from "./cloudWire";

// ─── Sorteio com semente: a falha volta igual com o número que o teste imprime ──
type Rng = () => number;
const rngOf = (seed: number): Rng => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const chance = (r: Rng, p: number) => r() < p;
const pick = <T>(r: Rng, list: readonly T[]) => list[Math.floor(r() * list.length)];
const ticks = async (r: Rng) => {
  for (let n = Math.floor(r() * 6); n > 0; n--) await null;
};

// ─── Um jogo de mentira: a carreira é a lista do que aconteceu nela ──────────
interface Life {
  story: string;
  log: string[];
}
const life = (text: string): Life => JSON.parse(text) as Life;
/** b tem tudo o que a tem, na mesma história. */
const covers = (a: string, b: string) => {
  const x = life(a),
    y = life(b);
  return x.story === y.story && x.log.every((e, i) => y.log[i] === e);
};

class Server {
  rows = new Map<string, { data: string; at: number }>();
  pushes = 0;
  /** Pedidos que o navegador já deu por perdidos e ainda vão chegar. */
  late: (() => void)[] = [];
  pull(owner: string, slot: string, since: number) {
    const row = this.rows.get(`${owner}/${slot}`);
    if (!row) return { at: 0, data: null };
    // Texto vazio é o save apagado: a versão fica, e o cloudWire o lê como nenhum.
    if (!row.data) return { at: row.at, data: null };
    return since > 0 && row.at <= since ? { at: row.at, data: "same" as const } : { at: row.at, data: row.data };
  }
  push(owner: string, slot: string, data: string, base: number, now: number) {
    const key = `${owner}/${slot}`,
      row = this.rows.get(key);
    // Nem toda recusa traz o save: a resposta pode chegar cortada.
    if ((row?.at ?? 0) !== base) throw new CloudError(409, 0, this.pushes % 4 ? (row ?? { at: 0, data: null }) : undefined);
    const at = Math.max(now, (row?.at ?? 0) + 1);
    this.rows.set(key, { data, at });
    this.pushes++;
    return at;
  }
}

class Crash extends Error {}

class Device {
  disk = new Map<string, string>();
  kept: string[] = [];
  online = true;
  owner: string | null = null;
  sync!: CloudSync;
  views!: Views;
  /** Chance de a aba morrer em cada passo que grava alguma coisa. */
  fragile = 0;
  alive = 0;
  /** O navegador recusa cópia: janela anônima. */
  noKeep = false;
  /** O próximo envio vale na conta, e a resposta não volta. */
  mute = false;
  refused: number[] = [];
  readonly name: string;
  private readonly server: Server;
  private readonly r: Rng;
  private readonly clock: () => number;
  constructor(name: string, server: Server, r: Rng, clock: () => number) {
    this.name = name;
    this.server = server;
    this.r = r;
    this.clock = clock;
    this.boot();
  }
  private maybeDie() {
    if (this.fragile && chance(this.r, this.fragile)) {
      this.boot();
      throw new Crash();
    }
  }
  /** Abre o jogo de novo sobre o mesmo disco. O que a aba antiga ainda tentar fazer não vale mais. */
  boot() {
    const me = ++this.alive,
      mine = <T>(run: () => T): T => {
        if (this.alive !== me) throw new Crash();
        return run();
      },
      net = async <T>(run: () => T, write = false): Promise<T> => {
        await ticks(this.r);
        if (!this.online) throw new CloudError(0);
        if (chance(this.r, 0.08)) throw new CloudError(0);
        // O tempo acabou aqui e o pedido ainda chega lá.
        if (write && chance(this.r, 0.06)) {
          this.server.late.push(() => void run());
          throw new CloudError(0);
        }
        const out = run();
        if (write && this.mute) {
          this.mute = false;
          throw new CloudError(0);
        }
        await ticks(this.r);
        // Chegou, valeu, e a resposta se perdeu.
        if (chance(this.r, 0.08)) throw new CloudError(0);
        return mine(() => out);
      };
    const io: CloudIo = {
      slots: Object.fromEntries(
        SLOTS.map((slot) => [
          slot,
          {
            read: () => mine(() => this.disk.get(slot) ?? null),
            adopt: (text: string) => {
              mine(() => this.maybeDie());
              this.disk.set(slot, text);
              this.maybeDie();
              return true;
            },
            mark: (text: string) => {
              const { story, log } = life(text);
              return { story, reach: [log.length] };
            },
            clear: slot.startsWith("manager") ? () => void mine(() => this.disk.delete(slot)) : undefined,
            // O perfil é uma coleção: os dois lados somam.
            join:
              slot === "profile"
                ? {
                    blank: (text: string) => !life(text).log.length,
                    note: (text: string) => life(text).log,
                    merge: (here: string, there: string) => JSON.stringify({ story: "perfil", log: [...new Set([...life(there).log, ...life(here).log])] }),
                  }
                : undefined,
          },
        ]),
      ) as unknown as CloudIo["slots"],
      ledger: {
        read: (slot) => this.disk.get(`ledger/${slot}`) ?? null,
        write: (slot, text) => {
          mine(() => this.maybeDie());
          this.disk.set(`ledger/${slot}`, text);
          this.maybeDie();
        },
      },
      pull: (slot, since) => {
        const owner = this.owner!;
        return net(() => this.server.pull(owner, slot, since));
      },
      push: (slot, data, base, _leaving, from) => {
        const owner = this.owner!,
          row = this.server.rows.get(`${owner}/${slot}`);
        // O texto que serve de base para mandar só o que mudou tem de ser, letra por letra, o que a conta tem nessa versão.
        if (from !== undefined && row?.at === base) expect(from).toBe((unwrap(row.data) as { save: string }).save);
        return net(() => this.server.push(owner, slot, data, base, this.clock()), true);
      },
      keep: async (_slot, text) => {
        await ticks(this.r);
        if (this.noKeep) return false;
        this.kept.push(text);
        return true;
      },
      lock: (_slot, run) => run(),
      device: () => this.name,
      now: this.clock,
      later: () => () => {},
      refused: (status) => void this.refused.push(status),
    };
    this.sync = new CloudSync(io, (views) => void (this.alive === me && (this.views = views)));
    this.views = this.sync.read();
    this.sync.woke();
    if (this.owner) void this.sync.start(this.owner).catch(() => {});
  }
  enter(owner: string | null) {
    this.owner = owner;
    if (owner) return this.sync.start(owner).catch(() => {});
    this.sync.stop();
  }
  save(slot: SlotId, next: Life) {
    this.disk.set(slot, JSON.stringify(next));
    this.sync.touch(slot);
  }
  get(slot: SlotId) {
    return this.disk.get(slot) ?? null;
  }
}

/** Deixa todas as promessas soltas terminarem. */
const calm = async () => {
  for (let i = 0; i < 400; i++) await null;
};

// ─── A prova: joga, cai, troca de aparelho, troca de conta, e nada some ──────
async function tale(seed: number) {
  const r = rngOf(seed),
    server = new Server();
  let time = 1_000_000,
    serial = 0;
  const devices = ["A", "B", "C"].map((name) => {
      // Relógio de aparelho erra por horas.
      const skew = Math.floor((r() - 0.5) * 20_000_000);
      return new Device(name, server, r, () => time + skew);
    }),
    /** Tudo o que alguém jogou e não jogou fora de propósito, por aparelho em que nasceu. */
    played = new Map<string, string>(),
    slot: SlotId = "manager";
  /** except: o disco que a pessoa está trocando de propósito. A mesma cópia em outro lugar continua valendo. */
  const everywhere = (except?: Device) => [
      ...devices.flatMap((d) => [d === except ? null : d.get(slot), ...d.kept]),
      ...[...server.rows].filter(([key]) => key.endsWith(slot)).map(([, row]) => (unwrap(row.data) as { save: string }).save),
    ].filter((x): x is string => !!x),
    check = (when: string) => {
      const now = everywhere();
      for (const [, text] of played) if (!now.some((other) => covers(text, other))) throw new Error(`semente ${seed}, ${when}: sumiu ${text}`);
    },
    /** Só a ponta de cada história precisa continuar existindo. */
    lived = (text: string) => {
      for (const [key, old] of played) if (covers(old, text)) played.delete(key);
      played.set(text, text);
    };

  for (let i = 0; i < 70; i++) {
    time += Math.floor(r() * 60_000);
    const d = pick(r, devices),
      what = r();
    let name: string;
    if (what < 0.34) {
      name = "joga";
      const text = d.get(slot);
      if (text) {
        const now = life(text),
          next = { ...now, log: [...now.log, `${d.name}${++serial}`] };
        d.save(slot, next);
        lived(JSON.stringify(next));
      }
    } else if (what < 0.42) {
      name = "carreira nova";
      const old = d.get(slot);
      // O jogo já perguntou se podia trocar: o que só existia aqui foi jogado fora por quem jogava.
      if (old) for (const [key, text] of played) if (covers(text, old) && !everywhere(d).some((x) => covers(text, x))) played.delete(key);
      const next = { story: `h${++serial}`, log: [`${d.name}${++serial}`] };
      d.save(slot, next);
      lived(JSON.stringify(next));
    } else if (what < 0.6) {
      name = "confere";
      void d.sync.check().catch(() => {});
    } else if (what < 0.7) {
      name = "manda";
      void d.sync.flush(chance(r, 0.5)).catch(() => {});
    } else if (what < 0.78) {
      name = "rede";
      d.online = !d.online;
    } else if (what < 0.86) {
      name = "responde";
      if (d.views[slot].there) void d.sync.answer(slot, chance(r, 0.5) ? "here" : "there").catch(() => {});
    } else if (what < 0.92) {
      name = "conta";
      void d.enter(pick(r, ["x@", "x@", "y@", null]));
    } else if (what < 0.96) {
      name = "partida";
      d.sync.hold(chance(r, 0.5));
    } else {
      name = "fecha e abre";
      d.fragile = chance(r, 0.5) ? 0.15 : 0;
      d.boot();
    }
    if (chance(r, 0.25)) server.late.splice(0, 1).forEach((run) => {
      try { run(); } catch { /* recusado: a conta já andou */ }
    });
    // Às vezes a próxima coisa acontece no meio desta.
    if (chance(r, 0.6)) await calm();
    else await ticks(r);
    check(`passo ${i} (${name} em ${d.name})`);
  }

  // Todo mundo na mesma conta, com rede: depois de responder o que falta, os três ficam iguais à conta.
  for (const run of server.late.splice(0)) try { run(); } catch { /* recusado */ }
  for (const d of devices) {
    d.fragile = 0;
    d.online = true;
    d.sync.hold(false);
    await d.enter("x@");
  }
  await calm();
  const quiet = () => devices.every((d) => d.views[slot].phase === "saved" || d.views[slot].phase === "none");
  for (let round = 0; round < 60 && !(quiet() && new Set(devices.map((d) => d.get(slot))).size === 1); round++)
    for (const d of devices) {
      await d.sync.check().catch(() => {});
      await calm();
      if (d.views[slot].phase === "ask" || d.views[slot].phase === "rest") await d.sync.answer(slot, chance(r, 0.5) ? "here" : "there").catch(() => {});
      await calm();
      for (const run of server.late.splice(0)) try { run(); } catch { /* recusado */ }
      check("no fim");
    }
  const cloud = server.rows.get(`x@/${slot}`),
    texts = new Set(devices.map((d) => d.get(slot)));
  if (texts.size !== 1 || !quiet()) throw new Error(`semente ${seed}: não assentou, ${JSON.stringify(devices.map((d) => [d.views[slot].phase, d.get(slot)]))}`);
  if (cloud) expect((unwrap(cloud.data) as { save: string }).save, `semente ${seed}`).toBe([...texts][0]);
  // Conferir de novo não manda nada.
  const before = server.pushes;
  for (const d of devices) for (let i = 0; i < 3; i++) await d.sync.check().catch(() => {});
  await calm();
  expect(server.pushes, `semente ${seed}: mandou de novo sem motivo`).toBe(before);
  return { kept: devices.reduce((n, d) => n + d.kept.length, 0), pushes: server.pushes };
}

describe("o save na conta nunca perde progresso", () => {
  it("em 600 histórias com três aparelhos, duas contas, quedas de rede, abas que morrem e envios atrasados", async () => {
    let kept = 0,
      pushes = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const out = await tale(seed);
      kept += out.kept;
      pushes += out.pushes;
    }
    // O sorteio chegou mesmo aos casos difíceis.
    expect(kept).toBeGreaterThan(600);
    expect(pushes).toBeGreaterThan(2_000);
  }, 60_000);
});

describe("o perfil junta em vez de perguntar", () => {
  it("em 200 histórias com três aparelhos, o que foi ganho em um aparece em todos", async () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rngOf(seed),
        server = new Server();
      let time = 1_000_000;
      const devices = ["A", "B", "C"].map((name) => new Device(name, server, r, () => time)),
        won: string[] = [],
        calmDown = async () => {
          for (const run of server.late.splice(0)) try { run(); } catch { /* recusado */ }
          await calm();
        };
      for (const d of devices) d.disk.set("profile", JSON.stringify({ story: "perfil", log: [] }));
      for (let i = 0; i < 40; i++) {
        time += Math.floor(r() * 60_000);
        const d = pick(r, devices),
          what = r();
        if (what < 0.5) {
          const now = life(d.get("profile")!);
          won.push(`${d.name}${i}`);
          d.save("profile", { ...now, log: [...now.log, `${d.name}${i}`] });
        } else if (what < 0.7) void d.sync.check().catch(() => {});
        else if (what < 0.8) d.online = !d.online;
        else if (what < 0.95) void d.enter("x@");
        else d.boot();
        if (chance(r, 0.5)) await calm();
        for (const { views } of devices) expect(views.profile.phase, `semente ${seed}`).not.toBe("ask");
      }
      for (const d of devices) {
        d.online = true;
        await d.enter("x@");
      }
      for (let round = 0; round < 12; round++)
        for (const d of devices) {
          await d.sync.check().catch(() => {});
          await calmDown();
        }
      for (const d of devices) expect(life(d.get("profile")!).log.toSorted(), `semente ${seed}, ${d.name}`).toEqual(won.toSorted());
    }
  }, 60_000);

  it("o perfil que voltou ao começo neste aparelho recebe o da conta, sem ninguém pedir", async () => {
    const { a } = pair();
    a.save("profile", start("perfil", 6));
    await a.enter("x@");
    a.disk.set("profile", JSON.stringify(start("perfil", 0)));
    a.boot();
    await calm();
    expect(a.views.profile.phase).toBe("saved");
    expect(life(a.get("profile")!).log).toHaveLength(6);
  });
});

// ─── Casos com nome ──────────────────────────────────────────────────────────
const calmly: Rng = () => 0.5;
function pair() {
  const server = new Server();
  let time = 5_000_000;
  const make = (name: string) => new Device(name, server, calmly, () => (time += 1000));
  return { server, a: make("A"), b: make("B") };
}
const start = (story: string, n: number): Life => ({ story, log: Array.from({ length: n }, (_, i) => `${story}-${i}`) });
const grow = (d: Device, slot: SlotId, by = 1) => {
  const now = life(d.get(slot)!);
  d.save(slot, { ...now, log: [...now.log, ...Array.from({ length: by }, (_, i) => `${d.name}-${now.log.length + i}`)] });
};

describe("um aparelho e outro", () => {
  it("quem entra em outro navegador encontra o save; o que era só do aparelho sobe", async () => {
    const { a, b } = pair();
    a.save("manager", start("furia", 4));
    b.save("solo", start("faisca", 2));
    await a.enter("x@");
    await b.enter("x@");
    expect(b.get("manager")).toBe(a.get("manager"));
    expect(b.views.manager.brought?.device).toBe("A");
    await a.sync.check();
    expect(a.get("solo")).toBe(b.get("solo"));
  });

  it("jogar num e depois no outro anda sozinho, sem pergunta", async () => {
    const { a, b } = pair();
    a.save("manager", start("furia", 4));
    await a.enter("x@");
    await b.enter("x@");
    for (const [here, other] of [[b, a], [a, b], [b, a]] as const) {
      grow(here, "manager", 3);
      await here.sync.flush();
      await other.sync.check();
      expect(other.get("manager")).toBe(here.get("manager"));
      expect(other.views.manager.phase).toBe("saved");
    }
    expect([...a.kept, ...b.kept]).toEqual([]);
  });

  it("os dois jogaram sem rede: pergunta, e o que perde fica guardado", async () => {
    const { server, a, b } = pair();
    a.save("manager", start("furia", 4));
    await a.enter("x@");
    await b.enter("x@");
    b.online = false;
    grow(a, "manager", 5);
    await a.sync.flush();
    grow(b, "manager", 1);
    const lost = b.get("manager")!;
    b.online = true;
    await b.sync.flush();
    expect(b.views.manager.phase).toBe("ask");
    expect(b.get("manager")).toBe(lost);
    expect(await b.sync.answer("manager", "there")).toBe(true);
    expect(b.get("manager")).toBe(a.get("manager"));
    expect(b.kept).toEqual([lost]);
    expect(server.pushes).toBe(2);
  });

  it("carreira nova não apaga a antiga da conta sem pergunta, e ficar com a nova guarda a antiga", async () => {
    const { a, b } = pair();
    a.save("manager", start("furia", 40));
    await a.enter("x@");
    const old = a.get("manager")!;
    a.save("manager", start("mibr", 1));
    await a.sync.flush();
    expect(a.views.manager.phase).toBe("ask");
    expect(a.views.manager.there?.text).toBe(old);
    await a.sync.answer("manager", "here");
    expect(a.views.manager.phase).toBe("saved");
    expect(a.kept).toEqual([old]);
    await b.enter("x@");
    expect(b.get("manager")).toBe(a.get("manager"));
    // Voltar atrás também não pergunta de novo.
    expect(await a.sync.restore("manager", old)).toBe(true);
    expect(a.views.manager.phase).toBe("saved");
    // O outro aparelho não troca de história calado.
    await b.sync.check();
    expect(b.views.manager.phase).toBe("ask");
  });

  it("sem lugar para a cópia, a troca não acontece até a pessoa ter o arquivo", async () => {
    const { a, b } = pair();
    a.save("manager", start("furia", 9));
    await a.enter("x@");
    b.save("manager", start("mibr", 3));
    const mine = b.get("manager");
    b.noKeep = true;
    await b.enter("x@");
    expect(b.views.manager.phase).toBe("ask");
    expect(await b.sync.answer("manager", "there")).toBe(false);
    expect(b.get("manager")).toBe(mine);
    expect(await b.sync.answer("manager", "there", true)).toBe(true);
    expect(b.get("manager")).toBe(a.get("manager"));
  });

  it("o save apagado neste aparelho não volta sozinho, nem apaga o da conta", async () => {
    const { server, a } = pair();
    a.save("manager", start("furia", 9));
    await a.enter("x@");
    a.disk.delete("manager");
    a.boot();
    await calm();
    expect(a.views.manager.phase).toBe("rest");
    expect(a.get("manager")).toBeNull();
    expect(server.rows.size).toBe(1);
    await a.sync.answer("manager", "there");
    expect(life(a.get("manager")!).log).toHaveLength(9);
  });

  it("sessão encerrada: joga, entra de novo e sobe o que jogou; se a conta mudou, pergunta", async () => {
    const { a, b } = pair();
    a.save("manager", start("furia", 4));
    await a.enter("x@");
    a.enter(null);
    grow(a, "manager", 2);
    expect(a.views.manager.phase).toBe("off");
    await a.enter("x@");
    expect(a.views.manager.phase).toBe("saved");
    await b.enter("x@");
    expect(b.get("manager")).toBe(a.get("manager"));
    a.enter(null);
    grow(a, "manager", 1);
    grow(b, "manager", 1);
    await b.sync.flush();
    await a.enter("x@");
    expect(a.views.manager.phase).toBe("ask");
  });

  it("a resposta do envio se perdeu: continua jogando e não pergunta nada", async () => {
    const { server, a, b } = pair();
    a.save("manager", start("furia", 4));
    await a.enter("x@");
    a.mute = true;
    grow(a, "manager", 1);
    await a.sync.flush();
    expect(a.views.manager.phase).toBe("offline");
    grow(a, "manager", 1);
    await a.sync.flush();
    expect(a.views.manager.phase).toBe("saved");
    // E a aba que morreu esperando a resposta também não.
    a.mute = true;
    grow(a, "manager", 1);
    await a.sync.flush();
    a.boot();
    await calm();
    expect(a.views.manager.phase).toBe("saved");
    expect(server.pushes).toBe(4);
    await b.enter("x@");
    expect(b.get("manager")).toBe(a.get("manager"));
  });

  it("jogou enquanto a escolha era guardada: a cópia tem o que acabou de acontecer", async () => {
    const { a, b } = pair();
    a.save("manager", start("furia", 4));
    b.save("manager", start("mibr", 1));
    await a.enter("x@");
    await b.enter("x@");
    const answer = b.sync.answer("manager", "there");
    await null;
    grow(b, "manager", 1);
    const last = b.get("manager")!;
    expect(await answer).toBe(true);
    expect(b.kept).toContain(last);
    expect(b.get("manager")).toBe(a.get("manager"));
  });

  it("no meio da partida nada é trocado; depois dela, sim", async () => {
    const { a, b } = pair();
    a.save("manager", start("furia", 4));
    await a.enter("x@");
    await b.enter("x@");
    grow(a, "manager", 2);
    await a.sync.flush();
    const before = b.get("manager");
    b.sync.hold(true);
    await b.sync.check();
    expect(b.get("manager")).toBe(before);
    b.sync.hold(false);
    await b.sync.flush();
    expect(b.get("manager")).toBe(a.get("manager"));
  });

  it("save grande demais avisa e fica no aparelho", async () => {
    const { server, a } = pair();
    a.save("manager", { story: "furia", log: ["x".repeat(SAVE_LIMIT)] });
    await a.enter("x@");
    expect(a.views.manager.phase).toBe("big");
    expect(server.pushes).toBe(0);
    expect(a.get("manager")).not.toBeNull();
    expect(SAVE_NEAR).toBeLessThan(SAVE_LIMIT);
  });

  it("save de um jogo mais novo não é trocado pelo daqui", async () => {
    const { server, a } = pair();
    server.rows.set("x@/manager", { at: 7, data: '{"rtm":2,"head":{},"save":{}}' });
    a.save("manager", start("furia", 4));
    await a.enter("x@");
    grow(a, "manager");
    await a.sync.flush();
    expect(a.views.manager.phase).toBe("newer");
    expect(server.pushes).toBe(0);
  });
});

describe("a escolha", () => {
  const v = (print: string, story: string, ...reach: number[]): Version => ({ print, story, reach }),
    base = (at: number, of: Version, opened?: string): Base => ({ ...of, at, opened }),
    old = v("a", "h", 2, 5),
    next = v("b", "h", 2, 6);
  it.each([
    ["nada em lugar nenhum", null, null, null, "none"],
    ["só no aparelho", next, null, null, "up"],
    ["só na conta", null, null, { ...next, at: 3 }, "down"],
    ["apagado aqui", null, base(3, next), { ...next, at: 3 }, "rest"],
    ["apagado aqui, e a conta andou", null, base(3, old), { ...next, at: 4 }, "down"],
    ["iguais", next, null, { ...next, at: 3 }, "same"],
    ["primeira vez, diferentes", next, null, { ...old, at: 3 }, "ask"],
    ["jogou aqui", next, base(3, old), { ...old, at: 3 }, "up"],
    ["voltou para trás aqui", old, base(3, next), { ...next, at: 3 }, "ask"],
    ["outra carreira aqui", v("c", "z", 9, 9), base(3, old), { ...old, at: 3 }, "ask"],
    ["jogou lá", old, base(3, old), { ...next, at: 4 }, "down"],
    ["jogou lá, e aqui só abriu o jogo", v("a2", "h", 2, 5), base(3, old, "a2"), { ...next, at: 4 }, "down"],
    ["outra carreira lá", old, base(3, old), { ...v("c", "z", 9, 9), at: 4 }, "ask"],
    ["jogou nos dois", v("c", "h", 2, 7), base(3, old), { ...next, at: 4 }, "ask"],
  ] as const)("%s", (_name, here, from, there, move) => {
    expect(decide(here, from, there)).toBe(move);
  });
});

describe("o envelope", () => {
  const odd = ['{"a":"\\u2028 \\ud83d\\ude00 \\ud800","b":[1.5e-7,-0]}', '{"x":",\\"save\\":{}}"}', "{}", '{"n":"ção Müller 日本 Қазақ"}'];
  it("devolve o save letra por letra, com qualquer nome de aparelho", () => {
    for (const save of odd)
      for (const device of ['Chrome 143, Windows', 'a","save":{"b":1}', "日本 \\ \" }"]) expect(unwrap(wrap({ device, when: 12 }, save))).toEqual({ head: { device, when: 12 }, save });
  });
  it("lê o conteúdo mesmo se alguém rearrumar o JSON", () => {
    const box = JSON.stringify(JSON.parse(wrap({ device: "A", when: 1 }, '{"b":1,"a":[2]}')), null, 1);
    expect(unwrap(box)).toEqual({ head: { device: "A", when: 1 }, save: '{"b":1,"a":[2]}' });
  });
  it("não confunde lixo nem jogo novo com save", () => {
    expect(unwrap("")).toBeNull();
    expect(unwrap("[]")).toBeNull();
    expect(unwrap('{"clubs":[]}')).toBeNull();
    expect(unwrap('{"rtm":1,"head":{"device"')).toBeNull();
    expect(unwrap('{"rtm":3}')).toBe("newer");
  });
  it("a compressão volta igual, e o mesmo texto tem sempre a mesma marca", async () => {
    const r = rngOf(9);
    for (let i = 0; i < 60; i++) {
      const save = JSON.stringify({ t: Array.from({ length: Math.floor(r() * 900) }, () => pick(r, ["ação", "日", "😀", "x", '"', "\\", "\u0000", "\ud800"])).join("") }),
        { data, encoding } = await encodeCloudPayload(save);
      const back = encoding
        ? await new Response(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
        : data;
      expect(back).toBe(save);
      expect(print(back)).toBe(print(save));
      expect(print(`${save} `)).not.toBe(print(save));
    }
  });
});

describe("apagar uma carreira", () => {
  const slot: SlotId = "manager-2";
  /** Rede sem tropeço: aqui o que se prova é a regra, e o acaso já tem a prova dele. */
  const steady = (() => 0.999) as Rng;
  const life2 = (...log: string[]): Life => ({ story: "h1", log });
  async function pair() {
    const server = new Server();
    let time = 1_000_000;
    const [a, b] = ["A", "B"].map((name) => new Device(name, server, steady, () => (time += 1_000)));
    await a.enter("x@");
    a.save(slot, life2("a1"));
    await a.sync.flush();
    await b.enter("x@");
    await calm();
    if (b.views[slot].phase === "rest") await b.sync.answer(slot, "there");
    await calm();
    expect(b.get(slot)).toBe(a.get(slot));
    const erase = async (d: Device) => {
      d.disk.delete(slot);
      await d.sync.forget(slot).catch(() => {});
      await calm();
    };
    const look = async (d: Device) => {
      await d.sync.check().catch(() => {});
      await calm();
    };
    return { server, a, b, erase, look, row: () => server.rows.get(`x@/${slot}`)!.data };
  }

  it("sai da conta e do outro aparelho, que guarda uma cópia, e não volta", async () => {
    const { a, b, erase, look, row } = await pair(), text = a.get(slot)!;
    await erase(a);
    expect(row()).toBe("");
    await look(b);
    expect([b.get(slot), b.views[slot].phase, b.kept]).toEqual([null, "none", [text]]);
    await look(a);
    expect([a.get(slot), a.views[slot].phase]).toEqual([null, "none"]);
  });

  it("sem rede, espera ela voltar", async () => {
    const { a, erase, look, row } = await pair();
    a.online = false;
    await erase(a);
    expect(row()).not.toBe("");
    a.online = true;
    await look(a);
    expect([row(), a.get(slot)]).toEqual(["", null]);
  });

  it("quem jogou no outro aparelho depois não perde nada: a carreira continua na conta e volta", async () => {
    const { a, b, erase, look, row } = await pair();
    b.save(slot, life2("a1", "b1"));
    await b.sync.flush();
    await calm();
    await erase(a);
    await look(a);
    expect([a.views[slot].phase, a.get(slot), (unwrap(row()) as { save: string }).save]).toEqual(["saved", b.get(slot), b.get(slot)]);
  });

  it("carreira nova na mesma vaga sobe no lugar da apagada, sem pergunta", async () => {
    const { a, erase, look, row } = await pair();
    a.online = false;
    await erase(a);
    a.save(slot, { story: "h2", log: ["n1"] });
    a.online = true;
    await look(a);
    expect([a.views[slot].phase, (unwrap(row()) as { save: string }).save]).toEqual(["saved", a.get(slot)]);
  });

  it("apagar numa vaga não encosta nas outras", async () => {
    const { a, server, erase } = await pair();
    a.save("manager", { story: "outra", log: ["m1"] });
    a.save("manager-3", { story: "terceira", log: ["t1"] });
    await a.sync.flush();
    await calm();
    await erase(a);
    for (const other of ["manager", "manager-3"] as const) expect((unwrap(server.rows.get(`x@/${other}`)!.data) as { save: string }).save).toBe(a.get(other));
  });
});
