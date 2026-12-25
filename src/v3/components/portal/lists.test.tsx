// As listas do portal aguentam um circuito de qualquer tamanho: começam curtas, mostram a pessoa mesmo longe do topo e acham pelo nome.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { advance, career, quiet } from "../../engine/career/depth/testKit";
import { buildWorldRanking, getStatTable, rankStats, TOP_CLUBS } from "../../engine/hltv/hltvEngine";
import { setLocale } from "../../i18n";
import { chunks, finds, PAGE, regionsOf } from "./lists";
import PlayersPage from "./PlayersPage";
import RankingPage from "./RankingPage";
import { fmWorld } from "./worlds";

setLocale("pt-BR");
const s = advance(quiet(career("mibr")), 6),
  small = fmWorld(s, () => {}),
  /** O mesmo circuito com cópias dos clubes atrás dele até passar de três páginas, e o clube da pessoa em último. */
  crowd = Array.from({ length: Math.ceil((PAGE * 3) / s.clubs.length) }, (_, n) =>
    s.clubs.map((c, i) => ({ ...c, id: `${c.id}-${n}`, name: `${c.name} ${n}`, vrsRank: s.clubs.length * (n + 1) + i + 1, players: c.players.map((p) => ({ ...p, id: `${p.id}-${n}`, clubId: `${c.id}-${n}` })) }))).flat(),
  clubs = [...s.clubs, ...crowd],
  last = clubs.at(-1)!,
  tallies = Object.fromEntries(clubs.flatMap((c) => c.players).map((p) => [p.id, s.hltv.tallies[p.id.replace(/-\d$/, "")]]).filter(([, t]) => t)),
  hltv = { ...s.hltv, tallies },
  big = { ...small, clubs, hltv, clubId: last.id, ranking: buildWorldRanking(hltv, clubs, last.id), stats: () => getStatTable(hltv, clubs, last.id) },
  hrefs = (html: string, page: string) => [...html.matchAll(new RegExp(`<a [^>]*href="#x/${page}/([^"]+)"`, "g"))].map((m) => decodeURIComponent(m[1]));

describe("ranking de qualquer tamanho", () => {
  it("começa numa página e mostra a pessoa com quem está em volta dela", () => {
    const html = renderToStaticMarkup(<RankingPage world={big} base="#x/" />),
      teams = hrefs(html, "time");
    expect(teams.slice(0, PAGE)).toEqual(big.ranking.slice(0, PAGE).map((r) => r.clubId));
    expect(teams.slice(PAGE)).toEqual(big.ranking.slice(-3).map((r) => r.clubId));
    expect(html).toContain("Mostrar mais");
  });

  it("circuito que cabe numa página não pede mais nada, e toda região dele tem nome", () => {
    const some = { ...small, ranking: small.ranking.slice(0, PAGE) },
      html = renderToStaticMarkup(<RankingPage world={some} base="#y/" />);
    expect(html).not.toContain("Mostrar mais");
    const regions = regionsOf(small.ranking);
    expect(new Set(regions.map((r) => r.id))).toEqual(new Set(small.ranking.map((r) => r.region)));
    for (const { label } of regions) expect(html).toContain(label);
  });
});

describe("jogadores de qualquer tamanho", () => {
  it("a lista completa tem todo titular uma vez, na ordem do número, e quem jogou pouco fica sem posição", () => {
    const table = big.stats(),
      starters = clubs.flatMap((c) => c.players.filter((p) => p.isStarter).map((p) => p.id));
    expect(table.rows.map((r) => r.playerId).sort()).toEqual([...starters].sort());
    const all = rankStats(table, "ADR", "ALL"),
      ranked = all.filter((r) => r.rank !== null);
    expect(ranked.map((r) => r.rank)).toEqual(ranked.map((_, i) => i + 1));
    expect(all.slice(0, ranked.length)).toEqual(ranked);
    const values = ranked.map((r) => r.values!.ADR);
    expect(values).toEqual([...values].sort((a, b) => b - a));
  });

  it("os melhores saem dos maiores clubes e do clube da pessoa; a região é só ela", () => {
    const table = big.stats(),
      rankOf = new Map(clubs.map((c) => [c.id, c.vrsRank]));
    for (const r of rankStats(table, "RATING")) expect(r.clubId === last.id || rankOf.get(r.clubId!)! <= TOP_CLUBS).toBe(true);
    expect(rankStats(table, "RATING").some((r) => r.clubId === last.id)).toBe(true);
    for (const { id } of regionsOf(table.rows)) expect(new Set(rankStats(table, "RATING", id).map((r) => r.region))).toEqual(new Set([id]));
  });

  it("a página mostra os cinco quadros, e a lista de um número traz os jogadores da pessoa no fim", () => {
    expect(hrefs(renderToStaticMarkup(<PlayersPage world={big} base="#x/" metric="" />), "jogadores")).toEqual(["rating", "adr", "kast", "impact", "clutches"]);
    const people = hrefs(renderToStaticMarkup(<PlayersPage world={big} base="#x/" metric="kast" />), "jogador");
    // O recorte de entrada são os maiores clubes: cabem na primeira página ou a pessoa vai numa faixa embaixo.
    const list = rankStats(big.stats(), "KAST").map((r) => r.playerId),
      ours = last.players.filter((p) => p.isStarter).map((p) => p.id);
    expect(people.slice(0, PAGE)).toEqual(list.slice(0, PAGE));
    expect(new Set(people.slice(PAGE))).toEqual(new Set(ours.filter((id) => list.indexOf(id) >= PAGE)));
    for (const id of ours) expect(people).toContain(id);
  });
});

it("a busca não liga para acento nem caixa, e as páginas não perdem ninguém", () => {
  expect([finds("  fur", "FURIA"), finds("faisca", "faísca"), finds("FAÍSCA", "faisca"), finds("zz", "FURIA", "faísca")]).toEqual([true, true, true, false]);
  expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  expect(chunks([], 2)).toEqual([]);
});
