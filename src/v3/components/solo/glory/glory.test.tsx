// A sala de troféus, a jornada e a noite do jogo, com save novo, no meio do caminho, antigo e cheio, nos dez idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { versionsOf } from "../../../engine/hltv/tale";
import { tellEvp, tellGlory } from "../../../engine/solo/papers";
import * as S from "../../../engine/solo/soloCareer";
import type { SoloAward, SoloMatchRecord, SoloMomentResult } from "../../../engine/solo/types";
import { setLocale } from "../../../i18n";
import { LOCALES } from "../../../i18n/types";
import { storyText } from "../../portal/tale";
import CareerBook from "./CareerBook";
import NightAfter from "./NightAfter";
import TrophyRoom from "./TrophyRoom";

const born = (startPath?: "ACADEMIA") => S.createSoloCareer({ nick: "faísca", age: 17, role: "ENTRY", archetype: "AGRO_ENTRY", seed: 7, startPath });
const week = (s: S.SoloCareerState) => S.advanceSoloWeek(S.suggestSoloRoutine(s).reduce(S.chooseSoloAction, s.offers[0] ? S.respondSoloOffer(s, s.offers[0].id, "ACEITAR") : s));
let mid = born("ACADEMIA");
for (let i = 0; i < 58; i++) mid = week(mid);
const award = (kind: SoloAward["kind"], label: string, season = 1, rank?: number): SoloAward => ({ season, week: 9, kind, label, ...(rank && { rank }) });
const full: S.SoloCareerState = {
  ...mid,
  awards: [award("HLTV_TOP20", "HLTV Top 20 • #1", 2, 1), award("TROFEU", "Major de Teste", 2), award("TROFEU", "Copa Teste", 2), award("TROFEU", "Copa Teste"), award("MVP_MAJOR", "Major de Teste", 2), award("EVP_EVENTO", "Copa Teste")],
};
const ancient = { ...mid, glory: undefined, seasons: undefined };
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const saves: [string, S.SoloCareerState][] = [["novo", born()], ["base", born("ACADEMIA")], ["no meio", mid], ["antigo", ancient], ["antigo e curto", { ...ancient, history: ancient.history.slice(0, 2) }], ["cheio", full]];
const LEAK = /undefined|NaN|\{\w+\}|rp\.glory\./;

beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale("pt-BR"));

describe("telas da carreira guardada", () => {
  it.each(saves)("save %s: as duas páginas abrem com o título em foco", (_, s) => {
    for (const page of [html(<TrophyRoom s={s} />), html(<CareerBook s={s} />)]) {
      expect(page).toMatch(/<h1 data-fm-focus="true" tabindex="-1">/);
      expect(page).not.toMatch(LEAK);
    }
  });

  it("sala vazia mostra o que está por vir; cheia, uma peça por conquista", () => {
    const empty = html(<TrophyRoom s={born()} />);
    expect(empty).toContain("A primeira taça");
    expect(empty).toContain("A taça do Major");
    const page = html(<TrophyRoom s={full} />);
    expect(page).toContain("Copa Teste ×2");
    expect(page).toContain("trophy-major.webp");
    expect(page).not.toContain("data-ghost");
    expect(page.match(/class="rg-shirt"/g)).toHaveLength(full.immersion.hall.jerseys.length);
  });

  it("a jornada guarda os dez degraus e o rival, como sempre", () => {
    const page = html(<CareerBook s={mid} />);
    for (const step of S.SOLO_LADDER) expect(page).toContain(step.label);
    expect(page).toContain(mid.nemesis.nick);
    expect(page).toContain("Vencer segura a evolução dele");
    expect(page).toContain("Passagens por clube");
  });

  it("a noite do jogo: capa, lances certos e errados e a rede", () => {
    const call = (success: boolean, choiceLabel: string): SoloMomentResult => ({ momentId: choiceLabel, kind: "MATCH_POINT", round: 22, choiceId: "calma", choiceLabel, success, kills: 0, died: false, callout: "", tiltDelta: 0, coachTrustDelta: 0, hypeDelta: 0, xp: 0, chance: 61, roll: 10 });
    const record: SoloMatchRecord = { ...mid.history[0], playedLive: true, moments: [call(true, "Pedir calma no comms"), call(false, "Buscar o abate que decide")] };
    const page = html(<NightAfter s={{ ...mid, history: [record, ...mid.history.slice(1)] }} record={record} />);
    expect(page.match(/data-won/g)).toHaveLength(1);
    expect(page).toContain("Match point");
    expect(page).toContain("61%");
    expect(page).not.toMatch(LEAK);
    expect(html(<NightAfter s={mid} record={{ ...mid.history[0], moments: [], playedLive: false }} />)).toContain("Jogo simulado");
  });

  it("nos dez idiomas não sobra chave nem espaço vazio", async () => {
    for (const { code } of LOCALES) {
      await setLocale(code);
      for (const s of [born(), full]) for (const page of [html(<TrophyRoom s={s} />), html(<CareerBook s={s} />)]) expect([code, page.match(LEAK)?.[0]]).toEqual([code, undefined]);
      expect([code, html(<NightAfter s={mid} record={mid.history[0]} />).match(LEAK)?.[0]]).toEqual([code, undefined]);
    }
  });
});

it("as matérias do que ele faz em campo têm texto inteiro em todos os idiomas", async () => {
  const s = { ...mid, careerStats: { ...mid.careerStats, maps: 51 } },
    game = mid.history.find((r) => r.fixture.kind === "OFICIAL")!,
    r = (change: Partial<SoloMatchRecord>): SoloMatchRecord => ({ ...game, duel: undefined, rating: 1.1, scoreUser: 13, scoreOpponent: 11, result: "V", ...change }),
    none = { debut: false, clutch: 0, streak: 1, revenge: false },
    articles = [
      tellGlory(s, r({}), { ...none, debut: true }), tellGlory(s, r({ rating: 1.8 }), none), tellGlory(s, r({}), { ...none, clutch: 3 }), tellGlory(s, r({ scoreUser: 11, scoreOpponent: 13, result: "D" }), { ...none, clutch: 3 }),
      tellGlory(s, r({}), { ...none, revenge: true }), tellGlory({ ...s, careerStats: { ...s.careerStats, maps: 100 } }, r({}), none), tellGlory(s, r({}), { ...none, streak: 5 }),
      tellGlory(s, r({ rating: 0.5, scoreUser: 3, scoreOpponent: 13, result: "D" }), none), tellEvp(s, r({ rating: 1.4 })),
    ].map((x) => x.hltv.articles[0]);
  expect(new Set(articles.map((a) => a.tale!.code)).size).toBe(8);
  for (const { code } of LOCALES) {
    await setLocale(code);
    for (const a of articles) for (let v = 0; v < versionsOf(`news.${a.tale!.code}`); v++) {
      const { headline, lead } = storyText({ ...a, tale: { ...a.tale!, v } });
      expect([code, a.tale!.code, !!headline && !!lead, [headline, lead].filter((x) => /[{}]|undefined|news\./.test(x))]).toEqual([code, a.tale!.code, true, []]);
    }
  }
});
