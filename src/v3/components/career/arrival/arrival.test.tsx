// A análise do elenco na tela: quando ela abre, o que cada etapa mostra e quanto vale cada resposta.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BenchReason } from "../../../data/marketNow";
import { REAL_CLUBS } from "../../../data/realTeams";
import { career, quiet, setPlayers, starters } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import Manager from "../../CareerFmShell";
import { blockText } from "../deal/dealText";
import { moneyRange } from "../market/marketText";
import { monthsText, termText } from "../fmText";
import { moneyK } from "../fmWeek";
import { ARRIVAL_STEPS, arrivalHref, fmHref } from "../fmRoutes";
import { deskWith } from "../careerDesk.testkit";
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
/** O pedido do ano como a primeira tela diz: este clube tem o Major nele. */
const asked = (state: F.FmCareerState) => t("chegada.pedido", { ask: td(state.board.expectation) });
const but = (state: F.FmCareerState, change: F.SquadCalls = {}): F.SquadCalls => ({ ...F.currentCalls(state), ...change });
const plan = (state: F.FmCareerState, calls: F.SquadCalls) => planOf(state, calls, F.previewCalls(state, calls));
const save = new ManagerSave({ load: () => null, save: () => "SAVED", clear: () => undefined } as never);
const desk = deskWith(null);
const at = (state: F.FmCareerState, hash: string) => html(<Manager desk={desk} s={state} set={set} tab={hash.split("/")[1]} hash={hash} save={save} saveStatus="SAVED" />);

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
    for (const text of [F.getUserClub(s).name, asked(s), td(F.eventOdds(s)!.name), t("chegada.dias", { days: 5 })]) expect(page).toContain(text);
  });

  it("o pedido é o da Diretoria: o que cita o Major vem inteiro, com a linha do convite; o resto é a posição", () => {
    const small = F.openFirstDay(quiet(career([...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank)[90].id)));
    expect([s, small].map((x) => F.yearAsk(x).major)).toEqual(["PLAYOFFS", null]);
    const page = read(<Arrival s={s} set={set} step="clube" />);
    expect(page).toContain(`A diretoria pede: ${s.board.expectation}. Vocês estão em #${F.getUserClub(s).vrsRank}, e os convites do Major vão até o #32.`);
    expect(read(<Arrival s={small} set={set} step="clube" />)).toContain(t("chegada.meta", { goal: F.goalRank(small) }));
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

  it("quem veio emprestado não vai à venda, e contrato curto leva a cor do risco e a semana em que acaba", () => {
    const [loaned, short] = five,
      other = setPlayers(s, (p) => (p.id === loaned.id ? { loan: { fromClubId: "vitality", weeksLeft: 6 } } : { contractMonths: p.id === short.id ? 4 : 24 })),
      cards = html(<Arrival s={other} set={set} step="elenco" />).split('class="arr-player"').slice(1);
    const of = (id: string) => cards.find((x) => x.includes(`resposta-${id}`))!;
    expect(of(loaned.id).match(/disabled=""/g)).toHaveLength(1);
    expect(plain(of(loaned.id))).toContain(t("chegada.emprestado"));
    expect(of(short.id)).toContain(`<span data-tone="down">${termText(other, 4)}</span>`);
    expect(cards.join("")).not.toContain(`<span data-tone="down">${monthsText(24)}</span>`);
  });
});

describe("quem o clube já tinha deixado de lado", () => {
  const [benched, left, other] = five,
    note = (playerId: string, reason: BenchReason) => ({ playerId, since: "2026-12-09", reason }),
    gone = F.openFirstDay(F.createFmCareer(s.userClubId, { marketNow: [note(left.id, "SAINDO"), note(benched.id, "BANCO"), note(other.id, "BANCO")] }));

  it("a primeira etapa diz quem já foi embora logo abaixo do nome do clube, antes da meta; quem saiu dos planos no mesmo dia divide a linha", () => {
    const page = read(<Arrival s={gone} set={set} step="clube" />),
      pair = F.getUserClub(gone).players.filter((p) => p.id === benched.id || p.id === other.id).map((p) => p.nick).join(", "),
      order = [F.getUserClub(gone).name, `${t("chegada.saiu", { nick: left.nick })} ${t("chegada.saiuNota", { week: 4, role: td(ROLE[left.role]) })}`, `${pair} Fora dos planos desde 9 de dezembro`, asked(gone)];
    expect(order.map((x) => page.indexOf(x))).toEqual(order.map((x) => page.indexOf(x)).filter((x) => x >= 0).sort((a, b) => a - b));
    expect(read(<Arrival s={s} set={set} step="clube" />)).not.toContain(t("chegada.jaSaiu"));
  });

  it("no elenco ele é a primeira leitura, com uma resposta só; quem está fora dos planos já vem em procurar outro", () => {
    const page = html(<Arrival s={gone} set={set} step="elenco" />),
      findings = page.split('class="arr-read"')[1].split("</ul>")[0].split("<li>").slice(1).map((x) => plain(x).trim()),
      card = (id: string) => page.split('class="arr-player"').find((x) => x.includes(`resposta-${id}`))!;
    expect(findings.map((x) => [t("chegada.risco"), t("chegada.forca"), t("chegada.fraco")].findIndex((label) => x.startsWith(label)))).toEqual([0, 1, 2]);
    expect(findings[0]).toBe(`${t("chegada.risco")} ${left.nick} ${t("chegada.ate", { week: 4 })} ${t("chegada.jaSaiu")}`);
    expect([card(left.id).match(/disabled=""/g)?.length, card(benched.id).match(/disabled=""/g)?.length ?? 0]).toEqual([2, F.canCallSale(gone, benched) ? 0 : 1]);
    for (const part of [t("chegada.jaSaiu"), t("roster.meses.last"), t("chegada.naoRenova")]) expect(plain(card(left.id)), part).toContain(part);
    expect(plain(card(benched.id))).toContain(t("chegada.foraPlanos"));
    // A carta dele é a primeira das cinco.
    expect(page.split('class="arr-player"')[1]).toContain(`resposta-${left.id}`);
    for (const p of [left, benched]) expect(card(p.id)).toContain('data-call="OUTRO"');
    expect(plan(gone, but(gone)).hunting).toBe(true);
  });

  it("a ficha explica por que não há renovação, e a pergunta da imprensa sai no idioma da tela", () => {
    expect(blockText(gone, F.tableBlocker(gone, "RENOVACAO", left.id)!, left.id)).toBe(t("chegada.saiuNota", { week: 4, role: td(ROLE[left.role]) }));
    const asked = `${left.nick} já foi embora e ainda joga amanhã. Quem fica com a vaga depois?`;
    for (const { code } of LOCALES.filter((x) => !x.code.startsWith("pt"))) {
      setLocale(code);
      expect(td(asked), code).toBe(t("data.press.jaFoiEmbora", { a: left.nick }));
      expect(read(<Arrival s={gone} set={set} step="clube" />), code).toContain(t("chegada.saiu", { nick: left.nick }));
    }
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
    expect(text).toContain(`${sold.nick}: ${moneyRange([sale.lowK, sale.highK])}`);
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
