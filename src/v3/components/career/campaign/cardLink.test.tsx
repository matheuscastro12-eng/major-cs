// O endereço em cada card: na imagem ele é para ler, no texto do post é para clicar.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { useInvite } from "../../../../state/invite";
import { advance, atEvent, playSeries, quiet } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { setLocale } from "../../../i18n";
import HistoryScreen from "../history/HistoryScreen";
import ShareTitle from "./ShareTitle";

const sent = vi.hoisted(() => ({ text: "", draw: () => undefined as unknown }));
vi.mock("../../sendCard", () => ({ useSendCard: (card: typeof sent) => { Object.assign(sent, card); return ["", () => undefined]; } }));
/** No lugar do desenho, o que ele recebeu. */
vi.mock("./titleCard", () => ({ drawTitleCard: (card: unknown) => card }));
vi.mock("../../account/plan", async (real) => ({ ...(await real<object>()), usePerk: () => true }));

let s = atEvent("ESL Pro League");
const id = F.currentCompetitionId(s)!, before = { ...useInvite.getInitialState() };
for (let i = 0; i < 20 && !F.cupRunOf(s, id)?.done; i++) s = F.getDayContext(s).fixture && !F.hasPlayedThisWeek(s) ? playSeries(s, true) : quiet(advance(s));
const chapter = { id: "x", season: 1, week: 3, name: "Copa", venue: "malta" as const, clubId: "mibr", clubName: "MIBR", place: [1, 1] as [number, number], series: [3, 1] as [number, number], maps: [6, 3] as [number, number], five: [] },
  CARDS = [
    ["card-campeao", <ShareTitle key="t" s={s} v={F.getCompetitionView(s, id)!} />],
    ["card-historia", <HistoryScreen key="h" s={{ ...s, history: [chapter] }} />],
  ] as const;
beforeEach(() => setLocale("pt-BR"));
afterAll(() => void Object.assign(useInvite.getInitialState(), before));

it.each(CARDS)("%s: sem convite, a imagem tem só o endereço e o texto leva o ref do card", (ref, ui) => {
  Object.assign(useInvite.getInitialState(), { mine: null });
  renderToStaticMarkup(ui);
  expect(sent.draw()).toMatchObject({ link: "roadtomajor.com.br" });
  expect(sent.text).toMatch(new RegExp(`roadtomajor\\.com\\.br/\\?ref=${ref}$`));
});
it.each(CARDS)("%s: com convite, a imagem e o texto levam o link da pessoa", (ref, ui) => {
  Object.assign(useInvite.getInitialState(), { mine: { code: "a-eee222", email: "eu@teste.com", paid: 0, extraSeasons: 0, lifetime: false, readyAt: null, gifts: { left: 0, given: 0, max: 5 } } });
  renderToStaticMarkup(ui);
  expect(sent.draw()).toMatchObject({ link: "roadtomajor.com.br/?ref=a-eee222" });
  expect(sent.text).toContain("roadtomajor.com.br/?ref=a-eee222");
  expect(sent.text).not.toContain(ref);
});
