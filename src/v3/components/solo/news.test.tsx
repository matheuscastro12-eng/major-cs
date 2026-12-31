// As notícias da semana na carreira solo: são sobre o atleta e saem do que aconteceu no save.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";
import { versionsOf } from "../../engine/hltv/tale";
import * as P from "../../engine/solo/papers";
import * as S from "../../engine/solo/soloCareer";
import type { SoloMatchRecord } from "../../engine/solo/types";
import { setLocale } from "../../i18n";
import { LOCALES } from "../../i18n/types";
import FmNews from "../career/FmNews";
import { aboutAthlete, soloNews } from "../career/news";
import { headlineOf, storyText } from "../portal/tale";
import { soloWorld } from "../portal/worlds";

const born = (seed: number, startPath?: "ACADEMIA") => S.createSoloCareer({ nick: "faísca", age: 17, role: "ENTRY", archetype: "AGRO_ENTRY", seed, startPath }),
  world = (s: S.SoloCareerState) => soloWorld(s, () => {}),
  html = (s: S.SoloCareerState) => renderToStaticMarkup(<FmNews world={world(s)} />),
  listOf = (s: S.SoloCareerState) => soloNews(s.hltv.articles, world(s), world(s).clubId, s.player.nick),
  codesOf = (list: HltvArticle[]) => list.flatMap((a) => a.tale?.code ?? []),
  NONE = "nenhuma notícia sobre você";
/** Joga a carreira simulando, com a primeira proposta aceita, e guarda cada semana. */
const play = (from: S.SoloCareerState, weeks: number, step = (s: S.SoloCareerState) => (s.offers[0] ? S.respondSoloOffer(s, s.offers[0].id, "ACEITAR") : s)) => {
  const all = [from];
  while (all.length <= weeks) all.push(step(S.advanceSoloWeek(S.suggestSoloRoutine(all.at(-1)!).reduce(S.chooseSoloAction, all.at(-1)!))));
  return all;
};
const academy = born(7, "ACADEMIA"),
  run = play(academy, 60);

beforeEach(() => setLocale("pt-BR"));

describe("notícias sobre o atleta", () => {
  it("quem começa na base já abre a semana com a chegada, e os links ficam na solo", () => {
    const page = html(academy);
    expect(codesOf(listOf(academy))[0]).toBe("S_BASE");
    expect(page).toContain(S.getSoloClub(academy)!.name);
    expect(page).toContain("#solo/draft5/noticia/");
    expect(page).not.toContain("#carreira/");
    expect(page).not.toContain(NONE);
  });

  it("quem começa na fila lê o circuito e o que falta para virar notícia", () => {
    expect(html(born(7))).toContain(NONE);
    expect(html(born(7))).toContain("1,30");
  });

  it("cada passo da carreira vira uma notícia que bate com o save", () => {
    const told = new Set(run.flatMap((s) => codesOf(s.hltv.articles)));
    expect([...told]).toEqual(expect.arrayContaining(["S_BASE", "S_SOBE", "S_ASSINA", "S_QUER"]));
    run.forEach((s, i) => {
      const before = run[i - 1];
      if (!before) return;
      const known = new Set(before.hltv.articles.map((a) => a.id)),
        fresh = s.hltv.articles.filter((a) => !known.has(a.id) && a.tale?.code.startsWith("S_"));
      for (const { tale, matchId } of fresh) {
        if (tale!.code === "S_ASSINA") expect(tale!.w.to).toBe(S.getSoloClub(s)!.name);
        if (tale!.code === "S_SOBE") expect(before.contract!.rolePromise).toBe("ACADEMIA");
        if (tale!.code === "S_RIVAL") expect(s.nemesis.clubId).not.toBe(before.nemesis.clubId);
        if (tale!.code === "S_NOME") expect(tale!.w.rating).toBe(s.history.find((r) => r.id === matchId)!.rating);
        if (tale!.code.startsWith("S_DUELO")) expect(s.history.find((r) => r.id === matchId)!.duel!.won).toBe(tale!.code === "S_DUELO_V");
      }
    });
  });

  it("no máximo cinco, uma do circuito quando há dele, e a dele na frente", () => {
    for (const s of run) {
      const list = listOf(s),
        mine = list.filter(aboutAthlete(s.player.nick));
      expect(list.length).toBeLessThanOrEqual(5);
      if (mine.length) expect(aboutAthlete(s.player.nick)(list[0])).toBe(true);
      expect(new Set(list.map(headlineOf)).size).toBe(list.length);
    }
  });

  it("proposta recusada: fica só o fim da conversa", () => {
    const s = run.find((x, i) => i > 0 && run[i - 1].signedAbsWeek !== x.signedAbsWeek)!,
      open = play(academy, run.indexOf(s), (x) => x).find((x) => x.offers.some((o) => o.kind === "PROPOSTA"))!,
      offer = open.offers.find((o) => o.kind === "PROPOSTA")!;
    expect(codesOf(listOf(open))).toContain("S_QUER");
    const no = S.respondSoloOffer(open, offer.id, "RECUSAR");
    expect(codesOf(listOf(no))).toContain("SEM_ACORDO");
    expect(codesOf(listOf(no))).not.toContain("S_QUER");
  });

  it("na matéria do jogo do time, a foto e a linha são dele", () => {
    const s = run.find((x) => aboutAthlete(x.player.nick)(listOf(x)[0]) && listOf(x)[0].matchId && x.history.some((r) => r.id === listOf(x)[0].matchId && r.fixture.kind === "OFICIAL"))!,
      r = s.history.find((x) => x.id === listOf(s)[0].matchId)!;
    expect(html(s)).toContain(`com ${r.kills} abates e rating ${r.rating.toFixed(2).replace(".", ",")} para ${s.player.nick}`);
  });

  it("save antigo, sem nenhuma dessas notícias, abre com os jogos dele e segue", () => {
    const s = run.at(-1)!,
      old = { ...s, hltv: { ...s.hltv, articles: s.hltv.articles.filter((a) => !a.tale?.code.startsWith("S_")).map((a) => ({ ...a, star: undefined })) } };
    expect(html(old)).toContain("#solo/draft5/noticia/");
    expect(() => html(S.advanceSoloWeek(old))).not.toThrow();
  });
});

it("toda notícia da solo tem texto inteiro em todos os idiomas", async () => {
  const club = S.getSoloClub(academy)!,
    to = { id: "furia", name: "FURIA" },
    free = { ...academy, contract: null },
    match = (duel?: SoloMatchRecord["duel"]) => ({ id: "m", clubId: club.id, rating: 1.42, scoreUser: 13, scoreOpponent: 8, kills: 24, fixture: { tournamentName: "Circuito de Academias" }, ...(duel && { duel }) }) as SoloMatchRecord,
    articles = [
      P.tellAcademy(academy, to), P.tellPromotion(academy, club), P.tellOffer(academy, to, false), P.tellOffer(academy, club, true), P.tellSigning(academy, academy, to, false), P.tellSigning(academy, academy, club, true),
      P.tellNoDeal(academy, to, club), P.tellNoDeal(academy, club, club), P.tellNoDeal(free, to, null), P.tellFree(free, club), P.tellSponsor(academy, "Padaria do Bairro"), P.tellRival(academy, to),
      P.tellMvp(academy, "IEM Rio"), P.tellTop20(academy, 12, 1.21), P.tellMajorSpot(academy, club),
      P.tellAmateurMatch(academy, match()), P.tellAmateurMatch(academy, match({ nick: "zed", rating: 1.1, won: true })), P.tellAmateurMatch(academy, match({ nick: "zed", rating: 1.6, won: false })),
    ].map((s) => s.hltv.articles[0]);
  expect(new Set(codesOf(articles)).size).toBe(17);
  for (const { code: locale } of LOCALES) {
    await setLocale(locale);
    for (const a of articles) for (let v = 0; v < versionsOf(`news.${a.tale!.code}`); v++) {
      const { headline, lead } = storyText({ ...a, tale: { ...a.tale!, v } });
      expect([locale, a.tale!.code, headline && lead && [headline, lead].filter((x) => /[{}]|undefined|news\./.test(x))]).toEqual([locale, a.tale!.code, []]);
    }
  }
});
