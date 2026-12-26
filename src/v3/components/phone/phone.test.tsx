// A tela do celular da Carreira: toda ligação e todo comentário, nos dez idiomas, com o efeito antes do clique.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import * as F from "../../engine/career/fmCareer";
import type { PhoneCall, StoryFacts } from "../../engine/career/fmCareer";
import { career } from "../../engine/career/depth/testKit";
import { SCRIPTS } from "../../engine/career/phone/scripts";
import type { ScriptId } from "../../engine/career/phone/scripts";
import { getLocale, setLocale } from "../../i18n";
import { PHONE_FILES } from "../../i18n/phone";
import type { Locale } from "../../i18n";
import { CallScreen, PostThread } from "./StoryPhone";

const before = getLocale();
afterAll(() => setLocale(before));
const base = career(),
  rival = base.clubs.find((c) => c.id !== base.userClubId)!,
  facts: StoryFacts = { rival: rival.name, rivalId: rival.id, nick: "FalleN", playerId: "furia-fallen", n: 4, score: "7–13", map: "de_mirage", event: "ESL Pro League", brand: "Marca", who: "@zeca_do_smoke" };
const withStory = (change: Partial<F.PhoneStory>): F.FmCareerState => ({ ...base, immersion: { ...base.immersion, phone: { ...base.immersion.phone, story: { ...F.storyOf(base), ...change } } } });
const on = (script: ScriptId, more: Partial<PhoneCall> = {}) => withStory({ calls: [{ id: 1, script, who: SCRIPTS[script][0], name: "Teste", v: 0, facts, day: F.absDay(base), status: "TOCANDO", path: [], moved: [], ...more }] });
const plain = (html: string) => html.replace(/<[^>]*>/g, " ");
const set = () => undefined;

describe("celular da Carreira", () => {
  it.each(Object.keys(PHONE_FILES) as Locale[])("%s: ligações e comentários sem buraco no texto", async (locale) => {
    setLocale(locale);
    const T = (await PHONE_FILES[locale]()).default;
    for (const script of Object.keys(SCRIPTS) as ScriptId[]) {
      let s = on(script, { v: 1 });
      const shows = [renderToStaticMarkup(<CallScreen s={s} set={set} T={T} call={F.findCall(s, 1)!} />)];
      s = F.answerCall(s, 1);
      while (F.callChoices(s, 1).length) {
        const html = renderToStaticMarkup(<CallScreen s={s} set={set} T={T} call={F.findCall(s, 1)!} />);
        expect(html.match(/<button/g)).toHaveLength(F.callChoices(s, 1).length);
        shows.push(html);
        s = F.replyCall(s, 1, F.callChoices(s, 1)[0].choice);
      }
      shows.push(renderToStaticMarkup(<CallScreen s={s} set={set} T={T} call={F.findCall(s, 1)!} />));
      for (const html of shows) expect(plain(html), script).not.toMatch(/\{|undefined|NaN/);
    }
    const [post] = base.immersion.phone.posts,
      net = withStory({ threads: [{ post: post.id, day: F.absDay(base), facts, comments: [{ k: "c.LOSS_H", i: 0, by: 0, o: [0, 1, 2] }, { k: "m.print", i: 2, by: 1 }], pile: [[3, 1]] }], people: { 1: { mood: -2, n: 2, print: 3 } } });
    const html = renderToStaticMarkup(<PostThread s={net} set={set} T={T} post={post} focus />);
    expect(plain(html)).not.toMatch(/\{|undefined|NaN/);
    expect(html.match(/data-tone-of/g)).toHaveLength(3);
    expect(plain(html)).toContain(T.ui.ignore.replaceAll("'", "&#x27;"));
  });
});
