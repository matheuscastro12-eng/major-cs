// A análise do elenco na tela: quando ela abre, o que cada etapa mostra e quanto vale cada resposta.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { REAL_CLUBS } from "../../../data/realTeams";
import { career, quiet, setPlayers, starters } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import Manager from "../../CareerFmShell";
import { monthsText } from "../fmText";
import { moneyK } from "../fmWeek";
import { ARRIVAL_STEPS, arrivalHref, fmHref } from "../fmRoutes";
import { ManagerSave } from "../managerSave";
import { ROLE } from "../roles";
import Arrival from "./Arrival";
import { ladder, planOf } from "./arrivalText";
import DecisionStep from "./DecisionStep";

vi.stubGlobal("innerWidth", 1280);
const locale = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const set = () => undefined;
const html = (page: React.ReactNode) => renderToStaticMarkup(page);
const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const read = (page: React.ReactNode) => plain(html(page));

/** O clube do meio da tabela, com o mercado parado para nada mudar sozinho. */
const old = quiet(career([...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank)[14].id)),
  s = F.openFirstDay(old),
  five = starters(s),
  bench = F.getUserClub(s).players.filter((p) => !p.isStarter);
const but = (state: F.FmCareerState, change: F.SquadCalls = {}): F.SquadCalls => ({ ...F.currentCalls(state), ...change });
const plan = (state: F.FmCareerState, calls: F.SquadCalls) => planOf(state, calls, F.previewCalls(state, calls));
const save = new ManagerSave({ load: () => null, save: () => "SAVED", clear: () => undefined } as never);
const at = (state: F.FmCareerState, hash: string) => html(<Manager s={state} set={set} tab={hash.split("/")[1]} hash={hash} save={save} saveStatus="SAVED" />);

describe("quando ela abre", () => {
  it("na carreira nova, no lugar da Visão Geral e até alguém decidir ou pular; save antigo recebe só o convite no Elenco", () => {
    const shown = (state: F.FmCareerState, hash: string) => at(state, hash).includes("arr-body");
    expect([shown(s, fmHref("hub")), shown(s, fmHref("elenco")), shown(s, arrivalHref("elenco"))]).toEqual([true, false, true]);
    expect([shown(F.skipFirstDay(s), fmHref("hub")), shown(F.decideSquad(s, but(s)), fmHref("hub")), shown(old, fmHref("hub"))]).toEqual([false, false, false]);
    const roster = (state: F.FmCareerState) => at(state, fmHref("elenco"));
    for (const [state, label] of [[old, "chegada.analisar"], [F.skipFirstDay(s), "chegada.analisar"], [F.decideSquad(s, but(s)), "chegada.rever"]] as const) {
      expect(roster(state)).toContain(`<a href="${arrivalHref("elenco")}">${t(label)}</a>`);
    }
  });
});

describe("o clube", () => {
  it("a escada mostra a meta, o clube e os vizinhos; longe um do outro, o meio vira um corte", () => {
    expect(ladder(8, 3, 51)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(ladder(40, 18, 51)).toEqual([16, 17, 18, 19, 20, null, 38, 39, 40, 41, 42]);
    expect(ladder(1, 3, 51)).toEqual([1, 2, 3, 4, 5]);
    const page = read(<Arrival s={s} set={set} step="clube" />);
    for (const text of [F.getUserClub(s).name, t("chegada.meta", { goal: F.goalRank(s) }), td(F.eventOdds(s)!.name), t("chegada.dias", { days: 5 })]) expect(page).toContain(text);
  });
});

describe("o elenco", () => {
  it("cada titular traz função, nível contra a meta, idade, salário e prazo, com três respostas e o que cada uma vale", () => {
    const { starters: reads } = F.squadReport(s),
      offers = F.previewCalls(s, Object.fromEntries(five.map((p) => [p.id, F.canCallSale(s, p) ? "VENDA" : "OUTRO"]))),
      page = html(<Arrival s={s} set={set} step="elenco" />),
      text = plain(page);
    expect(page.match(/<input type="radio"/g)).toHaveLength(five.length * 3 + bench.length * 2);
    for (const { player: p, asked } of reads) {
      const card = text.slice(text.indexOf(`${p.nick} ${td(ROLE[p.role])} ·`));
      for (const part of [t("chegada.idade", { age: p.age }), String(p.overall), t("chegada.pede", { asked }), monthsText(p.contractMonths)]) expect(card.slice(0, 400), `${p.nick}: ${part}`).toContain(part);
    }
    for (const { highK } of offers.sales) expect(text).toContain(t("chegada.ateValor", { price: moneyK(highK) }));
    for (const { names } of offers.hunts) expect(text).toContain(t("mkt.count", { count: names }));
  });

  it("quem veio emprestado não vai à venda, e contrato que acaba nesta temporada leva a cor do risco", () => {
    const [loaned, short] = five,
      other = setPlayers(s, (p) => (p.id === loaned.id ? { loan: { fromClubId: "vitality", weeksLeft: 6 } } : { contractMonths: p.id === short.id ? 4 : 24 })),
      cards = html(<Arrival s={other} set={set} step="elenco" />).split('class="arr-player"').slice(1);
    const of = (id: string) => cards.find((x) => x.includes(`resposta-${id}`))!;
    expect(of(loaned.id).match(/disabled=""/g)).toHaveLength(1);
    expect(plain(of(loaned.id))).toContain(t("chegada.emprestado"));
    expect(of(short.id)).toContain(`<span data-tone="down">${monthsText(4)}</span>`);
    expect(cards.join("")).not.toContain(`<span data-tone="down">${monthsText(24)}</span>`);
  });
});

describe("a decisão", () => {
  it("o comando leva o nome do que foi decidido", () => {
    const [a, b] = [five[0], five.find((p) => p.role !== five[0].role)!],
      day = "sexta";
    expect(plan(s, but(s))).toEqual({ text: "Fechar com este time", hunting: false, same: false });
    expect(plan(s, but(s, { [a.id]: "OUTRO" }))).toEqual({ text: t("chegada.acao.buscar", { role: td(ROLE[a.role]), day }), hunting: true, same: false });
    expect(plan(s, but(s, { [a.id]: "OUTRO", [b.id]: "OUTRO" })).text).toBe(t("chegada.acao.mercado", { day }));
    const done = F.decideSquad(s, but(s));
    expect(plan(done, but(done))).toEqual({ text: "Manter como está", hunting: false, same: true });
  });

  it("mostra a chance e os efeitos da conta do motor, e cada rival abre a ficha dele por cima", () => {
    const [sold] = five.filter((p) => F.canCallSale(s, p)),
      calls = but(s, { [sold.id]: "VENDA" }),
      preview = F.previewCalls(s, calls),
      markup = html(<DecisionStep s={s} calls={calls} preview={preview} />),
      text = plain(markup),
      [sale] = preview.sales;
    expect(text).toContain(`${Math.round(preview.chance![1] * 100)}%`);
    expect(text).toContain(`${sold.nick}: ${moneyK(sale.lowK)}`);
    expect(text).toContain(t("chegada.clubes", { count: sale.clubs }));
    const { rivals } = F.eventOdds(s)!;
    for (const { clubId } of rivals) expect(markup).toContain(`href="${fmHref("hltv", "time", clubId)}"`);
    expect(markup.match(/data-next="true"/g)).toHaveLength(1);
    // Fechar com o time: a chance é a de depois, com o entrosamento já somado.
    const close = F.previewCalls(s, but(s));
    expect(read(<DecisionStep s={s} calls={but(s)} preview={close} />)).toContain(`${t("career.quimica")} +${F.CLOSE_TEAM.chemistry}`);
    expect(close.chance![1]).toBeGreaterThan(close.chance![0]);
  });
});

it("nos dez idiomas as três etapas saem completas, no clube real, na organização própria e na Jornada Brasil", () => {
  const org = (careerMode?: "BRASIL_MAJOR") => F.openFirstDay(F.createFmCareer("custom", { matchSalt: "1", careerMode, customClub: { name: "Vale Verde", tag: "VVE", region: "BR/SA", primaryColor: "#1a7f37", secondaryColor: "#ffffff" } }));
  for (const state of [s, org(), org("BRASIL_MAJOR")]) {
    for (const { code } of LOCALES) {
      setLocale(code);
      const pages = ARRIVAL_STEPS.map((step) => read(<Arrival s={state} set={set} step={step} />));
      for (const page of pages) expect(page, code).not.toMatch(/chegada\.|\{\w+\}|undefined|NaN/);
      expect(pages[0], code).toContain(t("chegada.verElenco"));
      expect(pages[1], code).toContain(t("chegada.contraMeta"));
      expect(pages[2], code).toContain(t("chegada.acao.fechar"));
    }
  }
});
