import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ptBR from "./locales/pt-BR";
import { CATALOGS, detectLocale, interpolate, translate } from "./core";
import { LOCALES } from "./types";
import type { Locale, TranslationKey } from "./types";

const CODES: Locale[] = [
  "pt-BR", "pt-PT", "ru", "fr", "de", "es", "en", "zh-CN", "ja", "kk", "pl", "tr",
];
const OTHERS = CODES.filter((c) => c !== "pt-BR");
const KEYS = Object.keys(ptBR) as TranslationKey[];
const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();

describe("catálogos", () => {
  it("tem os 12 idiomas, com metadados completos", () => {
    expect(LOCALES.map((l) => l.code)).toEqual(CODES);
    expect(Object.keys(CATALOGS).sort()).toEqual([...CODES].sort());
    for (const l of LOCALES) {
      expect(l.nativeName && l.shortCode && l.englishName).toBeTruthy();
      expect(Intl.getCanonicalLocales(l.bcp47)).toEqual([l.bcp47]);
      expect(l.currency).toMatch(/^[A-Z]{3}$/);
    }
  });
  it.each(OTHERS)("%s tem exatamente as chaves do pt-BR", (code) => {
    const own = Object.keys(CATALOGS[code]!);
    expect(KEYS.filter((k) => !own.includes(k))).toEqual([]);
    expect(own.filter((k) => !(k in ptBR))).toEqual([]);
  });
  it.each(CODES)("%s não tem texto vazio", (code) => {
    expect(KEYS.filter((k) => !CATALOGS[code]![k].trim())).toEqual([]);
  });
  it.each(OTHERS)("%s usa os mesmos placeholders", (code) => {
    expect(
      KEYS.filter((k) => holes(CATALOGS[code]![k]) !== holes(ptBR[k])),
    ).toEqual([]);
  });
  // Um catálogo copiado do pt-BR passaria nos testes de cima.
  it.each(OTHERS.filter((c) => c !== "pt-PT"))("%s está traduzido", (code) => {
    // Só conta frase de verdade: "VRS #{a} · HLTV #{b}" é igual em qualquer idioma.
    const long = KEYS.filter(
      (k) =>
        (ptBR[k].replace(/\{\w+\}/g, "").match(/\p{L}{3,}/gu) ?? []).length >= 5,
    );
    expect(long.length).toBeGreaterThan(300);
    const same = long.filter((k) => CATALOGS[code]![k] === ptBR[k]);
    expect(same.length / long.length).toBeLessThan(0.02);
  });
  it.each([
    ["ru", /\p{Script=Cyrillic}/u],
    ["kk", /[әғқңөұүһі]/i],
    ["zh-CN", /\p{Script=Han}/u],
    ["ja", /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ] as const)("%s usa a própria escrita", (code, script) => {
    const long = KEYS.filter((k) => ptBR[k].split(" ").length >= 5);
    const ok = long.filter((k) => script.test(CATALOGS[code]![k]));
    expect(ok.length / long.length).toBeGreaterThan(0.9);
  });
});

describe("tradução", () => {
  it("interpola e deixa ausentes à vista", () => {
    expect(interpolate("{a} x {b}", { a: 1, b: "dois" })).toBe("1 x dois");
    expect(interpolate("{a} {b}", { a: 0 })).toBe("0 {b}");
    expect(interpolate("fim{a}{b}", { a: null, b: false })).toBe("fim");
    // A abreviação que já termina em ponto não ganha outro no fim da frase.
    expect(interpolate("В кассу приходит {a}. Срок: {b}.", { a: "$ 45 тыс.", b: 3 })).toBe("В кассу приходит $ 45 тыс. Срок: 3.");
    expect(interpolate("{a}...", { a: "Fim" })).toBe("Fim...");
    expect(translate("en", "career.tier", { value: 2 })).toContain("2");
  });
  it("cai para o pt-BR e, sem ele, para a chave", () => {
    const en = CATALOGS.en as Record<string, string>,
      saved = en["app.central"];
    en["app.central"] = "";
    expect(translate("en", "app.central")).toBe(ptBR["app.central"]);
    en["app.central"] = saved;
    expect(translate("xx" as Locale, "app.central")).toBe(ptBR["app.central"]);
    expect(translate("en", "nao.existe" as TranslationKey)).toBe("nao.existe");
  });
  it.each([
    [["pt-PT"], "pt-PT"],
    [["pt-BR", "en"], "pt-BR"],
    [["pt"], "pt-BR"],
    [["pt-AO"], "pt-BR"],
    [["ru-RU"], "ru"],
    [["fr-CA"], "fr"],
    [["de-AT"], "de"],
    [["es-419"], "es"],
    [["en-GB"], "en"],
    [["zh-TW"], "zh-CN"],
    [["ja-JP"], "ja"],
    [["kk-KZ"], "kk"],
    [["sv-SE", "de"], "de"],
    [["sv-SE"], "en"],
    [["pl-PL", "tr"], "pl"],
    [["pl"], "pl"],
    [["tr-TR"], "tr"],
    [["sv-SE", "tr"], "tr"],
    [[""], "pt-BR"],
    [[], "pt-BR"],
  ] as [string[], Locale][])("navegador %j abre em %s", (langs, code) => {
    expect(detectLocale(langs)).toBe(code);
  });
});

describe("estado do idioma", () => {
  let store: Map<string, string>;
  const html = { lang: "", dir: "" };
  const boot = async (languages: string[] = []) => {
    vi.stubGlobal("navigator", { languages, language: languages[0] ?? "" });
    vi.resetModules();
    const i18n = await import("./index");
    // O módulo renasceu só com o português: põe os outros nove na memória de novo.
    await Promise.all(OTHERS.map(i18n.loadLocale));
    return { i18n, legacy: await import("../../state/i18n") };
  };
  beforeEach(() => {
    store = new Map();
    html.lang = "";
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    vi.stubGlobal("document", { documentElement: html });
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("cada idioma é um arquivo", () => {
    const cold = async () => {
      vi.stubGlobal("navigator", { languages: ["pt-BR"], language: "pt-BR" });
      vi.resetModules();
      return import("./core");
    };
    afterEach(() => vi.doUnmock("./locales/fr"));
    it("a tela segue no atual até o arquivo chegar", async () => {
      const core = await cold(),
        arriving = core.setLocale("en");
      expect(core.getLocale()).toBe("pt-BR");
      await arriving;
      expect(core.getLocale()).toBe("en");
      expect(core.t("app.idioma")).toBe("Language");
      // Já na memória: troca no mesmo instante.
      void core.setLocale("pt-BR");
      expect(core.getLocale()).toBe("pt-BR");
    });
    it("dois toques seguidos: vale o último", async () => {
      const core = await cold();
      await Promise.all([core.setLocale("ja"), core.setLocale("de")]);
      expect(core.getLocale()).toBe("de");
      const late = core.setLocale("ru");
      await core.setLocale("pt-BR");
      await late;
      expect(core.getLocale()).toBe("pt-BR");
      expect(store.get("rtm-locale-v3")).toBe("pt-BR");
    });
    it("sem rede nada muda, e a tentativa seguinte funciona", async () => {
      const core = await cold();
      vi.doMock("./locales/fr", () => {
        throw new Error("sem rede");
      });
      await expect(core.setLocale("fr")).rejects.toThrow();
      expect(core.getLocale()).toBe("pt-BR");
      expect(store.has("rtm-locale-v3")).toBe(false);
      vi.doUnmock("./locales/fr");
      await core.setLocale("fr");
      expect(core.getLocale()).toBe("fr");
    });
  });
  describe("abertura no idioma guardado", () => {
    /** O jogo abre com francês guardado, e o arquivo dele chega (ou não) quando `load` mandar. */
    const open = async (load: () => Promise<unknown>, limitMs?: number) => {
      store.set("rtm-locale-v3", "fr");
      vi.stubGlobal("navigator", { languages: ["pt-BR"], language: "pt-BR" });
      vi.resetModules();
      vi.doMock("./locales/fr", load);
      const core = await import("./core");
      await core.openLocale(limitMs);
      return core;
    };
    /** Um arquivo que só chega quando a gente deixa. */
    const slow = async () => {
      const file = await vi.importActual("./locales/fr");
      let arrive = () => {};
      const wait = new Promise<void>((ok) => (arrive = ok));
      return { load: () => wait.then(() => file), arrive: () => arrive() };
    };
    afterEach(() => vi.doUnmock("./locales/fr"));
    it("com o arquivo na mão, a primeira tela já sai nele", async () => {
      const core = await open(() => vi.importActual("./locales/fr"));
      expect(core.getLocale()).toBe("fr");
      expect(html.lang).toBe("fr");
    });
    it("sem o arquivo, abre em português, não esquece a escolha e aceita outra", async () => {
      const core = await open(() => Promise.reject(new Error("sem rede")));
      expect(core.getLocale()).toBe("pt-BR");
      expect(html.lang).toBe("pt-BR");
      expect(core.td(ptBR["career.elenco"])).toBe(ptBR["career.elenco"]);
      expect(store.get("rtm-locale-v3")).toBe("fr");
      await core.setLocale("en");
      expect(core.t("app.idioma")).toBe("Language");
      vi.doUnmock("./locales/fr");
      await core.setLocale("fr");
      expect(core.td(ptBR["career.elenco"])).toBe(CATALOGS.fr!["career.elenco"]);
    });
    it("o arquivo que demora não segura a abertura, e a tela troca quando ele chega", async () => {
      const { load, arrive } = await slow(),
        core = await open(load, 20),
        seen: Locale[] = [];
      expect(core.getLocale()).toBe("pt-BR");
      core.subscribeLocale(() => seen.push(core.getLocale()));
      arrive();
      await vi.waitFor(() => expect(core.getLocale()).toBe("fr"));
      expect(seen).toEqual(["fr"]);
    });
    it.each(["pt-BR", "de"] as Locale[])("quem escolheu %s durante a espera fica com ele", async (picked) => {
      const { load, arrive } = await slow(),
        core = await open(load, 20);
      await core.setLocale(picked);
      arrive();
      await vi.waitFor(() => expect(core.CATALOGS.fr).toBeDefined());
      await Promise.resolve();
      expect(core.getLocale()).toBe(picked);
      expect(store.get("rtm-locale-v3")).toBe(picked);
    });
  });
  it("trocar o idioma não devolve número nem dinheiro no formato velho", async () => {
    const { i18n } = await boot(["en-US"]);
    i18n.setLocale("en");
    expect(i18n.formatNumber(1234.5)).toBe("1,234.5");
    expect(i18n.formatCurrency(4750)).toBe("$4,750");
    i18n.setLocale("pt-BR");
    expect(i18n.formatNumber(1234.5)).toBe("1.234,5");
    expect(i18n.formatCurrency(4750)).toMatch(/^US\$\s?4\.750$/);
    i18n.setLocale("en");
    expect(i18n.formatNumber(1234.5)).toBe("1,234.5");
    expect(i18n.formatNumber(0.5, { style: "percent" })).toBe("50%");
  });
  it("abre no idioma do navegador e marca o html", async () => {
    const { i18n } = await boot(["ja-JP"]);
    expect(i18n.getLocale()).toBe("ja");
    expect(html.lang).toBe("ja");
  });
  it("grava a escolha, que vence o navegador na volta", async () => {
    const first = await boot(["en-US"]);
    first.i18n.setLocale("kk");
    expect(store.get("rtm-locale-v3")).toBe("kk");
    expect(html.lang).toBe("kk");
    expect((await boot(["en-US"])).i18n.getLocale()).toBe("kk");
  });
  it("lê a chave antiga e ignora valor inválido", async () => {
    store.set("rtm-lang-v1", "pt");
    expect((await boot(["en"])).i18n.getLocale()).toBe("pt-BR");
    store.set("rtm-lang-v1", "es");
    expect((await boot(["en"])).i18n.getLocale()).toBe("es");
    store.set("rtm-locale-v3", "klingon");
    store.delete("rtm-lang-v1");
    expect((await boot(["fr"])).i18n.getLocale()).toBe("fr");
  });
  it("sobrevive a um localStorage bloqueado", async () => {
    const blocked = () => {
      throw new Error("bloqueado");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    const { i18n } = await boot(["de"]);
    i18n.setLocale("fr");
    expect(i18n.getLocale()).toBe("fr");
  });
  it("as telas antigas e a v3 dividem o mesmo idioma", async () => {
    const { i18n, legacy } = await boot(["pt-BR"]);
    expect(legacy.LANGS).toHaveLength(12);
    legacy.setLang("es");
    expect(i18n.getLocale()).toBe("es");
    i18n.setLocale("ru");
    expect(legacy.getLang()).toBe("en");
    legacy.setLang("pt");
    expect(i18n.getLocale()).toBe("pt-BR");
    expect(store.get("rtm-lang-v1")).toBe("pt");
  });
  it("td traduz o que o motor entrega em português", async () => {
    const { i18n } = await boot(["en"]);
    const { td, t } = i18n;
    expect(td(ptBR["career.elenco"])).toBe(t("career.elenco"));
    expect(td("career.elenco")).toBe(t("career.elenco"));
    // Modelo com número, número pt-BR relido e lista de prêmios.
    expect(td("15.000 moedas")).toBe(t("data.ut.nMoedas", { a: "15,000" }));
    expect(td("15.000 moedas, Pack Bronze")).toBe(
      `${t("data.ut.nMoedas", { a: "15,000" })}, ${td("Pack Bronze")}`,
    );
    expect(td("Texto que ninguém cadastrou.")).toBe("Texto que ninguém cadastrou.");
    // Dinheiro, casa decimal e rótulo com a inicial minúscula dentro da frase.
    const plan = t("data.depth.travarODeCt", { a: td("bomb A") });
    expect(td("Vínculo de 24 meses, US$ 9,5 mil por mês.")).toBe(t("data.mercado.vinculoDe", { a: 24, b: "US$ 9.5k" }));
    expect(td("Plano contra MOUZ: travar o bomb A de CT")).toBe(
      t("data.study.planoContra", { a: "MOUZ", b: plan[0].toLowerCase() + plan.slice(1) }),
    );
    expect(td("Rating 1,10 na vitória contra MOUZ.")).toBe(t("data.mercado.ratingVitoria", { a: "1.10", b: "MOUZ" }));
    // "Major playoffs…" abre com nome próprio: no meio da frase ele não perde a maiúscula.
    expect(td("Meta da diretoria: playoffs do Major e top 12 no VRS.")).toBe(t("data.board.metaDaDiretoria", { a: t("data.board.playoffsETop12") }));
    expect(td("ESTAVEL")).toBe("Stable");
    // Parágrafo com várias frases: um modelo não leva junto a frase do vizinho.
    const won = "A vitória rende 39 pontos de VRS e leva o time do #16 para o #14.",
      star = "latto foi o melhor em campo, com rating 1,29.";
    expect(td(`${won} ${star}`)).toBe(
      `${t("data.hltv.vitoriaRendeELeva", { a: 39, b: 16, c: 14 })} ${t("data.hltv.oMelhorEmCampo", { a: "latto", b: "1.29" })}`,
    );
    // O fim da primeira frase é um trecho que o catálogo conhece: a carta da vaga perdida saía metade em português.
    expect(td("Luminosity venceu o Closed Qualifier e joga o ESL Pro League Malta, na semana 11. Nossa campanha acabou em 2º. O lugar vale US$ 30 mil de cota e a chance de uma taça de US$ 180 mil.")).toBe(
      [
        t("data.spot.lostBody", { a: "Luminosity", b: "Closed Qualifier", c: "ESL Pro League Malta", d: t("data.spot.when", { a: 11 }) }),
        t("data.spot.lostPlace", { a: 2 }),
        t("data.spot.pays", { a: "US$ 30k", b: "US$ 180k" }),
      ].join(" "),
    );
    // Fala de duas frases dentro de um modelo continua inteira.
    expect(td("Nora Kessler, para HLTV: Tem gente perguntando quem é FURIA. O que você responde?")).toBe(
      t("data.hltv.reporterPara", { a: "Nora Kessler", b: "DRAFT5", c: t("data.hltv.quemEEsse", { a: "FURIA" }) }),
    );
    i18n.setLocale("pt-BR");
    expect(td("15.000 moedas")).toBe("15.000 moedas");
    expect(td("ESTAVEL")).toBe("Estável");
  });
  it("número negativo leva o sinal de menos, e dinheiro zerado não ganha milhar", async () => {
    const { i18n } = await boot(["pt-BR"]);
    expect([-0.3, -32, 4].map((n) => i18n.formatNumber(n))).toEqual(["−0,3", "−32", "4"]);
    expect([0, 0.04, 0.5, 9.5, 1200].map((k) => i18n.formatMoneyK(k).replaceAll("\u00a0", " "))).toEqual(["US$ 0", "US$ 0", "US$ 0,5 mil", "US$ 9,5 mil", "US$ 1,2 mi"]);
    for (const { code } of LOCALES) {
      i18n.setLocale(code);
      expect([code, i18n.formatNumber(-1234.5).includes("-"), /\d/.exec(i18n.formatMoneyK(0))?.[0]]).toEqual([code, false, "0"]);
    }
  });
  it("faixa de dinheiro escreve a unidade uma vez, e cada ponta leva a sua quando muda de milhar para milhão", async () => {
    const { i18n } = await boot(["pt-BR"]);
    const range = (low: number, high: number) => i18n.formatMoneyRangeK(low, high).replaceAll("\u00a0", " ");
    expect([[169, 244], [6.5, 11], [45, 45], [950, 1200], [999.4, 999.8], [0, 12], [1200, 1900]].map(([low, high]) => range(low, high))).toEqual([
      "US$ 169–244 mil", "US$ 6,5–11 mil", "US$ 45 mil", "US$ 950 mil a US$ 1,2 mi", "US$ 999 mil a US$ 1.000 mil", "US$ 0 a US$ 12 mil", "US$ 1,2 mi a US$ 1,9 mi",
    ]);
    for (const { code } of LOCALES) {
      i18n.setLocale(code);
      expect([code, range(169, 244)]).toEqual([code, i18n.formatMoneyK(777).replaceAll("\u00a0", " ").replace("777", "169–244")]);
    }
  });
  it("formata número, moeda, data e porcentagem por idioma", async () => {
    const { i18n } = await boot(["pt-BR"]);
    const day = new Date(Date.UTC(2026, 11, 22, 12)),
      utc = { dateStyle: "long", timeZone: "UTC" } as const;
    for (const { code, bcp47 } of LOCALES) {
      i18n.setLocale(code);
      const intl = (o?: Intl.NumberFormatOptions) =>
        new Intl.NumberFormat(bcp47, o);
      expect(i18n.formatNumber(1234567.5)).toBe(intl().format(1234567.5));
      expect(i18n.formatCurrency(4500)).toBe(
        intl({ style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(4500),
      );
      expect(i18n.formatPercent(0.42)).toBe(intl({ style: "percent" }).format(0.42));
      expect(i18n.formatDate(day, utc)).toBe(
        new Intl.DateTimeFormat(bcp47, utc).format(day),
      );
    }
    i18n.setLocale("de");
    expect(i18n.formatNumber(1234.5)).toBe("1.234,5");
    expect(i18n.formatCurrency(10, "EUR")).toContain("€");
    // Entrada inválida não derruba a tela.
    expect(i18n.formatCurrency(10, "moeda")).toBe("moeda 10");
    expect(i18n.formatDate("sem data")).toBe("sem data");
  });
});
