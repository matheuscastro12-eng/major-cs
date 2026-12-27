// O cartão das primeiras semanas: cada capítulo tem cena, caminho e resultado, nos dez idiomas, e some de quem não está nele.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import * as F from "../../../engine/career/fmCareer";
import { rushDebut } from "../../../engine/career/firstMatch";
import { setLocale } from "../../../i18n";
import { LOCALES } from "../../../i18n/types";
import StartCard, { StartGuide } from "./StartCard";

const born = F.skipFirstDay(F.openFirstDay(F.createFmCareer("pain", { seed: "cartao" }))),
  begun = F.openStart(born),
  // Vídeo só abre depois da estreia: os capítulos partem de uma semana jogada.
  played = F.advanceCareerWeek(rushDebut(F.talkItOut(begun)).state),
  noop = () => {},
  card = (s: F.FmCareerState) => renderToStaticMarkup(<StartCard s={s} set={noop} />),
  guide = (s: F.FmCareerState, hash: string) => renderToStaticMarkup(<StartGuide s={s} set={noop} hash={hash} />),
  ORDER = ["BRIGA", "CHAMADA", "ESTREIA", "VIDEO", "TREINO", "PLANO", "BASE", "DUPLA"] as const,
  END: Record<string, F.ChapterMark["end"]> = { BRIGA: "SAIDA", ESTREIA: "VENCEU", DUPLA: "UNIDOS" },
  FACTS = { was: 46, now: 55, key: "EXECUTAR", trades: 3, score: "13–8", what: "", club: "Legacy", nick: "", weeks: 5 };

/** A história no capítulo pedido, por fazer ou feito. */
const at = (id: (typeof ORDER)[number], done: boolean): F.FmCareerState => {
  const start = F.startOf(played)!,
    nick = F.getUserClub(played).players.find((p) => p.isStarter)!.nick,
    past = ORDER.slice(0, ORDER.indexOf(id)).map((x) => ({ id: x, end: END[x] ?? "FEITO", absDay: 0, facts: {}, seen: true as const })),
    mine = done ? [{ id, end: END[id] ?? "FEITO", absDay: 0, facts: { ...FACTS, nick } }] : [];
  return { ...played, week: 4, depth: { ...played.depth!, start: { ...start, open: done ? null : id, marks: [...past, ...mine] as F.ChapterMark[] } } };
};

beforeEach(() => setLocale("pt-BR"));

describe("o cartão das primeiras semanas", () => {
  it("fica fora de carreira sem a história", () => {
    expect(card(born)).toBe("");
    expect(guide(born, "#carreira/sala")).toBe("");
    expect(card(F.leaveStart(begun))).toBe("");
  });
  it("a briga mostra as duas saídas, com o preço e o que cada uma rende", () => {
    const html = card(begun),
      [a, b] = F.startPair(begun)!;
    expect(html).toContain(a.nick);
    expect(html).toContain(b.nick);
    expect(html.match(/fm-cta|fm-outline/g)).toHaveLength(2);
    expect(html).toContain(String(F.talkResult(begun)));
    expect(html).toContain(String(F.peaceOuting(begun)!.best));
  });
  it("todo capítulo tem título, texto e botão, por fazer e feito, sem chave nem lacuna sobrando", () => {
    for (const { code: locale } of LOCALES) {
      setLocale(locale);
      for (const id of ORDER) for (const done of id === "DUPLA" ? [true] : [false, true]) {
        const s = at(id, done),
          html = card(s),
          name = `${locale} ${id} ${done}`;
        expect(html, name).toContain(`data-chapter="${id}"`);
        expect(html, name).toContain("fm-cta");
        expect(html, name).toMatch(/<h2[^>]*>[^<]{4,}<\/h2>/);
        expect(html, name).not.toMatch(/start\.[A-Za-z]|\{\w+\}|undefined|NaN/);
      }
    }
  });
  it("a linha de ajuda aparece só na tela do capítulo", () => {
    expect(guide(at("VIDEO", false), "#carreira/sala")).toContain("start-guide");
    expect(guide(at("VIDEO", false), "#carreira/mercado")).toBe("");
    expect(guide(at("VIDEO", true), "#carreira/sala")).toContain("<button");
  });
});
