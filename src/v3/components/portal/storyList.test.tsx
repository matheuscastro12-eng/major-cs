// A lista de notícias da capa: de quem é, o quê, o quanto é certo e quanta gente está comentando, aberta em hoje, ontem e antes.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { advance, career, pass, quiet } from "../../engine/career/depth/testKit";
import { byAge, frontPage, talkNow } from "../../engine/hltv/desk";
import { isWatch, shortOn } from "../../engine/hltv/shorts";
import { formatNumber, LOCALES, setLocale } from "../../i18n";
import ArticlePage from "./ArticlePage";
import Front from "./Front";
import { StoryDays, StoryList } from "./StoryList";
import { headlineOf, shortText } from "./tale";
import { ageName, newsWhen } from "./text";
import { fmWorld, previewWorld } from "./worlds";

vi.stubGlobal("innerWidth", 1440);
setLocale("pt-BR");
const monday = advance(quiet(career("mibr")), 4),
  worldOf = (s: typeof monday) => fmWorld(s, () => {}),
  read = (html: string) => html.replace(/<title>.*?<\/title>/g, "").replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replace(/\s+/g, " "),
  heads = (html: string) => [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]),
  count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;

describe("a lista da capa", () => {
  const list = [0, 1, 2, 3, 4, 5].reduce((all) => [...all, pass(all.at(-1)!)], [monday]);

  it("cada dia abre as partes que têm notícia, com escudo, título e número em todas", () => {
    const seen = new Set<string>();
    for (const s of list) {
      const world = worldOf(s),
        { briefs } = frontPage(s.hltv.articles, world, world.clubId),
        html = renderToStaticMarkup(<StoryDays list={briefs} world={world} base="#x/" />);
      expect(heads(html)).toEqual(byAge(briefs, world).map((g) => ageName(g.age, world)));
      for (const h of heads(html)) seen.add(h);
      expect([count(html, "hl-mark"), count(html, "hl-talk")]).toEqual([briefs.length, briefs.length]);
      for (const a of briefs) expect(read(html)).toContain(read(`${headlineOf(a)} `));
      for (const a of briefs) expect(read(html)).toContain(formatNumber(talkNow(a, world)!));
    }
    expect([...seen].sort()).toEqual(["Antes", "Hoje", "Ontem"]);
  });

  it("sem dia na carreira, as partes são semanas", () => {
    const world = previewWorld(null),
      { briefs } = frontPage(world.hltv.articles, world, world.clubId);
    expect(heads(renderToStaticMarkup(<StoryDays list={briefs} world={world} base="#x/" />))).toEqual(["Esta semana", "Antes"]);
  });

  it("notícia de save antigo, sem dia nem número, aparece como hoje: sem conta inventada", () => {
    const articles = monday.hltv.articles.map((a) => ({ ...a, day: undefined, talk: undefined, trust: undefined })),
      world = worldOf({ ...monday, hltv: { ...monday.hltv, articles } }),
      html = renderToStaticMarkup(<StoryList list={articles} world={world} base="#x/" />);
    expect([count(html, "hl-mark"), count(html, "hl-talk"), html.includes("NaN")]).toEqual([articles.length, 0, false]);
    expect(renderToStaticMarkup(<Front world={world} base="#x/" />)).not.toContain("hl-talk");
  });

  it("nos dez idiomas o dia tem nome, e nenhum repete o do lado", async () => {
    const today = { absWeek: 5, day: 3 },
      at = (week: number, day: number) => newsWhen({ ...monday.hltv.articles[0], season: 1, week, day, late: undefined, date: undefined }, today);
    for (const { code } of LOCALES) {
      await setLocale(code);
      const names = [at(5, 3), at(5, 2), at(5, 1), at(4, 6), at(2, 0)];
      expect([code, new Set(names).size, names.every(Boolean)]).toEqual([code, 5, true]);
      expect([code, new Set((["HOJE", "ONTEM", "ANTES"] as const).flatMap((age) => [ageName(age, today), ageName(age, { absWeek: 5 })])).size]).toEqual([code, 5]);
    }
    await setLocale("pt-BR");
  });
});

describe("as curtas da semana", () => {
  const s = advance(monday, 4),
    world = worldOf(s),
    [now, ...older] = s.hltv.articles.filter((a) => a.shorts),
    open = (a: typeof now) => renderToStaticMarkup(<ArticlePage world={world} base="#x/" id={a.id} />),
    who = (n: NonNullable<typeof now.shorts>[number]) => String(n.w.nick ?? n.w.club);

  it("cada nota é uma linha que leva a quem ela cita, com o nome em destaque, e as outras semanas ficam ao lado", () => {
    const html = open(now),
      notes = now.shorts!;
    expect(older.length).toBeGreaterThan(0);
    for (const n of notes) {
      expect(read(html).replaceAll(" ", "")).toContain(read(shortText(now, n)).replaceAll(" ", ""));
      expect(html).toContain(`href="#x/${n.playerId ? `jogador/${encodeURIComponent(n.playerId)}` : `time/${n.clubIds[0]}`}"`);
      expect(html).toContain(`<b>${who(n).replaceAll("&", "&amp;").replaceAll("'", "&#x27;")}</b>`);
    }
    // Um título por dia, uma vez só, e nenhuma foto grande.
    expect(html.match(/<div class="hl-noted">/g)).toHaveLength(new Set(notes.filter((n) => !isWatch(n)).map((n) => n.at)).size);
    expect(html).not.toContain("hl-field");
    for (const a of older) expect(read(html)).toContain(read(headlineOf(a)));
  });

  it("na lista de alguém aparece a nota sobre ele, e na capa o título da peça", () => {
    const [n] = now.shorts!,
      id = n.playerId ?? n.clubIds[0],
      list = (about?: string[]) => read(renderToStaticMarkup(<StoryList list={[now]} about={about} world={world} base="#x/" />));
    expect(shortOn(now, id)).toBe(n);
    expect([list([id]).includes(read(shortText(now, n))), list([id]).includes(headlineOf(now))]).toEqual([true, false]);
    expect(list()).toContain(headlineOf(now));
  });
});
