// A leitura antes da partida contra a casa: a chance e o banco na tela são os da engine em todo modo, e nenhum idioma
// deixa texto por preencher.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as U from "../../engine/ut/utEngine";
import { formatPercent, LOCALES, setLocale, t } from "../../i18n";
import UT from "../UltimateTeamShell";
import { ORDER } from "../motion/order";
import { utHome } from "./adapters";
import { doors, utRoute } from "./pages";
import { hasUtWsServer } from "../../engine/ut/onlineClient";

/** Sexta, com o Weekend Major aberto. */
const FRIDAY = Date.UTC(2026, 11, 25, 15);
const club = U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 5 });
const building = U.startUtDraft(club, FRIDAY).state;
const { offers, coachOffers, mapOffers } = building.draft!;
const playing = [...Object.entries(offers).map(([role, cards]) => [role, cards[0].id]), ["COACH", coachOffers[0]], ["MAPA", mapOffers[0]]]
  .reduce((s, [slot, id]) => U.pickDraftSlot(s, slot as U.DraftSlot, id).state, building);
const weekend = U.startWeekendMajor(club, FRIDAY).state;

const page = (s: U.UtState | null, hash: string) => {
  const [tab, sub] = hash.split("/");
  vi.stubGlobal("location", { hash: `#ut/${hash}` });
  return renderToStaticMarkup(<UT s={s} set={() => {}} tab={tab} sub={sub} done={null} onDone={() => {}} record={() => {}} muted onToggleMute={() => {}} />);
};
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&");
const PAGES: [string, U.UtState][] = [
  ...doors.flatMap((door) => door.pages.map(([id]): [string, U.UtState] => [id, club])),
  ["major", weekend], ["major/suico", club], ["major/treino", club], ["draft", building], ["draft", playing], ["battles/nivel", club], ["arena/mesas", club], ["packs/promocao", club],
];
/** Endereço que já foi de alguma tela e a tela que hoje responde por ele. */
const MOVED: [old: string, now: string][] = [
  ["competitivo", "jogar"], ["competitivo/major", "major"], ["competitivo/draft", "draft"], ["suico", "major/suico"], ["online/battles", "battles/nivel"],
  ["passe/battles", "battles"], ["evolucao", "evolucoes"], ["dme", "dmes"], ["leilao", "mercado"], ["", "hub"], ["nao-existe", "hub"],
];

beforeEach(() => void vi.useFakeTimers({ now: FRIDAY, toFake: ["Date"] }));
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await setLocale("pt-BR");
});

describe("leitura antes da partida", () => {
  it.each(LOCALES.map((l) => l.code))("nenhuma tela fica com texto por preencher em %s", async (lang) => {
    await setLocale(lang);
    for (const [hash, s] of PAGES) expect(text(page(s, hash)), hash).not.toMatch(/\{\w+\}|undefined|NaN|\but\.\w/);
  });

  it("a chance escrita e o banco inteiro são os da engine, com o técnico de hoje marcado", async () => {
    await setLocale("pt-BR");
    const s = U.setCoach(weekend, "zews").state;
    // Division Rivals e Weekend Major agora são fila Online PvP (sem leitura contra a casa); a Arena só existe com servidor WS.
    const rivals: [string, U.UtRival][] = [
      ["totw", U.battleRival(U.totwBattle(U.weekOf(FRIDAY)))], ["major/treino", U.practiceRival(s)!],
      ...(hasUtWsServer() ? ([["arena/mesas", U.arenaTableRival(s, "MESA")]] as [string, U.UtRival][]) : []),
    ];
    for (const [hash, rival] of rivals) {
      const html = page(s, hash);
      const options = U.coachOptions(U.clubFixture(s, rival), [...U.coachesOf(s), null]);
      const shown = [...html.matchAll(/<button aria-pressed="(true|false)"><b>([^<]+)<\/b><strong>([^<]+)<\/strong>/g)].map(([, on, nick, chance]) => ({ on, nick, chance }));
      expect(shown, hash).toEqual(options.map(({ coach, chance }) => ({ on: String(coach?.id === "zews"), nick: coach?.nick ?? "Sem técnico", chance: formatPercent(chance) })));
      expect(html, hash).toContain(`<b>${formatPercent(options.find((o) => o.coach?.id === "zews")!.chance)}</b>`);
      const { lead } = U.readSquad(rival.squad);
      if (lead) expect(html, hash).toContain(lead.nick);
    }
    // Nos modos online a tela oferece a fila dedicada, e não a partida contra a casa.
    const major = page(s, "major"), online = page(s, "online");
    expect(major).toContain(t("ut.comp.weekendQueueBtn"));
    expect(major).not.toMatch(/<button aria-pressed=/);
    expect(online).toContain(t("ut.rv.rankedQueue"));
    expect(online).not.toContain(t("ut.rv.house"));
  });

  it("onde a tela é de lista, oferece só a troca de técnico que ajuda", async () => {
    await setLocale("pt-BR");
    for (const coachId of [null, "zonic"]) {
      const s = U.setCoach(club, coachId).state;
      const html = page(s, "battles/nivel");
      for (const battle of s.squadBattles) {
        const options = U.coachOptions(U.clubFixture(s, U.battleRival(battle)), [...U.coachesOf(s), null]);
        const best = options.reduce((a, b) => (b.chance > a.chance ? b : a));
        const mine = options.find((o) => (o.coach?.id ?? null) === coachId)!;
        if (best.chance - mine.chance >= 0.01) expect(html).toContain(`Chamar ${best.coach!.nick}: ${formatPercent(best.chance)}`);
      }
    }
  });

  it("no elenco, a reserva e o técnico dizem quanto valem", async () => {
    await setLocale("pt-BR");
    const five = U.getActiveSquad(club);
    const spare = { ...five[1], id: "sobra-1", playerId: "outro", nick: "Sobra", overall: five[1].overall + 4 };
    const html = page({ ...club, clubCards: [...club.clubCards, spare] }, "elenco");
    expect(html).toMatch(new RegExp(`\\+\\d+ pts de chance no lugar de ${five[1].nick}`));
    for (const coach of U.UT_COACHES) expect(html).toContain(`<b>${coach.nick}</b>`);
    // O que sai em DME aparece com o caminho até ele.
    expect(html).toMatch(/<a href="#ut\/dmes"><b>guerri<\/b>/);
  });

  it("o Draft mostra a chave desde a inscrição e quantas vitórias esperar de cada escolha", async () => {
    await setLocale("pt-BR");
    const html = page(building, "draft");
    for (const rival of U.draftRivals(building)) expect(text(html)).toContain(rival.name);
    // Quatro cartas por função, quatro técnicos e quatro mapas.
    expect(html.match(/class="ut-worth"/g)).toHaveLength(28);
  });

  it("o nome do clube avisa o limite no campo", async () => {
    await setLocale("pt-BR");
    const html = page(null, "elenco");
    expect(html).toContain(`maxLength="${U.CLUB_NAME_MAX}"`);
    // O nome já vem preenchido: a conta é a do que está escrito.
    const [name, tag] = [...html.matchAll(/<input[^>]*value="([^"]+)"/g)].map(([, value]) => value);
    expect(text(html)).toContain(`${name.length}/${U.CLUB_NAME_MAX}`);
    expect(text(html)).toContain(`${tag.length}/${U.CLUB_TAG_MAX}`);
  });

  it("quem volta da partida cai no modo em que ela estava", () => {
    expect([U.createWeekendMajorMatch(weekend)!, U.createDraftMatch(playing)!, U.createFeaturedMatch(club, U.getFeaturedSquads(club)[0].id, "AMADOR", "de_mirage")!].map((m) => utHome(m.id)))
      .toEqual(["#ut/major", "#ut/draft", "#ut/battles"]);
  });

  it("endereço antigo abre a tela de hoje, e o movimento entre telas segue a ordem do menu", async () => {
    await setLocale("pt-BR");
    for (const [old, now] of MOVED) expect(page(weekend, old), old).toBe(page(weekend, now));
    // Sem servidor WS publicado a Arena fica oculta do menu; a ordem das demais telas continua a do menu.
    const menu = doors.flatMap((door) => door.pages.map(([id]) => id));
    expect(ORDER.ut.filter((id) => hasUtWsServer() || id !== "arena")).toEqual(menu);
    if (!hasUtWsServer()) expect(utRoute("arena", "mesas")).toEqual(["hub", ""]);
    expect(doors.length).toBeLessThanOrEqual(6);
    for (const [hash] of PAGES) expect(page(weekend, hash).match(/aria-current="(?:page|true)"/g), hash).not.toBeNull();
  });
});
