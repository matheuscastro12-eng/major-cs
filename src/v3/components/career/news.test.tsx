// O que acontece na carreira aparece nas notícias da Visão Geral, com a frase que foi dita.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { career, interviewed, patch, playSeries, stage } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { ARCS } from "../../engine/career/story/scenes";
import { tellPaper } from "../../engine/career/story/papers";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";
import type { StoryArc } from "../../engine/career/types";
import { setLocale } from "../../i18n";
import { LOCALES } from "../../i18n/types";
import { storyText } from "../portal/tale";
import { fmWorld } from "../portal/worlds";
import FmNews from "./FmNews";
import { careerNews } from "./news";

const base = playSeries(interviewed(career("pain")), true),
  us = F.getUserClub(base),
  [last] = base.matchHistory,
  mine = us.players.find((p) => p.isStarter)!,
  other = us.players.find((p) => p.isStarter && p.id !== mine.id)!,
  rival = base.clubs.find((c) => c.id === last.opponentId)!,
  outside = { v: "HUMILHOU", club: rival.name, clubId: rival.id, rival: rival.players[0].nick, rivalId: rival.players[0].id, score: "5–13", event: last.tournamentName, titles: 1 },
  listOf = (s: F.FmCareerState) => careerNews(s.hltv.articles, fmWorld(s, () => {}), s.userClubId),
  codes = (s: F.FmCareerState) => s.hltv.articles.flatMap((a) => (a.tale ? [a.tale.code] : []));

beforeEach(() => setLocale("pt-BR"));

describe("a história vira notícia", () => {
  it("a provocação abre a Visão Geral, e a resposta do técnico entra com a frase dele", () => {
    const arc = { id: "a", kind: "PROVOCA", playerId: "", openedAbsWeek: F.absWeek(base), scene: "ABRE", dueAbsWeek: 0, path: [], status: "ATIVA", facts: outside } as StoryArc,
      told = tellPaper(base, arc, "ABRE"),
      said = tellPaper(told, arc, "ABRE.RESPONDE"),
      html = renderToStaticMarkup(<FmNews world={fmWorld(said, () => {})} />);
    expect(codes(told)).toContain("H_PROVOCA");
    expect(listOf(said).map((a) => a.tale?.code)).toContain("H_RESPONDE");
    expect(html).toContain(outside.rival);
    expect(storyText(said.hltv.articles[0]).lead).toContain("Falar é de graça");
    // Ignorar não rende matéria, nem deixar sem resposta.
    expect(tellPaper(told, arc, "ABRE.IGNORA")).toBe(told);
    expect(tellPaper(told, arc, "ABRE.RESPONDE", true)).toBe(told);
  });

  it("a carta respondida na caixa publica; a conversa de porta fechada, não", () => {
    const post = stage(base, "POST", "ABRE", mine.id, undefined, { v: "MEME" });
    expect(codes(post)).toContain("H_POST");
    const row = stage(base, "TRETA", "ABRE", mine.id, other.id, { v: "ROUND" }),
      mail = row.inbox.find((m) => m.story && !m.answered)!;
    expect(row.hltv).toBe(base.hltv);
    expect(F.answerInboxMessage(row, mail.id, "PARA").hltv.articles).toEqual(base.hltv.articles);
  });

  it("todo passo que vira matéria tem texto inteiro em todos os idiomas", async () => {
    const steps = Object.entries(ARCS).flatMap(([kind, spec]) => [
      ...Object.keys(spec.scenes), ...Object.keys(spec.endings).map((e) => `fim.${e}`),
      ...Object.keys(spec.scenes).flatMap((scene) => {
        try {
          const arc = { id: "a", kind, playerId: mine.id, otherId: other.id, openedAbsWeek: 0, scene, dueAbsWeek: 0, path: [], status: "ATIVA", facts: { ...outside, nick: mine.nick, other: other.nick, age: 30 } } as StoryArc;
          return Object.keys(spec.scenes[scene].choices({ state: base, arc, self: mine, other })).map((c) => `${scene}.${c}`);
        } catch { return []; }
      }),
    ].map((step) => [kind, step] as const));
    const articles: [string, HltvArticle][] = [];
    for (const [kind, step] of steps) {
      const facts = kind === "PROVOCA" || kind === "TITULO" || kind === "QUEDA" ? outside : { v: "LIVE", nick: mine.nick, other: other.nick, age: 30 },
        empty = { ...base, hltv: { ...base.hltv, articles: [] } },
        told = tellPaper(empty, { id: "a", kind, playerId: "", openedAbsWeek: 0, scene: null, dueAbsWeek: 0, path: [], status: "ATIVA", facts: kind === "TITULO" || kind === "QUEDA" ? { ...facts, rival: undefined! } : facts } as StoryArc, step);
      if (told === empty) continue;
      articles.push([`${kind}.${step}`, told.hltv.articles[0]]);
    }
    expect(articles.length).toBeGreaterThan(35);
    for (const { code: locale } of LOCALES) {
      await setLocale(locale);
      for (const [step, a] of articles) for (let v = 0; v < 2; v++) {
        const { headline, lead, paragraphs } = storyText({ ...a, tale: { ...a.tale!, v } });
        expect([step, locale, headline && lead && [headline, lead, ...paragraphs].filter((x) => /[{}]|undefined|story\.|news\./.test(x))]).toEqual([step, locale, []]);
      }
    }
  });
});

describe("a lista da Visão Geral", () => {
  it("cinco notícias, uma por assunto, a do clube na frente e pelo menos uma do circuito", () => {
    const list = listOf(base);
    expect(list).toHaveLength(5);
    expect(list[0].clubIds).toContain(us.id);
    expect(list.some((a) => !a.clubIds.includes(us.id))).toBe(true);
    expect(list.filter((a) => a.matchId === last.id).length).toBeLessThan(2);
  });

  it("carreira que começa agora já tem o que ler, e sem notícia o bloco não aparece", () => {
    expect(listOf(career("pain")).length).toBeGreaterThan(2);
    const none = { ...patch(base, {}), hltv: { ...base.hltv, articles: [] } };
    expect(renderToStaticMarkup(<FmNews world={fmWorld(none, () => {})} />)).toBe("");
  });
});
