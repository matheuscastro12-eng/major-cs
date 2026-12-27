// O mercado fechado durante o campeonato nas telas: o motivo, o dia em que reabre e o que dá para fazer enquanto isso.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, atEvent, pass, patch, playWeek, quiet, setPlayers, starters } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import AcademyScreen from "./academy/AcademyScreen";
import { DeskNames, DeskStrip } from "./Desk";
import { WeekRuler } from "./FmAdvanceStrip";
import FmCalendarScreen from "./FmCalendarScreen";
import FmSaleDecision, { SaleTerms } from "./FmSaleDecision";
import { deskLine, stopTitle } from "./fmText";
import MarketPanel from "./MarketPanel";
import { isSale } from "./overview";
import PlayerFile from "./PlayerFile";

vi.stubGlobal("innerWidth", 1280);
const locale = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const day = (s: F.FmCareerState) => F.getDiary(s).day;
const until = (s: F.FmCareerState, done: (x: F.FmCareerState) => boolean) => {
  let next = s;
  for (let i = 0; i < 30 && !done(next); i++) next = pass(next);
  return next;
};
/** Segunda do Kraków, a quarta dos playoffs com o clube vivo e o domingo em que ele cai. */
const before = atEvent("IEM Kraków", 2),
  friday = until(before, (s) => day(s) === 4),
  talk = F.marketTargets(friday).filter((x) => x.club && !x.blocker).map((x) => F.openTable(friday, x.player.id))[0],
  table = F.openTables(talk)[0],
  alive = playWeek(until(talk, (s) => day(s) === F.MATCH_DAY), true),
  shut = until(alive, (s) => s.week === 3 && day(s) === 2),
  [first, second] = F.marketTargets(shut).filter((x) => x.player.id !== table.playerId && F.opensLater(x.blocker)).map((x) => x.player.id),
  marked = F.queueTalk(F.queueTalk(shut, first), second),
  opened = pass(playWeek(until(marked, (s) => day(s) === F.MATCH_DAY), false));

const set = () => undefined;
const html = (page: React.ReactNode) => renderToStaticMarkup(page);
const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const read = (page: React.ReactNode) => plain(html(page));
const market = (s: F.FmCareerState, focusId = "") => <MarketPanel s={s} set={set} focusId={focusId} />;
const nick = (id: string) => F.findPlayer(shut, id)!.player.nick;
const count = (page: string, what: string) => page.split(what).length - 1;

describe("o mercado fechado", () => {
  it("a página diz o campeonato e o dia em que reabre, e cada nome da lista vira conversa marcada", () => {
    const page = read(market(shut));
    expect(deskLine(shut)).toBe("Mercado fechado: IEM Kraków em andamento. Reabre domingo.");
    expect(page).toContain(deskLine(shut));
    // Das doze linhas da lista, onze vão para a fila e uma é a conversa que parou no meio.
    const list = page.slice(page.indexOf("Por que agora"), page.indexOf("Mostrar mais"));
    expect([count(list, "Falar depois"), count(list, "Voltar à mesa")]).toEqual([11, 1]);
    // Doze botões iguais: quem ouve a página recebe o nome em cada um.
    expect(html(market(shut))).toContain(`aria-label="Falar com ${nick(first)} depois do torneio"`);
    // "Sentar à mesa" só sobra como nome da coluna, para quem ouve a tabela.
    expect([count(page, "Sentar à mesa"), html(market(shut)).includes('class="fm-sr">Sentar à mesa')]).toEqual([1, true]);
    const waiting = read(market(marked));
    expect(waiting).toContain("Para quando abrir");
    for (const id of [first, second, table.playerId]) expect(waiting).toContain(nick(id));
    expect(waiting).toContain("Conversa parada. Dias de prazo:");
    expect(waiting).toContain("Tirar da fila");
  });

  it("antes do jogo a página diz quando fecha; na pausa, que está aberto a semana inteira", () => {
    expect(deskLine(before)).toBe("Mercado aberto. Fecha sábado, no primeiro jogo: IEM Kraków.");
    const rest = quiet(advance(before, 8));
    expect([deskLine(rest), html(<DeskStrip s={rest} />)]).toEqual(["Mercado aberto a semana inteira.", ""]);
  });

  it("o dossiê e a ficha do elenco trocam o botão e explicam uma vez só", () => {
    const who = read(market(shut, first)),
      sheet = read(<PlayerFile s={shut} set={set} id={starters(shut)[1].id} />);
    for (const page of [who, sheet]) expect([count(page, "Falar depois do torneio"), count(page, "Reabre domingo.")]).toEqual([1, 1]);
    expect(who).not.toContain("Empréstimo de");
    expect(sheet).not.toContain("Renovar contrato");
    // O academy diz por que ninguém chega nem sobe hoje.
    expect(read(<AcademyScreen s={shut} set={set} />)).toMatch(/Contratar de outros academies .* Mercado fechado: .* Reabre domingo\./);
  });

  it("a mesa aberta fica legível e nada nela responde", () => {
    const page = html(market(shut, table.id));
    expect(page).toContain('<fieldset class="deal-hold" disabled="">');
    expect(read(market(shut, table.id))).toContain("Conversa parada. Dias de prazo:");
    expect(html(market(talk, table.id))).toContain('<fieldset class="deal-hold">');
  });

  it("proposta que chegou com a regra antiga mostra o motivo no lugar dos botões", () => {
    const [player] = starters(shut),
      buyer = F.interestedClubs(shut, shut.userClubId, player, 100, 1)[0],
      held = { ...F.openSaleOffer({ ...shut, competitions: [] }, { playerId: player.id, buyerId: buyer.id, priceK: 100 }), competitions: shut.competitions },
      d = F.pendingSale(held)!;
    if (!isSale(d)) throw new Error("sem proposta");
    expect(read(<FmSaleDecision s={held} set={set} d={d} />).trim()).toBe(deskLine(held));
    expect(read(<SaleTerms s={held} d={d} />)).toContain("O prazo só corre com o mercado aberto.");
  });
});

describe("o dia em que ele abre", () => {
  const letter = opened.inbox.find((m) => m.desk)!;

  it("a carta traz os nomes, cada um a um clique da mesa", () => {
    const page = read(<DeskNames s={opened} set={set} letter={letter.desk!} />);
    expect([count(page, "Voltar à mesa"), count(page, "Sentar à mesa"), count(page, "Falar depois")]).toEqual([1, 2, 0]);
    expect(stopTitle(opened, F.getAdvanceStops(opened).find((x) => x.kind === "MARKET")!)).toBe("O mercado abriu");
  });

  it("o contrato que esperou o torneio passa a ter prazo e sobe para a primeira lista", () => {
    const [star] = starters(opened),
      ending = setPlayers(opened, (p) => (p.id === star.id ? { contractMonths: 1 } : {})),
      page = read(market(patch(ending, { heldContracts: { [star.id]: F.absWeek(opened) + 1 } }))),
      top = page.slice(page.indexOf("Esperam resposta"), page.indexOf("O que falta no time"));
    expect([count(top, `${star.nick} Contrato até domingo da semana 4 Renovar contrato`), page.includes("Para quando abrir")]).toEqual([1, false]);
  });

  it("a régua marca o domingo, e o calendário diz o que esperar de cada semana", () => {
    expect(html(<WeekRuler s={shut} />)).toContain("<small>Mercado</small></li></ol>");
    expect(html(<WeekRuler s={before} />)).toContain('<small data-maybe="true">Mercado</small></li></ol>');
    const calendar = (week: number) => read(<FmCalendarScreen s={before} set={set} focusWeek={week} />);
    expect(calendar(2)).toContain(deskLine(before));
    expect(calendar(3)).toContain("Com o time nos playoffs, mercado fechado até domingo.");
    expect(calendar(8)).toContain("Se o time passar aos playoffs, só abre no domingo da semana 9.");
    expect(calendar(10)).toContain("Mercado aberto a semana inteira.");
  });
});

it.each(LOCALES.map((l) => l.code))("em %s, nenhum texto do mercado fechado falta ou fica em português", (code) => {
  const pages = () => [market(marked), market(marked, first), market(marked, table.id), <FmCalendarScreen key="c" s={before} set={set} focusWeek={8} />, <DeskNames key="n" s={opened} set={set} letter={opened.inbox.find((m) => m.desk)!.desk!} />].map(read);
  const ours = ["desk.later", "desk.unqueue", "desk.waiting", "desk.openWeek", "desk.strip.closes", "desk.strip.opens", "desk.strip.maybe", "fm.choice.later"] as const;
  const portuguese = ours.map((k) => t(k));
  setLocale(code);
  for (const page of pages()) expect(page).not.toMatch(/\{\w+\}|undefined|NaN|\bdesk\.|\bmesa\./);
  if (!code.startsWith("pt")) expect(ours.filter((k, i) => t(k) === portuguese[i] && code !== "es")).toEqual([]);
});
