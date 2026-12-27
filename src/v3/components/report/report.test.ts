import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FM_SAVE_KEY, loadFmCareer } from "../../engine/career/fmCareer";
import { UT_SAVE_KEY } from "../../engine/ut/utEngine";
import { browserName, reportText, savesFile, setSavesAside, whatsAppLink } from "./reportText";
import type { Scene } from "./reportText";
import { worthTelling } from "./sendTrouble";
import { isStale, noteTrouble, troubles } from "./trouble";

const disk = new Map<string, string>();
beforeEach(() => {
  disk.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => void disk.set(k, v),
    removeItem: (k: string) => void disk.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const scene = (extra: Partial<Scene> = {}): Scene => ({
  hash: "#carreira/partida", steps: ["#hub", "#carreira/hub", "#carreira/partida"], troubles: [], sha: "b2c6ced",
  agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  gpu: "NVIDIA GeForce RTX 3060", graphics: "alto (automático)", fps: 58.4, load: {}, size: "1920×945", locale: "pt-BR", ...extra,
});
const live = { mapId: "de_inferno", round: 7, scoreTR: 4, scoreCT: 2, userSide: "TR" };

describe("relato", () => {
  it("diz onde a pessoa estava, com o placar do lado dela", () => {
    disk.set(FM_SAVE_KEY, JSON.stringify({ userClubId: "mibr", season: 1, week: 4, liveMatch: live }));
    const text = reportText("BROKE", " a tela apagou ", scene());
    expect(text.split("\n").slice(0, 5)).toEqual([
      "*Road to Major alpha b2c6ced*", "Travou ou quebrou: a tela apagou", "Tela: #carreira/partida", "Save: mibr, temporada 1, semana 4", "Partida: de_inferno, round 7, 4 a 2, de TR",
    ]);
    expect(text).toContain("Vídeo: NVIDIA GeForce RTX 3060, gráfico alto (automático), 58 fps");
    disk.set(FM_SAVE_KEY, JSON.stringify({ liveMatch: { ...live, userSide: "CT" } }));
    expect(reportText("ODD", "", scene())).toContain("2 a 4, de CT");
  });
  it("diz quando a carga da última partida passou de cada ponto, na ordem em que aconteceu", () => {
    expect(reportText("ODD", "", scene({ load: { map: 1640, teams: 712, shaders: 21_049, flat: 14_260 } }))).toContain(
      "\nCarga: times 0,7 s, mapa 1,6 s, pediu o minimapa 14,3 s, materiais 21,0 s\nAparelho",
    );
    expect(reportText("ODD", "", scene())).not.toContain("Carga");
  });
  it("sai mesmo sem save, com save estragado ou na tela de entrada", () => {
    expect(reportText("ODD", "", scene({ hash: "" }))).toContain("Não fez sentido\nTela: #\n");
    for (const broken of ["{quebrado", "null", "[]", "7"]) {
      disk.set(FM_SAVE_KEY, broken);
      expect(reportText("ODD", "", scene())).toContain("Tela: #carreira/partida");
    }
  });
  it("o link do WhatsApp cabe no limite e nunca corta o que a pessoa escreveu", () => {
    const words = "não abriu, ficou em 45% e a tela apagou. ".repeat(14).trim(),
      errors = Array.from({ length: 4 }, (_, i) => ({ at: 0, times: 1, text: `TypeError ${i} ${"x".repeat(240)}` })),
      link = whatsAppLink(reportText("BROKE", words, scene({ troubles: errors })));
    expect(link.length).toBeLessThanOrEqual(1900);
    expect(decodeURIComponent(link)).toContain(words);
    const small = reportText("UGLY", "o escudo ficou torto", scene());
    expect(whatsAppLink(small)).toBe(`https://wa.me/?text=${encodeURIComponent(small)}`);
  });
});

describe("saves", () => {
  it("o arquivo leva todos, e abrir limpo não apaga nenhum", async () => {
    disk.set(FM_SAVE_KEY, "{quebrado").set(UT_SAVE_KEY, '{"version":1}');
    expect(JSON.parse(await savesFile().text())).toEqual({ [FM_SAVE_KEY]: "{quebrado", [UT_SAVE_KEY]: '{"version":1}' });
    setSavesAside();
    expect(loadFmCareer()).toBeNull();
    expect([...disk]).toEqual([[`${FM_SAVE_KEY}-guardado`, "{quebrado"], [`${UT_SAVE_KEY}-guardado`, '{"version":1}']]);
  });
});

describe("erros da visita", () => {
  it("o que se repete conta vezes, e ficam os quatro últimos", () => {
    for (const text of ["a", "b", "b", "b", "c", "d", "e"]) noteTrouble(text);
    expect(troubles().map((x) => [x.text, x.times])).toEqual([["b", 3], ["c", 1], ["d", 1], ["e", 1]]);
  });
  it("guarda de onde o erro veio, sem o endereço do site", () => {
    const error = new TypeError("x is undefined");
    error.stack = "TypeError: x is undefined\n    at Uo (https://jogo.exemplo/assets/index-abc.js:12:3456)\n    at Ks (https://jogo.exemplo/assets/index-abc.js:8:99)\n    at x (https://jogo.exemplo/assets/react.js:1:1)";
    noteTrouble(error);
    expect(troubles().at(-1)!.text).toBe("TypeError: x is undefined < Uo (assets/index-abc.js:12:3456) < Ks (assets/index-abc.js:8:99)");
  });
  it.each([
    "Failed to fetch dynamically imported module: https://x/assets/LiveMatchScreen-1.js",
    "error loading dynamically imported module: https://x/assets/a.js",
    "Importing a module script failed.",
    "Unable to preload CSS for /assets/index-1.css",
  ])("aba de antes da atualização: %s", (message) => {
    expect(isStale(new TypeError(message))).toBe(true);
    expect(isStale(new TypeError("x is undefined"))).toBe(false);
  });
});

it.each([
  ["Chrome 143, Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"],
  ["Edge 143, Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"],
  ["Opera 125, Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 OPR/125.0.0.0"],
  ["Samsung 29, Android", "Mozilla/5.0 (Linux; Android 16; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36"],
  ["Firefox 146, Mac OS X", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0"],
  ["Safari 26, iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"],
  ["Chrome 143, iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1"],
])("navegador: %s", (name, agent) => {
  expect(browserName(agent)).toBe(name);
});

describe("erro que chega sozinho", () => {
  it("deixa de fora o que não é do jogo", () => {
    for (const x of ["Script error.", "Error: ResizeObserver loop completed", "AbortError: cancelado", "TypeError: x < chrome-extension://abc/a.js:1:2", "TypeError: Failed to fetch dynamically imported module: x", ""])
      expect(worthTelling(x), x).toBe(false);
    expect(worthTelling("TypeError: Cannot read properties of undefined < assets/index.js:1:2")).toBe(true);
  });
});
