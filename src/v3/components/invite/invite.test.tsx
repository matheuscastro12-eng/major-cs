// O convite, o card de campeão e o pedido de apoio, montados como na tela.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useInvite } from "../../../state/invite";
import type { Mine } from "../../../state/inviteLink";
import { mayAsk, MOST, SNOOZE_DAYS } from "../../../state/support";
import { advance, atEvent, playSeries, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../i18n";
import { friendsOpened, stopsAt } from "../account/gate";
import GateStop from "../account/GateStop";
import ShareTitle from "../career/campaign/ShareTitle";
import { mount, tinyDom } from "../tinyDom.testkit";
import InvitePanel from "./InvitePanel";
import { bigWin } from "./bigWin";

const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " "),
  mine = (patch: Partial<Mine> = {}): Mine => ({ code: "a-eee222", email: "eu@teste.com", secret: "s", paid: 0, extraSeasons: 0, lifetime: false, readyAt: null, gifts: { left: 0, given: 0, max: 5 }, ...patch }),
  panel = (patch?: Partial<Mine>) => {
    Object.assign(useInvite.getInitialState(), { mine: mine(patch), on: true });
    return renderToStaticMarkup(<InvitePanel src="tela" />);
  },
  locale = getLocale(),
  before = { ...useInvite.getInitialState() };
beforeEach(() => setLocale("pt-BR"));
afterEach(() => {
  Object.assign(useInvite.getInitialState(), before);
  vi.unstubAllGlobals();
});
afterAll(() => setLocale(locale));

describe("o convite", () => {
  it("mostra 0, 1 e 2 de 2, o link e o que já saiu", () => {
    const none = panel();
    expect(plain(none)).toContain("0 de 2");
    expect(none).toContain('value="roadtomajor.com.br/?ref=a-eee222"');
    expect(none).toMatch(/role="progressbar"[^>]*aria-valuemax="2" aria-valuenow="0"/);
    const one = plain(panel({ paid: 1, extraSeasons: 1 }));
    expect(one).toContain("1 de 2");
    expect(one).toContain(t("invite.season2"));
    const two = plain(panel({ paid: 2, extraSeasons: 2, readyAt: "2027-01-10T12:00:00.000Z" }));
    expect(two).toContain("2 de 2");
    expect(two).toContain("2027");
    expect(panel({ paid: 2, lifetime: true })).toContain('href="#entrar/senha"');
  });
  it("sem a migration, some da tela e a trava fica como era", () => {
    Object.assign(useInvite.getInitialState(), { mine: null, on: false });
    expect(renderToStaticMarkup(<InvitePanel src="tela" />)).toBe("");
    expect(renderToStaticMarkup(<GateStop at="campeonatos" cards={[] as never} career={null} />)).toMatch(/class="invite-stop" hidden=""/);
  });
  it("na trava, comprar vem antes de chamar amigos, e só a trava da carreira chama", () => {
    Object.assign(useInvite.getInitialState(), { mine: null, on: true });
    const html = renderToStaticMarkup(<GateStop at="campeonatos" cards={[] as never} career={null} />);
    expect(html.indexOf("#entrar/criar")).toBeGreaterThan(0);
    expect(html.indexOf("#entrar/criar")).toBeLessThan(html.indexOf(t("invite.or")));
    expect(renderToStaticMarkup(<GateStop at="online" cards={[] as never} career={null} />)).not.toContain(t("invite.or"));
  });
  it("cada amigo que comprou abre uma temporada, e só da carreira", () => {
    const at = (season: number) => ({ mode: "carreira", tab: "hub", manager: { season }, solo: null }),
      stops = (season: number, extra: number) => stopsAt("campeonatos", at(season)) && !friendsOpened("campeonatos", at(season), extra);
    expect([stops(1, 0), stops(2, 0), stops(2, 1), stops(3, 1), stops(3, 2), stops(4, 2)]).toEqual([false, true, false, true, false, true]);
    // Sem amigo nenhum, a primeira temporada para no terceiro campeonato.
    expect(friendsOpened("campeonatos", at(1), 0)).toBe(false);
    expect(friendsOpened("campeonatos", at(1), 1)).toBe(true);
    expect(friendsOpened("online", at(2), 2)).toBe(false);
  });
});

// Uma campanha inteira, guardando o save logo depois de cada vitória.
const start = atEvent("ESL Pro League"), id = F.currentCompetitionId(start)!, steps: F.FmCareerState[] = [];
let s = start;
for (let i = 0; i < 20 && !F.cupRunOf(s, id)?.done; i++) {
  s = F.getDayContext(s).fixture && !F.hasPlayedThisWeek(s) ? playSeries(s, true) : quiet(advance(s));
  steps.push(s);
}
const view = F.getCompetitionView(s, id)!;

describe("o card de campeão", () => {
  it("leva o clube, o evento e o link da pessoa nos dez idiomas", () => {
    Object.assign(useInvite.getInitialState(), { mine: mine(), on: true });
    for (const { code } of LOCALES) {
      setLocale(code);
      const html = plain(renderToStaticMarkup(<ShareTitle s={s} v={view} />)),
        post = t("title.post", { event: td(view.name), club: F.getUserClub(s).name, link: "roadtomajor.com.br/?ref=a-eee222" });
      expect(html).toContain(t("title.show"));
      expect(post).toContain("roadtomajor.com.br/?ref=a-eee222");
      expect(post).toContain(F.getUserClub(s).name);
      expect(post).toContain(td(view.name));
      expect(post).not.toMatch(/[{}]/);
      expect(t("finale.post", { me: "A", a: 2, b: 0, them: "B" } as never)).toContain("roadtomajor.com.br");
    }
  });
});

describe("o pedido de apoio", () => {
  const free = { seen: 0, until: 0, done: false };
  it("respeita a sessão, o limite, as três semanas e quem já ajudou", () => {
    expect(mayAsk(null, 1, false)).toBe(false);
    expect(mayAsk(free, 1, true)).toBe(false);
    expect(mayAsk(free, 1, false)).toBe(true);
    expect(mayAsk({ ...free, seen: MOST }, 1, false)).toBe(false);
    expect(mayAsk({ ...free, done: true }, 1, false)).toBe(false);
    expect(mayAsk({ ...free, until: 10 }, 9, false)).toBe(false);
    expect(mayAsk({ ...free, until: 10 }, 10, false)).toBe(true);
  });
  it("só depois de vitória grande, nunca no título nem depois de derrota", () => {
    const big = steps.map(bigWin);
    expect(big).toContain("semifinal");
    const title = steps.find((x) => x.matchHistory[0]?.place?.[1] === 1)!;
    expect(title).toBeDefined();
    expect(bigWin(title)).toBeNull();
    const won = steps[big.findIndex(Boolean)];
    expect(bigWin({ ...won, matchHistory: [{ ...won.matchHistory[0], result: "D" }, ...won.matchHistory.slice(1)] })).toBeNull();
    expect(bigWin(start)).toBeNull();
  });

  /** A tela como quem joga vê: segunda visita, post ligado no servidor. */
  async function scene({ paid = false, tweet = "1234567890123456789" as string | null, first = false } = {}) {
    vi.resetModules();
    const { disk } = tinyDom(), session = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => void session.set(k, v), removeItem: (k: string) => void session.delete(k) });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ supportTweet: tweet, email: "eu@teste.com", paid }))));
    if (paid) disk.set("rtm-acct-token-v1", "sessao");
    if (!first) disk.set("rtm-apoio-v1", JSON.stringify(free));
    const [{ default: Card }, support, i18n] = await Promise.all([import("./SupportCard"), import("../../../state/support"), import("../../i18n")]);
    await i18n.setLocale("pt-BR");
    support.noteVisit();
    const state = steps.find((x) => bigWin(x))!, ui = await mount(<Card s={state} />);
    await new Promise((r) => setTimeout(r, 5));
    await ui.show(<Card s={state} />);
    return { ...ui, support, disk, again: () => mount(<Card s={state} />) };
  }
  it("aparece para quem joga de graça, diz que não dá prêmio e abre o post", async () => {
    const { box, support, again } = await scene();
    expect(box.textContent).toContain("não dá prêmio");
    const [go] = box.querySelectorAll("a");
    expect(go.attributes.href).toBe("https://x.com/i/status/1234567890123456789");
    expect(support.asked()!.seen).toBe(1);
    expect((await again()).box.textContent).toBe("");
  });
  it("Agora não some por 21 dias; Já ajudei some de vez", async () => {
    const a = await scene(), now = Date.now();
    a.fire(a.box.querySelectorAll("button")[1], "click");
    expect(a.box.textContent).toBe("");
    expect(a.support.asked()!.until - now).toBeGreaterThanOrEqual(SNOOZE_DAYS * 86_400_000);
    expect(a.support.asked()!.done).toBe(false);
    const b = await scene();
    b.fire(b.box.querySelectorAll("button")[0], "click");
    expect(b.box.textContent).toBe("");
    expect(b.support.asked()!.done).toBe(true);
  });
  it("não aparece para quem pagou, na primeira visita nem sem o post", async () => {
    for (const how of [{ paid: true }, { first: true }, { tweet: null }, { tweet: "javascript:alert(1)" }]) expect([how, (await scene(how)).box.textContent]).toEqual([how, ""]);
  });
});
