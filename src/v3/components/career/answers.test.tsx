// As perguntas que o jogador faz, respondidas na tela em que ele as faz.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, career, pass, patch, playSeries, playWeek, quiet, rich, setPlayers, starters } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import type { BoardNote } from "../../engine/career/types";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import { findingText } from "./arrival/arrivalText";
import { SeasonBalance, WeekBalance } from "./Balance";
import BoardFinancePanel from "./BoardFinancePanel";
import { LockerRoomPanel } from "./Depth";
import TableScene from "./deal/TableScene";
import FmHltvLeaders from "./FmHltvLeaders";
import { SavedLine } from "./FmOverviewScreen";
import FmResultScreen from "./FmResultScreen";
import FmSaleDecision, { SaleTerms } from "./FmSaleDecision";
import { blockText } from "./deal/dealText";
import { noteText, opensText, signed, stopDetail, untilText } from "./fmText";
import { moneyK } from "./fmWeek";
import type { SaleDecision } from "./overview";
import PlayerFile from "./PlayerFile";
import DayOptions from "./plays/DayOptions";
import { Pressure } from "./Pressure";
import { soloDay } from "./soloDay";
import OwnOrg from "./pick/OwnOrg";
import { blankOrg } from "./pick/pickText";
import { fmWorld } from "../portal/worlds";
import StaffSchedulePanel from "./StaffSchedulePanel";
import { pledgeText } from "./story/storyText";

const noop = () => {};
vi.stubGlobal("innerWidth", 1280);
/** Só o texto que se lê: sem marcação nem escapes. */
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const text = (page: React.ReactNode) => read(renderToStaticMarkup(page));
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

describe("quanto custa tirar ele daqui?", () => {
  const s0 = career(),
    [one] = starters(s0);
  it("a ficha separa o valor de mercado da multa, e diz quando não há multa", () => {
    const tied = patch(s0, { clauses: { [one.id]: { ...F.NO_CLAUSES, releaseClauseK: 777 } } });
    for (const { code } of LOCALES) {
      setLocale(code);
      const value = `${t("roster.valorDeMercado")} ${moneyK(one.buyoutK)}`,
        [free, bound] = [s0, tied].map((s) => text(<PlayerFile s={s} set={noop} id={one.id} />));
      expect([code, free.includes(value), free.includes(`${t("mesa.lever.releaseClauseK")} ${t("roster.semMulta")}`)]).toEqual([code, true, true]);
      expect([code, bound.includes(value), bound.includes(`${t("mesa.lever.releaseClauseK")} ${moneyK(777)}`)]).toEqual([code, true, true]);
    }
  });
});

describe("posso vender um titular com o Major na porta?", () => {
  // Segunda-feira depois do corte: o clube está na lista e o mercado, aberto.
  const s0 = quiet(advance(career(), 6)),
    own = starters(s0)[1],
    open = { ...s0, majorInvites: null, diary: { ...F.getDiary(s0), cooldownUntil: {} } },
    [buyer] = F.interestedClubs(open, s0.userClubId, own, 300, 1),
    s = { ...F.openSaleOffer(open, { playerId: own.id, buyerId: buyer.id, priceK: 300 }), majorInvites: s0.majorInvites },
    d = F.pendingSale(s) as SaleDecision;
  it("a proposta espera, e o botão diz quando reabre", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const opens = opensText(s, F.ourMajorLock(s, own.id)!),
        html = renderToStaticMarkup(<FmSaleDecision s={s} set={noop} d={d} />);
      expect([code, /<button[^>]*disabled=""[^>]*>.*<\/button>/.test(html), read(html).includes(opens), read(html).includes(t("fm.reason.major"))]).toEqual([code, true, true, true]);
      expect([code, text(<SaleTerms s={s} d={d} />).includes(t("fm.offer.bodyMajor", { buyer: buyer.name, amount: moneyK(300), nick: own.nick }))]).toEqual([code, true]);
      // Na ficha, "Colocar à venda" fecha pelo mesmo motivo, com o mesmo dia.
      expect([code, text(<PlayerFile s={s0} set={noop} id={own.id} />).includes(opens)]).toEqual([code, true]);
    }
    setLocale("pt-BR");
    expect(opensText(s, F.ourMajorLock(s, own.id)!)).toBe("Reabre segunda da semana 10.");
  });
});

describe("por que a confiança caiu?", () => {
  const facts = { abs: 9, rank: 23, against: 20, wins: 7, series: 16, balanceK: 45 },
    notes: BoardNote[] = [
      { ...facts, kind: "MES", delta: -4, weighed: "POSICAO" },
      { ...facts, kind: "VERMELHO", delta: -8, balanceK: -12 },
      { ...facts, kind: "CORTE", delta: -4, abs: 6 },
      { ...facts, kind: "MES", delta: 0, abs: 5 },
    ],
    s0 = career(),
    s = { ...s0, boardroom: { ...s0.boardroom, notes } },
    page = (x: F.FmCareerState) => text(<BoardFinancePanel s={x} set={noop} />).replaceAll("\u00a0", " ");
  it("a Diretoria dá uma linha por mês, com as três partes e o que pesou, e conta os dois descontos calados", () => {
    const said = page(s);
    for (const line of [
      "Avaliação do mês: confiança −4 Semana 9. #23 no VRS, esperado #20. 7 de 16 séries vencidas. Caixa de US$ 45 mil. O que mais pesou foi a posição.",
      "Caixa no vermelho: confiança −8 Semana 9. O mês fechou com o caixa em −US$ 12 mil.",
      "Fora do Major: confiança −4 Semana 6. O corte fechou em #23, abaixo do #20 do começo do ano.",
      "Mais 1", "Avaliação do mês: confiança igual Semana 5.",
      "A próxima avaliação sai na semana 5.",
    ]) expect(said).toContain(line);
    // Primeiro mês e save antigo: sem linha, a regra e a data continuam lá.
    expect(page(s0)).toContain("A próxima avaliação sai na semana 5.");
    expect(page(s0)).not.toContain("Avaliação do mês");
  });
  it("em qualquer idioma", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const said = page(s);
      for (const line of [t("board.nota.MES", { delta: "−4" }), t("board.nota.VERMELHO", { delta: "−8" }), t("board.nota.CORTE", { delta: "−4" }), t("board.nota.MES", { delta: t("board.nota.igual") }), t("board.nota.pesou.POSICAO")]) expect([code, said.includes(line)]).toEqual([code, true]);
    }
  });
});

describe("e se eu não bater a meta do ano? e se eu bater cedo?", () => {
  const s0 = career(),
    page = (x: F.FmCareerState) => text(<BoardFinancePanel s={x} set={noop} />).replaceAll("\u00a0", " ");
  it("a Diretoria mostra antes o que falta, até quando, e quanto vale cada fim", () => {
    const said = page(s0),
      { rank } = F.yearAsk(s0),
      now = F.getUserClub(s0).vrsRank;
    expect(s0.board.expectation).toBe("Título do Major e top 3 no VRS");
    for (const line of [
      "Pedido até o fim da temporada 1", `Posição Top ${rank}. Hoje, #${now}. Cumprido.`, "Major Levantar a taça de um Major. Ainda falta.",
      `Se vier Confiança +10 e patrocínio de ${moneyK(F.yearTerms(s0, "CUMPRIU").sponsorK)} por mês.`,
      `Se vier em parte Confiança igual e patrocínio de ${moneyK(F.yearTerms(s0, "EM_PARTE").sponsorK)} por mês.`,
      `Se não vier Confiança −12 e patrocínio de ${moneyK(F.yearTerms(s0, "NAO").sponsorK)} por mês.`,
      "Antes da hora 3 semanas seguidas com tudo cumprido, até a semana 20: confiança +6 no dia e um pedido maior.",
    ].map((x) => x.replaceAll("\u00a0", " "))) expect(said).toContain(line);
  });
  it("com o pedido batido, o maior só acrescenta", () => {
    const met = { ...s0, board: { ...s0.board, expectation: "Terminar o ano no topo do VRS" }, boardroom: { ...s0.boardroom, met: { ask: s0.board.expectation, abs: 12 } } },
      said = page(met);
    expect(said).toContain("O pedido do ano veio na semana 12: Título do Major e top 3 no VRS. Este é maior e só acrescenta.");
    expect(said).toContain("Se vier Confiança +10");
    expect(said).toContain("Se não vier Confiança +4");
    expect(said).not.toContain("Antes da hora");
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const x of [s0, met]) expect([code, page(x)]).toEqual([code, expect.not.stringMatching(/board\.|undefined|NaN|\{\w+\}/)]);
    }
  });
});

describe("e se eu quiser mandar ele embora agora?", () => {
  const s0 = career("mibr"),
    all = F.getUserClub(s0).players,
    spare = all.find((p) => !p.isStarter && !p.loan)!,
    idol = starters(s0).find((p) => F.saleImpact(s0, p.id, 0)!.friends.length > 0)!,
    file = (s: F.FmCareerState, id: string) => text(<PlayerFile s={s} set={noop} id={id} />).replaceAll("\u00a0", " ");
  it("a ficha mostra o custo, a folha nova e quem sente antes do clique", () => {
    const said = file(s0, spare.id),
      pay = s0.finances.monthlyPayrollK;
    for (const line of [
      `Rescindir contrato Custa ${moneyK(18)} agora: 6 salários dele. Até o fim do contrato, ele receberia ${moneyK(51)}.`.replaceAll("\u00a0", " "),
      "O quinteto não muda.",
      `Folha por mês ${moneyK(pay)} → ${moneyK(pay - spare.salaryK)}`.replaceAll("\u00a0", " "),
      `Rescindir por ${moneyK(18)}`.replaceAll("\u00a0", " "),
    ]) expect(said).toContain(line);
    expect(said).not.toContain("Se a venda sair");
    const loud = file(s0, idol.id);
    for (const line of ["Química −6", "Torcida −8", "Sentem a saída", "ventu entra no quinteto."]) expect(loud).toContain(line);
  });
  it("avisa quando a rescisão leva o caixa ao vermelho", () => {
    const poor = { ...s0, clubs: s0.clubs.map((c) => (c.id === s0.userClubId ? { ...c, balanceK: 10 } : c)) };
    expect(file(poor, spare.id)).toContain(`O caixa vai a ${moneyK(-8)}.`.replaceAll("\u00a0", " "));
    expect(file(s0, spare.id)).not.toContain("O caixa vai a");
  });
  it("fechada, a porta diz o motivo uma vez só, em dez idiomas", () => {
    const frozen = { ...s0, boardroom: { ...s0.boardroom, ultimatum: { startedAbsWeek: 1, deadlineAbsWeek: 9, winsNeeded: 3, wins: 0 } } },
      five = { ...s0, clubs: s0.clubs.map((c) => (c.id === s0.userClubId ? { ...c, players: c.players.filter((p) => p.isStarter) } : c)) };
    for (const { code } of LOCALES) {
      setLocale(code);
      const few = t("fm.reason.noReplacement");
      expect([code, file(five, idol.id).split(few).length - 1]).toEqual([code, 1]);
      // No ultimato a venda fecha e a rescisão continua.
      expect([code, file(frozen, spare.id).includes(t("roster.rescindirPor", { cost: moneyK(18) }).replaceAll("\u00a0", " "))]).toEqual([code, true]);
    }
  });
});

describe("12 meses de contrato é até quando?", () => {
  const s0 = career(),
    [one, ...rest] = F.getUserClub(s0).players,
    // Semana 13: o mês que corre fecha na 16.
    at = (week: number, contractMonths: number) => ({ ...setPlayers(s0, (p) => ({ contractMonths: p.id === one.id ? contractMonths : 24 })), week }),
    file = (s: F.FmCareerState) => text(<PlayerFile s={s} set={noop} id={one.id} />),
    risk = (s: F.FmCareerState) => findingText(s, F.squadReport(s).risk);
  it("a ficha escreve a última semana, com a temporada quando ela cai na que vem", () => {
    expect(rest.length).toBeGreaterThan(3);
    expect([at(1, 3), at(1, 12), at(13, 6)].map((s) => /Prazo (.*?) Valor de mercado/.exec(file(s))?.[1].trim())).toEqual([
      "3 meses, até a semana 12", "12 meses, até a semana 22 da temporada 2", "6 meses, até a semana 10 da temporada 2",
    ]);
  });
  it("a análise só diz que acaba nesta temporada quando acaba", () => {
    expect([risk(at(1, 6)), risk(at(13, 6))].map(({ who, figure, note }) => [who, figure, note])).toEqual([
      [one.nick, "6 meses", "O contrato acaba nesta temporada, na semana 24"], [one.nick, "6 meses", "O contrato acaba na semana 10 da temporada 2"],
    ]);
  });
  it("na mesa, o prazo escolhido já diz até quando vale, em dez idiomas", () => {
    const s = F.openTable(quiet(at(1, 3)), one.id, "RENOVACAO"),
      [table] = F.openTables(s);
    for (const { code } of LOCALES) {
      setLocale(code);
      expect([code, text(<TableScene s={s} set={noop} id={table.id} />).includes(t("mesa.hint.monthsEnd", { until: untilText(s, F.termEnd(s, table.player.months)) }))]).toEqual([code, true]);
    }
  });
});

describe("fui campeão: o que isso me deu com a diretoria e a torcida?", () => {
  const eve = quiet(career()),
    won = playWeek(eve, true),
    [final] = won.matchHistory,
    page = (s: F.FmCareerState, id: string) => text(<FmResultScreen s={s} id={id} />),
    facts = (m: F.FmMatchRecord) => `${t("mesa.close.board")} ${signed(m.board!)} ${t("mesa.close.fans")} ${signed(m.fans!)}`;
  it("cada jogo guarda o que mudou, e a soma bate com a semana", () => {
    expect(final.place).toEqual([1, 1]);
    // Título de um grande evento: 14 de confiança e 12 de torcida, fora o que a própria vitória vale.
    expect([final.board! > 14, final.fans! > 12]).toEqual([true, true]);
    const total = (key: "board" | "fans") => won.matchHistory.reduce((sum, m) => sum + (m[key] ?? 0), 0);
    expect([total("board"), total("fans")]).toEqual([won.board.confidence - eve.board.confidence, won.hltv.fanSupport - eve.hltv.fanSupport]);
  });
  it("o resultado mostra as duas, no dia e na página do jogo antigo, em dez idiomas", () => {
    const first = won.matchHistory.at(-1)!;
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const m of [final, first]) expect([code, page(won, m.id).includes(facts(m))]).toEqual([code, true]);
    }
  });
  it("a derrota mostra a conta também, e jogo de save antigo abre sem as linhas", () => {
    const lost = playSeries(eve, false),
      [m] = lost.matchHistory;
    expect([m.board! < 0, m.fans! < 0, page(lost, m.id).includes(facts(m))]).toEqual([true, true, true]);
    const old = { ...m, board: undefined, fans: undefined },
      html = page({ ...lost, matchHistory: [old] }, m.id);
    expect(html).toContain("VRS");
    expect(html).not.toMatch(new RegExp(`${t("mesa.close.fans")}|NaN|undefined`));
  });
});

describe("se eu prometer a vaga e não cumprir, o que acontece?", () => {
  const s0 = career(),
    [one] = F.getUserClub(s0).players,
    room = (s: F.FmCareerState) => text(<LockerRoomPanel s={s} set={noop} focusId={one.id} />),
    moraleOf = (s: F.FmCareerState, id: string) => F.getUserClub(s).players.find((p) => p.id === id)!.morale;
  it("as três contas ficam ao lado do botão, e são as que o jogo cobra", () => {
    const { hope, group, promise } = F.promiseStakes(s0, one.id, "TITULAR_FIXO")!,
      { CUMPRIDA: kept, QUEBRADA: broken } = F.PROMISE_TOLL;
    for (const { code } of LOCALES) {
      setLocale(code);
      const said = room(s0),
        morale = (n: number) => t("mesa.close.morale", { value: signed(n) });
      for (const line of [
        `${t("depth.promNow")} ${morale(hope)}`,
        `${t("depth.promIfKept")} ${morale(kept.morale)} ${pledgeText("TITULAR_FIXO", one.nick, promise.weeks, promise.target)}`,
        `${t("depth.promIfBroken")} ${morale(broken.morale)} ${t("depth.promToll", { bond: signed(broken.bond), chemistry: signed(group.chemistry) })}`,
      ]) expect([code, line, said.includes(line)]).toEqual([code, line, true]);
    }
    // Quebrada, a promessa tira de cada um o que a tela disse: do resto do time, entre os dois números.
    const made = F.makePlayerPromise(s0, one.id, "TITULAR_FIXO"),
      after = F.breakWord(made, one.id, "TITULAR_FIXO", "teste"),
      lost = F.getUserClub(made).players.filter((p) => p.id !== one.id).map((p) => moraleOf(after, p.id) - p.morale);
    expect([moraleOf(made, one.id) - one.morale, moraleOf(after, one.id) - moraleOf(made, one.id), after.chemistry - made.chemistry]).toEqual([hope, broken.morale, group.chemistry]);
    expect([Math.max(...lost), Math.min(...lost)]).toEqual([group.morale, group.worst]);
  });
  it("com a promessa feita, a conta sai do botão e vira o que se deve", () => {
    const said = room(F.makePlayerPromise(s0, one.id, "TITULAR_FIXO"));
    expect([said.includes(t("depth.promIfKept")), said.includes(pledgeText("TITULAR_FIXO", one.nick, 8))]).toEqual([false, true]);
  });
  it("Prometer apagado diz por quê, e o motivo é o que o jogo usa", () => {
    const same = F.makePlayerPromise(s0, one.id, "TITULAR_FIXO"),
      two = F.makePlayerPromise(F.makePlayerPromise(s0, one.id, "AUMENTO_SALARIAL"), one.id, "SEM_BANCO");
    for (const { code } of LOCALES) {
      setLocale(code);
      expect([code, room(same).includes(t("depth.promBlock.SAME", { nick: one.nick })), room(two).includes(t("depth.promBlock.LIMIT", { nick: one.nick }))]).toEqual([code, true, true]);
    }
    for (const s of [s0, same, two]) for (const p of F.getUserClub(s).players) for (const kind of F.OPEN_PROMISES)
      expect([p.nick, kind, F.promiseBlocker(s, p.id, kind) !== null]).toEqual([p.nick, kind, F.makePlayerPromise(s, p.id, kind) === s]);
  });
  it("o aumento prometido mostra o salário a que tem de chegar", () => {
    const raised = F.makePlayerPromise(s0, one.id, "AUMENTO_SALARIAL"),
      { target } = F.activePromises(raised, one.id)[0];
    expect(target).toBeGreaterThan(one.salaryK);
    expect(room(raised)).toContain(read(`Salário de ${one.nick} em ${moneyK(target)} por mês`));
  });
});

describe("contratar o analista custa uma vez ou todo mês?", () => {
  const s0 = { ...career(), staff: [] },
    k = "ANALISTA_DEMO" as const,
    page = (s: F.FmCareerState) => text(<StaffSchedulePanel s={s} set={noop} />),
    pay = (s: F.FmCareerState) => s.staff.find((m) => m.role === k)?.salaryK ?? 0;
  it("ao contratar e ao subir de nível, a frase diz o que sai agora e o que entra na folha", () => {
    const hired = F.hireOrUpgradeStaff(s0, k),
      raised = F.hireOrUpgradeStaff(hired, k);
    for (const [now, next, action] of [[s0, hired, "demo.contratar"], [hired, raised, "demo.subirDeNivel"]] as const) {
      const cost = F.getUserClub(now).balanceK - F.getUserClub(next).balanceK;
      expect([cost > 0, pay(next) > pay(now)]).toEqual([true, true]);
      for (const { code } of LOCALES) {
        setLocale(code);
        expect([code, page(now).includes(`${t(action)} ${t("staff.custo", { cost: moneyK(cost), salary: moneyK(pay(next) - pay(now)) })}`)]).toEqual([code, true]);
      }
    }
    setLocale("pt-BR");
    expect(page(s0)).toContain("Contratar US$ 12 mil agora e mais US$ 2 mil por mês");
  });
  it("sem caixa, o botão diz quanto falta e o preço continua à vista", () => {
    expect(page(rich(s0, 5))).toContain("Faltam US$ 7 mil US$ 12 mil agora e mais US$ 2 mil por mês");
  });
});

describe("subi no ranking e o patrocínio não mudou: como entra mais dinheiro?", () => {
  it("o caixa diz quando ele muda e quanto a posição de hoje vale", () => {
    const s = career("mibr"),
      { vrsRank } = F.getUserClub(s),
      page = text(<BoardFinancePanel s={s} set={noop} />);
    expect(page).toContain(t("board.patrocinioAno", { money: moneyK(F.marketSponsorK(vrsRank)) }));
    expect(page).toContain("O patrocínio só muda na virada do ano.");
  });
  it("o dia de mídia diz antes quanto rende, e rende isso, em dez idiomas", () => {
    const media = F.setTrainingBlock(quiet(career()), 0, { kind: "MEDIA_DAY" }),
      { fans, morale } = F.MEDIA_DAY;
    for (const { code } of LOCALES) {
      setLocale(code);
      const page = text(<DayOptions s={media} set={noop} day={0} map={media.selectedMapId} />),
        paid = read(moneyK(F.mediaDayK(media)));
      expect([code, page.includes(read(t("training.mediaDay", { money: paid, fans: signed(fans), morale: signed(morale) }))), page.includes(` · ${paid}`)]).toEqual([code, true, true]);
    }
    const after = pass(media);
    expect([F.getUserClub(after).balanceK - F.getUserClub(media).balanceK, after.hltv.fanSupport - media.hltv.fanSupport]).toEqual([F.mediaDayK(media), fans]);
  });
});

describe("meu veterano perdeu nível e ninguém avisou", () => {
  // Elenco de 34 anos na última semana: a virada derruba alguém.
  const eve = { ...setPlayers(quiet(career()), () => ({ age: 34, contractMonths: 24 })), week: 26 },
    squad = F.getUserClub(eve).players,
    s = advance(eve),
    { up, down } = s.seasonReview!.levels!;
  it("o balanço do ano lista quem subiu e quem caiu, e a queda entra no registro", () => {
    expect(down.length).toBeGreaterThan(0);
    for (const p of down) {
      expect([p.from - p.to, F.getUserClub(s).players.find((x) => x.id === p.playerId)!.overall]).toEqual([1, p.to]);
      const note = F.getDiary(s).log.find((n) => n.code === "FELL" && n.refId === p.playerId)!;
      expect([noteText(s, note), note.at < F.absDay(s)]).toEqual([t("fm.note.fell", { nick: p.nick, overall: p.to }), true]);
    }
    const [one] = squad,
      review = { ...s.seasonReview!, levels: { up: [...up, { playerId: "x", nick: one.nick, from: 80, to: 82 }], down } };
    for (const { code } of LOCALES) {
      setLocale(code);
      const page = text(<SeasonBalance s={s} r={review} />);
      expect([code, page.includes(`${one.nick} 80 → 82`), down.every((p) => page.includes(`${p.nick} ${p.from} → ${p.to}`)), page.includes(t("season.downWhy", { age: 31 }))]).toEqual([code, true, true, true]);
    }
  });
  it("balanço de save antigo abre sem a lista", () => {
    const old = { ...s.seasonReview!, levels: undefined };
    expect(text(<SeasonBalance s={s} r={old} />)).not.toContain(t("season.levels"));
  });
});

describe("ganhamos tudo e a moral caiu no domingo: por quê?", () => {
  const s0 = playWeek(quiet(setPlayers(career(), () => ({ morale: 90, contractMonths: 24 }))), true),
    { now, games, routine } = F.moraleWeek(s0);
  it("o Vestiário e o balanço da semana separam os jogos da rotina, em dez idiomas", () => {
    expect([games === null, routine < 0]).toEqual([false, true]);
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const page of [text(<LockerRoomPanel s={s0} set={noop} />), text(<WeekBalance s={s0} />)]) {
        expect([code, page.includes(`${t("morale.now")} ${now} ${t("morale.games")} ${signed(games!)} ${t("morale.routine")} ${signed(routine)}`)]).toEqual([code, true]);
        expect(page).toContain(t("morale.why", { calm: 70 }));
      }
    }
  });
  it("jogo de save antigo não guardou a moral, e a tela abre", () => {
    const old = { ...s0, matchHistory: s0.matchHistory.map((m) => ({ ...m, morale: undefined })) };
    expect(F.moraleWeek(old).games).toBe(0);
  });
});

describe("para que serve este número?", () => {
  const s = career();
  it("torcida, pressão, ultimato e VRS dizem o que fazem, em dez idiomas", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const board = text(<BoardFinancePanel s={s} set={noop} />);
      expect([code, text(<Pressure s={s} />).includes(t("press.torcidaServe", { money: moneyK(F.fanRevenueK(s)) }))]).toEqual([code, true]);
      expect([code, board.includes(t("board.pressaoServe", { limit: 65, now: signed(F.orgMoraleShift(s)) })), board.includes(t("board.ultimatoLimite", { limit: 18 }))]).toEqual([code, true, true]);
      expect([code, text(<FmHltvLeaders world={fmWorld(s, noop)} />).includes(t("fm.overview.follows"))]).toEqual([code, true]);
    }
  });
  it("a pressão alta diz quanto de moral ela tira", () => {
    const hot = { ...s, board: { ...s.board, confidence: 0 } };
    expect(F.orgMoraleShift(hot)).toBeLessThan(0);
    expect(text(<BoardFinancePanel s={hot} set={noop} />)).toContain(`Hoje: ${signed(F.orgMoraleShift(hot))}.`);
  });
});

describe("salvou? posso fechar a aba?", () => {
  it("sem conta, a Visão Geral diz onde a carreira está", () => {
    expect(text(<SavedLine />)).toContain("Carreira salva neste navegador.");
  });
});

describe("quando o emprestado volta, e dá para comprar?", () => {
  const s0 = career(),
    lender = s0.clubs.find((c) => c.id !== s0.userClubId && c.players.length > 5)!,
    p = lender.players[5],
    loan = { ownerClubId: lender.id, weeksLeft: 3 },
    s = {
      ...s0,
      clubs: s0.clubs.map((c) => c.id === s0.userClubId ? { ...c, players: [...c.players.slice(0, 6), { ...p, isStarter: false, clubId: c.id, loan }] }
        : c.id === lender.id ? { ...c, players: c.players.filter((x) => x.id !== p.id) } : c),
    };
  it("a ficha e a mesa dizem a semana, e a ficha diz onde comprar", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const until = untilText(s, 3),
        page = text(<PlayerFile s={s} set={noop} id={p.id} />);
      expect([code, page.includes(until), page.includes(t("roster.emprestadoVolta", { club: lender.name })), page.includes(t("roster.funcaoFixa"))]).toEqual([code, true, true, true]);
      expect(blockText(s, "EMPRESTADO", p.id)).toBe(t("mesa.block.EMPRESTADO", { until }));
    }
  });
});

describe("perguntas de uma frase", () => {
  it("quem cai na estreia lê que caiu", () => {
    const s = playWeek(quiet(career()), false),
      out = F.weekCampaigns(s).some((c) => c.place && !c.wins);
    expect(out).toBe(true);
    expect(stopDetail(s, { kind: "DECISION", ref: { kind: "WEEK", sourceId: s.matchHistory[0].id } } as never)).toBe(t("week.detailOut"));
  });
  it("criar a organização avisa que o nome fica", () => {
    expect(text(<OwnOrg s={null} org={blankOrg} onChange={noop} onCreate={noop} id="f" />)).toContain(t("career.org.fixed"));
  });
});

describe("posso emprestar um jovem, priorizar ou treinar um só?", () => {
  const s0 = quiet(rich(career(), 9_000)),
    [kid] = s0.academy,
    [own] = starters(s0);
  it("a ficha da base oferece os dois caminhos, com o que cada um faz, em dez idiomas", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const page = text(<PlayerFile s={s0} set={noop} id={kid.id} />);
      expect([code, page.includes(t("grow.focus")), page.includes(t("deals.emprestar")), page.includes(t("grow.loan"))]).toEqual([code, true, true, true]);
    }
  });
  it("quem está na prioridade não é emprestado, e quem saiu não recebe prioridade", () => {
    const busy = F.giveScoutOrder(s0, { do: "FOCUS", prospectId: kid.id }),
      away = F.loanAcademyProspect(s0, kid.id, F.loanDestinations(s0, kid.id)[0].id, 8);
    expect(text(<PlayerFile s={busy} set={noop} id={kid.id} />)).not.toContain(t("deals.emprestar"));
    expect(text(<PlayerFile s={away} set={noop} id={kid.id} />)).toContain(t("deals.chamarDeVolta"));
    expect(text(<PlayerFile s={away} set={noop} id={kid.id} />)).not.toContain(t("grow.focus"));
  });
  it("o treino individual usa o dia de mira, e não toma o dia de outro", () => {
    const first = soloDay(s0, own.id)!;
    expect(first.block.kind).toBe("AIM_DM");
    const next = F.setTrainingBlock(s0, first.day, { ...first.block, playerId: own.id }),
      other = starters(s0)[1];
    expect(soloDay(next, own.id)!.day).toBe(first.day);
    expect(soloDay(next, other.id)?.day).not.toBe(first.day);
    expect(text(<PlayerFile s={s0} set={noop} id={own.id} />)).toContain("Treino individual: ");
  });
});
