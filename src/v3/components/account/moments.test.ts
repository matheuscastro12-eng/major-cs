import { describe, expect, it } from "vitest";
import { CALM, note, REST, speaks } from "./moments";
import type { Log, Moment } from "./moments";

/** Passa pelos momentos na ordem, um minuto entre cada, e diz quais mostraram o convite. */
function walk(moments: (Moment & { after?: number })[], from: Log = CALM) {
  let log = from, now = 1e12;
  const shown = moments.map(({ after = 1, ...m }) => {
    now += after * 60_000;
    const on = speaks(log, m, "s1", now);
    log = note(log, m, on, now);
    return on;
  });
  return { shown, log, now };
}

describe("quando o convite aparece", () => {
  it("nunca em dois momentos seguidos, nem com horas entre eles", () => {
    expect(walk([{ key: "a" }, { key: "b", after: 600 }, { key: "c", after: 600 }, { key: "d", big: true, after: 600 }]).shown).toEqual([true, false, true, false]);
  });
  it("pouco tempo depois do último, espera a vez", () => {
    expect(walk([{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d", after: REST / 60_000 }]).shown).toEqual([true, false, false, true]);
  });
  it("a vitória que marca não espera os minutos, e fala uma vez por sessão", () => {
    expect(walk([{ key: "a" }, { key: "b" }, { key: "v1", big: true }, { key: "c" }, { key: "v2", big: true }]).shown).toEqual([true, false, true, false, false]);
  });
  it("o fim do campeonato sempre fala, e cala o momento seguinte", () => {
    expect(walk([{ key: "a" }, { key: "fim", always: true }, { key: "b", after: 60 }]).shown).toEqual([true, true, false]);
  });
  it("o mesmo momento, visto de novo, não muda de resposta nem gasta outro", () => {
    const { log, now } = walk([{ key: "a" }, { key: "b" }]);
    expect([speaks(log, { key: "a" }, "s1", now), speaks(log, { key: "b" }, "s1", now + 1e9)]).toEqual([true, false]);
    expect(note(log, { key: "a" }, true, now)).toBe(log);
  });
  it("Depois cala a semana inteira, menos o fim do campeonato; na outra semana volta", () => {
    const { log, now } = walk([{ key: "a" }]), off = { ...log, off: "s1" }, later = now + 1e9;
    expect([speaks(off, { key: "a" }, "s1", later), speaks(off, { key: "z", big: true }, "s1", later), speaks(off, { key: "fim", always: true }, "s1", later)]).toEqual([false, false, true]);
    expect(speaks(note(off, { key: "b" }, false, now), { key: "c" }, "s2", later)).toBe(true);
  });
});
