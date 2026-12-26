// A página do time existe para qualquer clube, em qualquer mundo, com as taças de quem as ganhou.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { REAL_MAJORS, realMajorsOf } from "../../data/majors";
import { REAL_CLUBS } from "../../data/realTeams";
import { advance, career, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { teamSheet } from "../../engine/hltv/pages";
import * as S from "../../engine/solo/soloCareer";
import { setLocale } from "../../i18n";
import RankingPage from "./RankingPage";
import TeamPage from "./TeamPage";
import { fmWorld, previewWorld, soloWorld } from "./worlds";
import type { PortalWorld } from "./worlds";

setLocale("pt-BR");
const s = advance(quiet(career("mibr")), 8),
  solo = S.createSoloCareer({ nick: "teste", age: 18, role: "ENTRY", archetype: "AGRO_ENTRY", seed: 7 }),
  fm = fmWorld(s, () => {}),
  page = (world: PortalWorld, id: string) => renderToStaticMarkup(<TeamPage world={world} base="#x/" id={id} />),
  shelf = (html: string) => [...html.matchAll(/href="#carreira\/torneio\/([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));

describe("a página do time", () => {
  it.each([["carreira", fm], ["solo", soloWorld(solo, () => {})], ["prévia", previewWorld(null)]] as const)("%s: abre para todos os clubes, com cinco titulares, país e posições", (_, world) => {
    expect(world.clubs.length).toBeGreaterThanOrEqual(160);
    for (const club of world.clubs) {
      const html = page(world, club.id);
      expect(html, club.id).toContain("data-fm-focus");
      expect(html.match(/hl-line-who/g), club.id).toHaveLength(5);
      expect(html.match(/<dt>/g), club.id).toHaveLength(4);
      expect(html, club.id).not.toMatch(/NaN|undefined|#0</);
    }
  });

  it("o clube criado abre, e o técnico dele é a pessoa", () => {
    const own = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, name: "Meu Time", rosterSource: "CUSTOM" as const, logoUrl: undefined, coach: undefined } : c)) };
    const html = page(fmWorld(own, () => {}), s.userClubId);
    expect(html).toContain("Meu Time");
    expect(html).toContain("Técnico: você");
    expect(page(fm, "furia")).not.toContain("Técnico: você");
  });

  it("a posição no país e na região sai do ranking, e a idade estimada leva o til", () => {
    for (const club of s.clubs) {
      const { places, age } = teamSheet(club.id, { clubs: s.clubs, desk: fm.desk(), portal: s.hltv })!,
        order = (same: "region" | "country") => [...s.clubs].sort((a, b) => a.vrsRank - b.vrsRank).filter((c) => c[same] === club[same]).findIndex((c) => c.id === club.id) + 1;
      expect(places).toEqual({ world: club.vrsRank, region: order("region"), country: order("country") });
      expect(age!.guess).toBe(club.players.some((p) => p.isStarter && p.ageGuess));
      expect(page(fm, club.id).includes("<dd>~")).toBe(age!.guess);
    }
  });
});

describe("as taças", () => {
  it("cada taça da carreira aparece no clube campeão, com link para o torneio, e em nenhum outro", () => {
    expect(s.honours!.length).toBeGreaterThan(0);
    for (const club of s.clubs) expect(shelf(page(fm, club.id)).sort()).toEqual(s.honours!.filter((h) => h.championId === club.id).map((h) => h.id).sort());
    for (const h of s.honours!) expect(F.getCompetitionView(s, h.id), h.id).not.toBeNull();
  });

  it("a solo mostra a taça que o atleta levantou, no clube em que ele estava", () => {
    const seen = S.simulateSoloMatch(solo).history[0],
      won = { ...seen, clubId: "furia", trophy: true, fixture: { ...seen.fixture, tournamentName: "Copa do Teste" } },
      world = soloWorld({ ...solo, history: [won] }, () => {});
    expect(page(world, "furia")).toContain("Copa do Teste");
    expect(page(world, "navi")).not.toContain("Copa do Teste");
  });

  it("todo Major real é de um clube do jogo, sem repetir evento, e o clube sem taça tem uma frase", () => {
    for (const m of REAL_MAJORS) {
      const club = REAL_CLUBS.find((c) => c.id === m.clubId);
      expect(club, m.event).toBeDefined();
      expect(realMajorsOf(club!)).toContain(m);
    }
    expect(new Set(REAL_MAJORS.map((m) => m.event + m.year)).size).toBe(REAL_MAJORS.length);
    expect(realMajorsOf({ id: "3dmax", name: "3DMAX" })).toEqual([]);
    expect(page(previewWorld(null), "fnatic").match(/<svg class="hl-cup"[^>]*data-major/g)).toHaveLength(3);
    expect(page(previewWorld(null), "exodia")).toContain("Nenhuma taça ainda");
  });
});

it("o ranking acha os times pelo país", () => {
  expect(renderToStaticMarkup(<RankingPage world={fm} base="#x/" />)).toContain("Buscar time ou país");
});
