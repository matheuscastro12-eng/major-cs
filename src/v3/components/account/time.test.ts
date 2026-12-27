import { afterEach, describe, expect, it } from "vitest";
import { getLocale, setLocale } from "../../i18n/core";
import { ago, agoInKazakh, day, stamp } from "./time";

const first = getLocale();
afterEach(() => setLocale(first));

const at = new Date(2026, 11, 24, 22, 0).getTime(),
  MIN = 60_000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;

describe("hora e data da conta", () => {
  // O Node traz todos os idiomas: é a régua para as palavras que faltam no Chrome.
  it("o cazaque diz o tempo com as palavras do padrão dos navegadores", () => {
    const auto = new Intl.RelativeTimeFormat("kk-KZ", { numeric: "auto" }),
      always = new Intl.RelativeTimeFormat("kk-KZ", { numeric: "always" });
    expect(agoInKazakh(0, "second")).toBe(auto.format(-0, "second"));
    expect(agoInKazakh(1, "day")).toBe(auto.format(-1, "day"));
    for (const n of [1, 5, 59]) expect(agoInKazakh(n, "minute")).toBe(always.format(-n, "minute"));
    for (const n of [1, 23]) expect(agoInKazakh(n, "hour")).toBe(always.format(-n, "hour"));
    for (const n of [2, 40]) expect(agoInKazakh(n, "day")).toBe(always.format(-n, "day"));
  });
  it("em cazaque nada depende do que o navegador sabe", async () => {
    await setLocale("kk");
    expect([ago(at, at + 5_000), ago(at, at + 5 * MIN), ago(at, at + 3 * HOUR), ago(at, at + DAY)]).toEqual(["қазір", "5 минут бұрын", "3 сағат бұрын", "кеше"]);
    expect([day(at, "long"), day("2026-12-24T12:00:00Z", "medium"), stamp(at)]).toEqual(["24.12.2026", "24.12.2026", "24.12.2026, 22:00"]);
  });
  it("os outros idiomas seguem o navegador", async () => {
    await setLocale("pt-BR");
    expect([ago(at, at), ago(at, at + 2 * MIN), ago(at, at + DAY)]).toEqual(["agora", "há 2 minutos", "ontem"]);
    expect(day(at, "long")).toBe("24 de dezembro de 2026");
  });
});
