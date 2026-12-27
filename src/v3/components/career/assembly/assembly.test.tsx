// Montar o time: a terceira porta da escolha, a tela das cinco vagas e o resto do jogo com zero a quatro no elenco.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DORMANT_ORGS } from "../../../data/dormantOrgs";
import * as F from "../../../engine/career/fmCareer";
import { deal, signNext } from "../../../engine/career/rebuild/testKit";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import Manager from "../../CareerFmShell";
import { deskWith } from "../careerDesk.testkit";
import { fmHref, OWN_CLUB, PAGE_IDS, pickHref } from "../fmRoutes";
import { ManagerSave } from "../managerSave";
import ClubPicker from "../pick/ClubPicker";
import ClubSheet from "../pick/ClubSheet";

vi.stubGlobal("innerWidth", 1280);
const locale = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const nothing = () => undefined;
const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const screen = (s: F.FmCareerState, hash: string) =>
  renderToStaticMarkup(<Manager desk={deskWith(s)} s={s} set={nothing} tab={hash.split("/")[1]} hash={hash} save={new ManagerSave({ load: () => s, save: () => true })} saveStatus="SAVED" />);
const broken = /\b(montar|volta|mesa|mkt|pick|data)\.[a-zA-Z]|\{\w+\}|undefined|NaN|Infinity/;

const org = (id: string) => F.createFmCareer("", { dormantOrg: id, matchSalt: "tela" });
const zero = () => F.createFmCareer("", { matchSalt: "tela", customClub: { name: "Zero FC", tag: "ZERO", region: "BR/SA", primaryColor: "#114477", secondaryColor: "#0a0a0a", empty: true } });
/** A mesma carreira com zero, um, dois, três e quatro no elenco, e uma semana entre um nome e outro. */
function steps(s: F.FmCareerState): F.FmCareerState[] {
  const all = [s];
  for (let i = 0; i < 4; i++) all.push((s = F.advanceCareerWeek(signNext(s, undefined, 0.35))));
  return all;
}

describe("a terceira porta", () => {
  const page = (hash: string) => renderToStaticMarkup(<ClubPicker desk={deskWith(null)} s={null} brazil={hash.startsWith("#carreira/brasil")} hash={hash} />);

  it("a org no endereço abre a lista das que voltam, com ano, feito, caixa e pedido", () => {
    const markup = page(pickHref(false, "gambit")), text = plain(markup);
    expect(markup.match(/class="pick-row" data-back/g)).toHaveLength(DORMANT_ORGS.length);
    expect(markup).toContain('data-open="gambit"');
    for (const x of DORMANT_ORGS) expect(text, x.id).toContain(`${x.left}`);
    expect(page(pickHref(false))).not.toContain("data-back");
    expect(plain(page(pickHref(false)))).toContain(t("volta.count", { count: DORMANT_ORGS.length }));
  });

  it("na Jornada Brasil só entram as daqui", () => {
    expect(page(pickHref(true, "fluxo")).match(/class="pick-row" data-back/g)).toHaveLength(DORMANT_ORGS.filter((x) => x.region === "BR/SA").length);
    expect(page(pickHref(true, "gambit"))).not.toContain("data-open");
  });

  it("a ficha conta o passado antes de escolher; quem cria do zero vê o prazo e nenhum passado", () => {
    for (const { id, feats: [best], temper } of DORMANT_ORGS) {
      const text = plain(renderToStaticMarkup(<ClubSheet s={org(id)} />));
      for (const part of [best.event, String(best.year), t(`volta.${temper}`), t("volta.deadline")]) expect(text, id).toContain(part);
      expect(text.includes(t("volta.debt")), id).toBe(temper === "DIVIDA");
      expect(text, id).not.toMatch(broken);
    }
    const own = plain(renderToStaticMarkup(<ClubSheet s={zero()} />));
    expect([own.includes(t("volta.NOVA")), own.includes(t("volta.past"))]).toEqual([true, false]);
    expect(plain(page(pickHref(false, OWN_CLUB)))).toContain(t("career.org.empty"));
  });
});

describe("com zero a quatro no elenco", () => {
  const careers = { org: steps(org("complexity")), zero: steps(zero()) };

  it.each(Object.entries(careers))("a montagem mostra quem veio, as vagas e nomes para a vaga da vez (%s)", (_, list) => {
    list.forEach((s, n) => {
      expect(F.getUserClub(s).players).toHaveLength(n);
      const markup = screen(s, fmHref("hub")), text = plain(markup);
      expect(markup.match(/data-signed/g)?.length ?? 0).toBe(n);
      for (const p of F.getUserClub(s).players) expect(text).toContain(p.nick);
      expect(text).toContain(t("montar.youthGo"));
      expect(text).not.toMatch(broken);
      expect(text.includes(t("montar.none")), `ninguém para a vaga com ${n}`).toBe(false);
    });
  });

  it.each(Object.entries(careers))("todas as telas abrem sem quebrar nem texto faltando (%s)", (_, list) => {
    const broke: string[] = [];
    for (const [n, s] of list.entries()) {
      const { player } = F.marketTargets(s)[0];
      const hashes = [
        ...PAGE_IDS.map((p) => fmHref(p)), fmHref("mercado", player.id), fmHref("diretoria", "sede"), fmHref("diretoria", "temporada"), fmHref("staff", "0"), fmHref("staff", "folga"), fmHref("sala", "rival"), fmHref("tatica", "mirage"),
        fmHref("tatica", "mirage", "veto"), fmHref("tatica", "mirage", "treino"), fmHref("chegada"), fmHref("chegada", "elenco"), fmHref("pre-jogo", "x"), fmHref("resultado", "x"), fmHref("torneio", "x"), fmHref("calendario", "3"),
        ...["noticias", "ranking", "jogadores", "partidas", "eventos", "torneios", "celular", "entrevistas", "transferencias", "hall"].map((x) => fmHref("hltv", x)),
        fmHref("hltv", "time", s.userClubId), ...s.inbox.slice(0, 3).map((m) => fmHref("inbox", m.id)), ...F.getUserClub(s).players.slice(0, 1).flatMap((p) => [fmHref("elenco", p.id), fmHref("vestiario", p.id)]),
      ];
      for (const hash of hashes) {
        let text = "";
        try { text = plain(screen(s, hash)); } catch (e) { broke.push(`${hash} com ${n}: ${(e as Error).stack?.split("\n").slice(0, 3).join(" ")}`); }
        if (broken.test(text)) broke.push(`${hash} com ${n}: ${text.match(broken)}`);
      }
    }
    expect(broke).toEqual([]);
  });

  it("quem está na mesa ocupa a vaga dele, e a assinatura não oferece banco", () => {
    const s = careers.org[1],
      // O primeiro da lista com quem a conversa chega ao papel.
      target = F.marketTargets(s).find((x) => !x.blocker && x.fits && F.openRoles(F.getUserClub(s)).includes(x.player.role) && deal(s, x.player.id))!.player,
      talking = F.openTable(s, target.id);
    expect(plain(screen(talking, fmHref("hub")))).toContain(`${target.nick} ${t("montar.talking")}`);
    let agreed = talking;
    for (let i = 0; i < 12 && F.tableFor(agreed, target.id)?.status === "ABERTA"; i++) {
      const x = F.tableFor(agreed, target.id)!;
      agreed = x.counter ? F.acceptCounter(agreed, x.id) : F.sendTerms(agreed, x.id, x.stage === "CLUBE" ? x.club : x.player);
    }
    const table = F.tableFor(agreed, target.id)!;
    expect(plain(screen(agreed, fmHref("hub")))).toContain(t("montar.toSign"));
    const paper = plain(screen(agreed, fmHref("mercado", table.id)));
    expect([paper.includes(t("mesa.close.inOpen")), paper.includes(t("mesa.close.bench"))]).toEqual([true, false]);
  });

  it("no quinto nome a Visão Geral volta", () => {
    const s = signNext(careers.org[4]);
    expect(F.isBuilding(s)).toBe(false);
    const text = plain(screen(s, fmHref("hub")));
    expect([text.includes(t("montar.title")), text.includes(t("fm.overview.lineup"))]).toEqual([false, true]);
    expect(deal(s, F.getUserClub(s).players[0].id)).toBeNull();
  });
});

it("nos dez idiomas a porta, a ficha e a montagem saem completas", () => {
  const s = signNext(org("ence"));
  for (const { code } of LOCALES) {
    setLocale(code);
    for (const markup of [renderToStaticMarkup(<ClubPicker desk={deskWith(null)} s={null} brazil={false} hash={pickHref(false, "ence")} />), screen(s, fmHref("hub"))]) {
      expect(plain(markup).match(broken)?.[0], code).toBeUndefined();
    }
  }
});
