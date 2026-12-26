// Filtro e ordem do mercado: função, país, nome e cada coluna, para os dois lados.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REAL_CLUBS } from "../../../data/realTeams";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import { countryName } from "../../../i18n/country";
import { narrowed, OPEN, seek, SORT, sortBy } from "./seek";
import type { SortKey } from "./seek";

const s = F.createFmCareer("pain"),
  all = { ...OPEN, affordable: false, willing: false },
  mid = (r: readonly [number, number] | null) => (r ? (r[0] + r[1]) / 2 : 0),
  countries = seek(s, all).nations.flatMap((r) => r.list);

describe("o filtro do mercado", () => {
  const before = getLocale();
  beforeAll(() => setLocale("pt-BR"));
  afterAll(() => setLocale(before));

  it("função e país valem juntos, e nada some do mercado sem filtro", () => {
    expect(seek(s, all).list).toHaveLength(F.marketTargets(s).length);
    const { list } = seek(s, { ...all, role: "AWP", nation: "BR" });
    expect(list.length).toBeGreaterThan(5);
    expect(list.every((x) => x.player.role === "AWP" && x.player.nationality === "BR")).toBe(true);
    expect(list).toHaveLength(F.marketTargets(s).filter((x) => x.player.role === "AWP" && x.player.nationality === "BR").length);
  });

  it("cada país traz a quantidade de nomes que a lista mostra quando ele é escolhido", () => {
    const look = { ...OPEN, role: "IGL" },
      { list, nations } = seek(s, look);
    expect(nations.flatMap((r) => r.list).reduce((n, c) => n + c.count, 0)).toBe(list.length);
    for (const c of nations.flatMap((r) => r.list)) expect(seek(s, { ...look, nation: c.code }).list).toHaveLength(c.count);
    // A região do clube abre a lista.
    expect(nations[0].list.some((c) => c.code === "BR")).toBe(true);
  });

  it("o país escolhido continua na lista quando os outros filtros o esvaziam", () => {
    const empty = countries.find((c) => !seek(s, { ...all, role: "AWP" }).nations.some((r) => r.list.some((x) => x.code === c.code)))!,
      { list, nations } = seek(s, { ...all, role: "AWP", nation: empty.code });
    expect(list).toHaveLength(0);
    expect(nations.flatMap((r) => r.list)).toContainEqual({ ...empty, count: 0 });
  });

  it("toda coluna ordena para os dois lados, e o empate segue o que mais serve ao time", () => {
    const read = {
      score: (x) => x.score, level: (x) => mid(x.view.overall), price: (x) => mid(x.priceK), salary: (x) => mid(x.salaryK), age: (x) => x.player.age,
      field: (x) => mid(F.arrivalRange(s, x.player, mid(x.salaryK))), will: (x) => x.will.score,
    } satisfies Record<SortKey, (x: F.MarketTarget) => number>;
    for (const key of Object.keys(SORT) as SortKey[])
      for (const dir of [1, -1] as const) {
        const { list } = seek(s, { ...OPEN, sort: key, dir });
        for (let i = 1; i < list.length; i++) {
          const step = (read[key](list[i]) - read[key](list[i - 1])) * dir;
          expect(step).toBeGreaterThanOrEqual(0);
          if (step === 0) expect(list[i].score).toBeLessThanOrEqual(list[i - 1].score);
        }
      }
  });

  it("coluna nova começa pelo lado que interessa, e a mesma vira", () => {
    const level = sortBy(OPEN, "level");
    expect([level.sort, level.dir]).toEqual(["level", -1]);
    expect(sortBy(level, "level").dir).toBe(1);
    expect(sortBy(level, "price").dir).toBe(1);
    // Ordenar não é filtrar: o botão de limpar não aparece por isso.
    expect(narrowed(level)).toBe(false);
    expect(narrowed({ ...level, nation: "BR" })).toBe(true);
  });

  it("quem procura pelo nome acha sem acento, mesmo quem não cabe no caixa", () => {
    const dear = F.marketTargets(s).find((x) => !x.fits && x.club)!;
    expect(seek(s, OPEN).list).not.toContain(dear);
    expect(seek(s, { ...OPEN, query: ` ${dear.player.nick.toUpperCase()} ` }).list).toContain(dear);
    expect(seek(s, { ...OPEN, query: t("market.agenteLivre") }).list.every((x) => !x.club)).toBe(true);
  });

  it.each(LOCALES.map((l) => l.code))("todo país de jogador tem nome em %s", async (lang) => {
    await setLocale(lang);
    const codes = new Set([...countries.map((c) => c.code), ...REAL_CLUBS.flatMap((c) => c.players.map((p) => p.nationality))]);
    expect([...codes].filter((c) => countryName(c) === c)).toEqual([]);
    await setLocale("pt-BR");
  });
});
