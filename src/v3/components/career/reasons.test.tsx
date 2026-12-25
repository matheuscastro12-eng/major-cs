// O porquê na tela: botão que não funciona hoje diz a razão, e o que custa caro mostra a conta antes do clique.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { career, patch, pass, quiet, rich, setPlayers, stage, starters } from "../../engine/career/depth/testKit";
import { openCalendarStops } from "../../engine/career/decisions";
import { leakComms } from "../../engine/career/depthMechanics";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import BoardFinancePanel from "./BoardFinancePanel";
import { Deals } from "./Deals";
import DemoRoomPanel from "./DemoRoomPanel";
import FmDecisionFocus from "./FmDecisionFocus";
import { atStop, fmHref, itemMissing, parseFmHash, stopHref } from "./fmRoutes";
import { decimal, mapName, moneyK, weekOf } from "./fmWeek";
import Dossier from "./market/Dossier";
import PlayerFile from "./PlayerFile";
import RestWord from "./RestWord";
import DayOptions from "./plays/DayOptions";
import WeekStrip from "./plays/WeekStrip";
import StaffSchedulePanel from "./StaffSchedulePanel";
import StoryReader from "./story/StoryReader";

const noop = () => {};
vi.stubGlobal("innerWidth", 1280);
/** Só o texto que se lê: sem marcação nem escapes. */
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

describe("o botão diz o que rende", () => {
  const s0 = career(),
    { id, nick } = starters(s0)[0],
    target = s0.freeAgents[0],
    sworn = F.setTrainingBlock(F.makePlayerPromise(s0, id, "TREINO_INDIVIDUAL"), 1, { kind: "AIM_DM", playerId: id }),
    [duty] = F.sessionDuties(sworn),
    // A chance da semana com a sessão individual e com o mesmo treino para o time todo.
    chance = (solo: boolean) => `${decimal(F.growthOdds(sworn, starters(sworn)[0], F.weekBlocks(sworn).map(({ block }) => (solo ? block : { ...block, playerId: undefined }))).chance * 100, 0)}%`,
    trial = F.startPlayerTrial(s0, target.id),
    vices = F.analyzeDemo(s0, "PROPRIO");

  it("em dez idiomas: treino individual, teste, vício e empréstimo da base", () => {
    const [vice] = F.getRevealedVices(vices, "PROPRIO");
    for (const { code } of LOCALES) {
      setLocale(code);
      const pages: [string, React.ReactNode][] = [
        [t("training.focusShare", { nick, odds: chance(true), without: chance(false), others: decimal(F.FOCUS_SHARE.others, 1) }), <DayOptions s={sworn} set={noop} day={1} map={sworn.selectedMapId} />],
        [t("training.wordSessions", { nick, have: 0, need: duty.promise.target, week: weekOf(duty.promise.deadlineAbsWeek), booked: duty.booked }), <WeekStrip s={sworn} set={noop} map={sworn.selectedMapId} />],
        [t("mkt.trialOn", { week: weekOf(F.absWeek(s0) + F.TRIAL_WEEKS) }), <Dossier s={trial} set={noop} player={target} club={null} />],
        [t(vice.mapId ? "demo.fixMap" : "demo.fixAll", { gain: F.fixGain(vices, vice), map: vice.mapId ? mapName(vice.mapId) : "", fatigue: F.FIX_FATIGUE }), <DemoRoomPanel s={vices} set={noop} />],
        [t("deals.loanOdds"), <Deals s={s0} set={noop} />],
      ];
      for (const [text, page] of pages) {
        const html = read(renderToStaticMarkup(page));
        expect([code, text, html.includes(text), /\{\w+\}|undefined|NaN/.test(html)]).toEqual([code, text, true, false]);
      }
    }
  });
});

describe("a aposta", () => {
  it("diz o que acontece se der certo e se der errado, com os números do final", () => {
    const s0 = career(),
      s = stage(s0, "CRISE", "ABRE", starters(s0)[0].id),
      mail = s.inbox.find((m) => m.story?.arcId === "arco")!,
      { fates } = F.storyOptions(s, mail).find((o) => o.id === "SOZINHOS")!;
    expect([fates!.good, fates!.bad]).toMatchObject([[{ do: "FIELD", pp: 2, weeks: 3 }], [{ do: "FIELD", pp: -1.5, weeks: 3 }]]);
    const page = read(renderToStaticMarkup(<StoryReader s={s} set={noop} m={mail} letter={mail.story!} top={null} foot={null} />));
    expect(page).toContain("Se der errado: Vestiário rachado: −1,5 pts por round, 3 semanas");
    expect(page).toContain("Se der certo: Vestiário fechado: +2,0 pts por round, 3 semanas");
  });
});

describe("colocar à venda", () => {
  const s0 = career("mibr"),
    [one, two] = starters(s0),
    // Assinou livre nesta semana, e ainda não jogou.
    s = patch(s0, { ties: { [one.id]: { paidK: 0, absWeek: F.absWeek(s0), series: 0 } } });
  const sheet = (x: F.FmCareerState, id: string) => renderToStaticMarkup(<PlayerFile s={x} set={noop} id={id} />);
  const button = () => `<button disabled="">${t("roster.vitrine")}</button>`;

  it("quem veio sem custo mostra o botão apagado, com a razão", () => {
    const page = sheet(s, one.id);
    expect(page).toContain(button());
    expect(page).toContain(t("roster.vitrineSemValor", { weeks: F.RESALE_LOCK }));
    const other = sheet(s, two.id);
    expect(other).not.toContain(button());
    expect(other).toContain(`<summary>${t("roster.vitrine")}</summary>`);
  });

  it("com o mercado fechado, a razão é a diretoria", () => {
    const page = sheet({ ...s, boardroom: { ...s.boardroom, ultimatum: { startedAbsWeek: 1 } } } as F.FmCareerState, two.id);
    expect(page).toContain(button());
    expect(page).toContain(t("fm.reason.frozen"));
  });
});

describe("a comissão", () => {
  it("cargo vago mostra zero sem sinal, e o que o primeiro nível dá", () => {
    const html = read(renderToStaticMarkup(<StaffSchedulePanel s={{ ...career(), staff: [] }} set={noop} />));
    expect(html).toContain(`${t("staff.meter.PSICOLOGO")}: 0 → −`);
    expect(html).toContain(`${t("staff.meter.ANALISTA_DEMO")}: 0 → +`);
  });
});

describe("demitir", () => {
  it("mostra a rescisão e o alívio na folha, e avisa quando o caixa vai ao vermelho", () => {
    const s = F.hireOrUpgradeStaff(career(), "ANALISTA_DEMO"),
      { salaryK } = s.staff.find((m) => m.role === "ANALISTA_DEMO")!,
      cost = F.staffSeveranceK(s, "ANALISTA_DEMO"),
      page = (balanceK: number) => read(renderToStaticMarkup(<StaffSchedulePanel s={rich(s, balanceK)} set={noop} />)),
      bill = t("staff.demitirCusto", { cost: moneyK(cost), salary: moneyK(salaryK) }),
      debt = t("staff.demitirVermelho", { balance: moneyK(-0.5), value: F.DEBT_MONTH });
    expect(page(cost)).toContain(bill);
    expect(page(cost)).not.toContain(debt);
    expect(page(cost - 0.5)).toContain(debt);
    // O que a frase diz é o que a conta faz.
    const fired = F.fireStaffMember(rich(s, cost - 0.5), "ANALISTA_DEMO");
    expect(F.getUserClub(fired).balanceK).toBe(-0.5);
    expect(F.computeOrgPressure(fired)).toBeGreaterThan(F.computeOrgPressure(rich(s, cost)));
  });
});

describe("a folga prometida", () => {
  const asked = (() => {
    const s0 = career();
    const s = stage(s0, "CORPO", "ABRE", starters(s0)[0].id);
    return quiet(F.answerInboxMessage(s, s.inbox.find((m) => m.story?.arcId === "arco")!.id, "DOSA"));
  })();
  const [promise] = F.getDepth(asked).promises,
    week = weekOf(promise.deadlineAbsWeek),
    nick = promise.playerNick;
  let monday = asked;
  for (let i = 0; i < 9 && F.absWeek(monday) === promise.madeAbsWeek; i++) monday = pass(monday);
  const stop = F.getAdvanceStops(monday).find((x) => x.kind === "REST")!;
  const word = (s: F.FmCareerState) => read(renderToStaticMarkup(<RestWord s={s} />));
  const focus = () => read(renderToStaticMarkup(<FmDecisionFocus s={monday} set={noop} stops={[stop]} stop={stop} halted />));

  it("a agenda conta as folgas, e a conta anda com o que a pessoa muda", () => {
    expect(word(career())).toBe("");
    expect(word(asked)).toContain(t("training.wordNext", { nick, need: 2, week, have: 1 }));
    expect(word(monday)).toContain(t("training.word", { nick, need: 2, week, have: 1 }));
    expect(word(monday)).toContain(t("training.wordShort"));
    const fixed = F.setTrainingBlock(monday, 0, { kind: "DESCANSO" });
    expect(word(fixed)).toContain(t("training.word", { nick, need: 2, week, have: 2 }));
    expect(word(fixed)).not.toContain(t("training.wordShort"));
    const agenda = renderToStaticMarkup(<WeekStrip s={monday} set={noop} map={monday.selectedMapId} />);
    expect([read(agenda).includes(word(monday).trim()), agenda.match(/data-owed="true"/g)?.length]).toEqual([true, 1]);
  });

  it("a parada abre na agenda e diz o que cada saída custa", () => {
    const href = stopHref(monday, stop);
    expect([href, itemMissing(monday, parseFmHash(href)), atStop(monday, stop, href)]).toEqual([fmHref("staff", "folga"), false, true]);
    for (const { code } of LOCALES) {
      setLocale(code);
      const page = focus();
      for (const text of [
        t("fm.event.rest", { nick }), t("fm.detail.rest", { need: 2, week, have: 1 }), t("fm.choice.restDays", { days: t("fm.day.full.thu") }), t("fm.choice.trainAnyway"),
        t("fm.choice.trainAnywayNote", { nick, morale: "−18", bond: "−24" }),
      ]) expect([code, page.includes(text), /\{\w+\}|undefined/.test(page)]).toEqual([code, true, false]);
    }
    expect([F.PROMISE_TOLL.QUEBRADA.morale, F.PROMISE_TOLL.QUEBRADA.bond]).toEqual([-18, -24]);
  });

  it("no fim de semana, a resposta diz que não custa treino", () => {
    const s0 = career(),
      s = stage(s0, "CRISE", "ABRE", starters(s0)[0].id, starters(s0)[1].id),
      sunday = { ...s, diary: { ...F.getDiary(s), day: 6 as const } },
      letter = (x: F.FmCareerState) => x.inbox.find((m) => m.story?.arcId === "arco")!;
    expect(F.storyOptions(sunday, letter(sunday)).find((o) => o.id === "FOLGA")!.choice.deeds).toContainEqual({ do: "REST", days: 0 });
    expect(F.getWeeklySchedule(F.answerInboxMessage(sunday, letter(sunday).id, "FOLGA"))).toEqual(F.getWeeklySchedule(sunday));
  });
});

describe("contrato no fim", () => {
  it("quem já foi embora não se renova: a parada diz isso, quem entra e onde procurar outro", () => {
    const s0 = career(),
      [who] = starters(s0),
      sunday: F.FmCareerState = { ...s0, week: 4, diary: { ...F.getDiary(s0), day: 6, events: [{ id: "c", ref: { kind: "CONTRACT", playerId: who.id }, openedDay: 27, dueDay: 27, status: "OPEN" }] } },
      sub = F.saleImpact(s0, who.id, 0)!.replacement!.nick,
      page = (contractMonths: number) => {
        const s = setPlayers(sunday, (p) => (p.id === who.id ? { contractMonths } : {})),
          stops = F.getAdvanceStops(s);
        return read(renderToStaticMarkup(<FmDecisionFocus s={s} set={noop} stops={stops} stop={stops[0]} halted />));
      };
    for (const { code } of LOCALES) {
      setLocale(code);
      const has = (html: string) => [t("fm.detail.contract"), t("fm.detail.contractLeft"), t("fm.detail.contractSub", { nick: sub }), t("ut.squad.market"), t("fm.choice.letGo")].map((x) => html.includes(x));
      expect([code, has(page(0)), has(page(1))]).toEqual([code, [false, true, true, true, true], [true, false, true, true, true]]);
    }
  });
});

describe("áudio vazado", () => {
  it("seguir sem responder não é o botão da página: a cor fica com as respostas, e o prazo diz o que se perde", () => {
    const leaked = leakComms(career(), "partida", "TENSAO"),
      s = openCalendarStops({ ...leaked, diary: { ...F.getDiary(leaked), day: 0 } }),
      [audio] = s.comms,
      stop = F.getAdvanceStops(s).find((x) => x.kind === "COMMS")!,
      bar = renderToStaticMarkup(<FmDecisionFocus s={s} set={noop} stops={[stop]} stop={stop} halted />),
      page = renderToStaticMarkup(<DemoRoomPanel s={s} set={noop} focusId={audio.id} />);
    expect(bar.match(/<button[^>]*>/g)).toEqual([expect.stringContaining("data-way-out")]);
    expect(page).toMatch(/data-decide="true"[\s\S]*class="choices"/);
    for (const { label } of audio.choices) expect(page).toContain(label);
    expect(read(page)).toContain("a química cai: −3");
  });
});

describe("meta de rating guardada com ponto", () => {
  it("abre com o número no formato do idioma, e o save em dia volta como veio", () => {
    const s = career(),
      goals = s.boardroom.goals.map((g, i) => (i ? g : { ...g, kind: "RATING_MEDIO" as const, target: 1.08, label: "Manter o rating médio do time em 1.08 ou mais" })),
      old = { ...s, boardroom: { ...s.boardroom, goals } };
    const opened = F.migrateFmCareer(old);
    const page = () => read(renderToStaticMarkup(<BoardFinancePanel s={opened} set={() => undefined} />));
    expect(page()).toContain("em 1,08 ou mais");
    setLocale("en");
    expect(page()).toContain("1.08");
    expect(page()).not.toContain("Manter");
    expect(opened.boardroom.goals.slice(1)).toEqual(goals.slice(1));
    expect(F.migrateFmCareer(opened)).toBe(opened);
    expect(patch(opened, {}).boardroom).toBe(opened.boardroom);
  });
});
