// O balanço do campeonato na tela: quando abre, o que cada etapa mostra e a mesma história em dez idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, atChoice, atEvent, lastWithBench, onSunday, playWeek, quiet } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import Manager from "../../CareerFmShell";
import { cupStepHref, cupStepOf, CUP_STEPS, fmHref } from "../fmRoutes";
import { clubOf } from "../fmText";
import { decimal } from "../fmWeek";
import { deskWith } from "../careerDesk.testkit";
import { ManagerSave } from "../managerSave";
import { pageName } from "../pageName";
import { bestWin, biggestUpset, finalGame, mapRecord, runSteps } from "./campaignText";

vi.stubGlobal("innerWidth", 1280);
const locale = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const save = new ManagerSave({ load: () => null, save: () => "SAVED", clear: () => undefined } as never);
const desk = deskWith(null);
const at = (state: F.FmCareerState, hash: string) =>
  renderToStaticMarkup(<Manager desk={desk} s={state} set={() => undefined} tab={hash.split("/")[1]} hash={hash} save={save} saveStatus="SAVED" />);
const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const start = atEvent("ESL Pro League"),
  id = F.currentCompetitionId(start)!;
function end(won: boolean) {
  let s = start;
  for (let i = 0; i < 8 && !F.cupRunOf(s, id)?.done; i++) s = F.getDayContext(s).fixture && !F.hasPlayedThisWeek(s) ? playWeek(s, won) : quiet(advance(s));
  return s;
}
const champion = end(true), out = end(false), view = (s: F.FmCareerState) => F.getCompetitionView(s, id)!;

describe("quando ele abre", () => {
  it("no lugar da Visão Geral, uma vez; depois, pelo endereço e pela página do torneio", () => {
    const shown = (s: F.FmCareerState, hash: string) => at(s, hash).includes("arr-body");
    for (const s of [champion, out]) {
      const seen = F.seeCup(s, id);
      expect([shown(s, fmHref("hub")), shown(s, fmHref("elenco")), shown(seen, fmHref("hub")), shown(seen, cupStepHref(id))]).toEqual([true, false, false, true]);
      expect(at(seen, fmHref("torneio", id))).toContain(`href="${cupStepHref(id, "jogadores")}"`);
      expect(plain(at(s, fmHref("hub")))).toContain(t("balanco.pular"));
      expect(plain(at(seen, cupStepHref(id)))).toContain(t("balanco.fechar"));
    }
  });

  it("depois da copa de domingo abre o do sábado; a copa fica na página dela", () => {
    const sunday = onSunday(lastWithBench()), main = F.currentCompetitionId(sunday)!, entered = F.playSundayCup(sunday), cup = F.currentCompetitionId(entered)!;
    const over = F.delegateRestOfWeek(entered), name = (event: string) => td(F.getCompetitionView(over, event)!.name);
    expect(plain(at(over, fmHref("hub")))).toContain(name(main));
    expect(at(over, fmHref("hub"))).toContain("arr-body");
    expect(at(F.seeCup(over, main), fmHref("hub"))).not.toContain("arr-body");
    expect(at(over, fmHref("torneio", cup))).toContain(`href="${cupStepHref(cup, "jogadores")}"`);
    expect(plain(at(over, cupStepHref(cup)))).toContain(name(cup));
  });

  it("endereço de campeonato sem números não prende ninguém numa tela vazia", () => {
    const old = { ...champion };
    delete old.cupRuns;
    for (const hash of [cupStepHref(id), cupStepHref("nao-existe")]) expect(at(old, hash)).not.toContain("arr-body");
    expect(cupStepOf(fmHref("torneio", id))).toBeNull();
    expect(CUP_STEPS.map((x) => cupStepOf(cupStepHref(id, x)))).toEqual(CUP_STEPS.map((step) => ({ id, step })));
    expect(pageName(champion, cupStepHref(id))).toBe(t("balanco.titulo"));
  });
});

describe("as etapas", () => {
  it("a campanha traz cada série jogada, e o desfecho de quem ganhou ou caiu", () => {
    for (const s of [champion, out]) {
      const page = at(s, cupStepHref(id)), v = view(s), steps = runSteps(v, s.userClubId);
      expect(steps.length).toBe(v.matches.length);
      for (const x of steps) expect(page).toContain(`href="${fmHref("resultado", x.matchId!)}"`);
      expect(plain(page)).toContain(t("balanco.emMapas", { record: mapRecord(v).join("–") }));
    }
    const won = plain(at(champion, cupStepHref(id))), lost = plain(at(out, cupStepHref(id)));
    expect(won).toContain(t("stage.champions"));
    expect(won).toContain(clubOf(champion, bestWin(view(champion), champion.userClubId)!.clubId)!.name);
    expect(lost).not.toContain(t("stage.champions"));
    expect(lost).toContain(t("balanco.taca", { club: clubOf(out, view(out).championId!)!.name }));
  });

  it("campeonato escolhido no lugar do padrão diz o que a troca rendeu; o do padrão não diz nada", () => {
    const from = atChoice(), week = from.week + 1, { options } = F.weekEntry(from, week)!, other = options.find((o) => o.event && !o.usual)!.event!;
    const ran = (s: F.FmCareerState) => {
      const there = playWeek(quiet(advance(s)), true);
      return plain(at(there, cupStepHref(F.currentCompetitionId(there)!)));
    };
    const line = t("entry.result.event").split("{usualPrize}")[0].split(". ")[1];
    expect(ran(F.chooseEntry(from, week, other.id))).toContain(line);
    expect(ran(from)).not.toContain(line);
  });

  it("os jogadores são os que entraram em campo, do melhor para o pior", () => {
    for (const s of [champion, out]) {
      const page = plain(at(s, cupStepHref(id, "jogadores")));
      const mine = Object.entries(F.cupRunOf(s, id)!.rows).map(([p, row]) => F.cupLine(p, row)).filter((l) => l.clubId === s.userClubId);
      expect(mine.length).toBeGreaterThanOrEqual(5);
      for (const l of mine) expect(page).toContain(`${l.kills}/${l.assists}/${l.deaths}`);
    }
  });

  it("as estatísticas mostram os dez primeiros e quem é do clube, mesmo longe do topo", () => {
    for (const s of [champion, out]) {
      const page = at(s, cupStepHref(id, "numeros")), all = F.leadersOf(F.cupRunOf(s, id)!, "rating"), v = view(s);
      for (const l of all.slice(0, 10)) expect(plain(page)).toContain(`${l.nick} `);
      expect(page).toContain('data-mine="true"');
      expect(plain(page)).toContain(decimal(all[0].rating, 2));
      expect(finalGame(v)!.winnerId).toBe(v.championId);
      const upset = biggestUpset(v);
      if (upset) expect(plain(page)).toContain(t("balanco.zebra"));
    }
  });

  it("em dez idiomas, sem chave crua nem lacuna", () => {
    for (const { code: lang } of LOCALES) {
      setLocale(lang);
      for (const s of [champion, out]) for (const step of CUP_STEPS) {
        const page = plain(at(s, cupStepHref(id, step)));
        expect([lang, step, page.match(/balanco\.\w+|\{\w+\}|undefined|NaN/)?.[0]]).toEqual([lang, step, undefined]);
        expect(page).toContain(td(view(s).name));
      }
    }
  });
});
