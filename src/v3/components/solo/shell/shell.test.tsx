// A casca do Road to Pro: o menu, a régua da semana, o comando principal e o que o placar mexe.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as S from "../../../engine/solo/soloCareer";
import { getLocale, setLocale } from "../../../i18n";
import Solo from "../../SoloCareerShell";
import { ORDER } from "../../motion/order";
import { weekBeat } from "../weekBeat";
import { soloDays } from "./soloDays";
import { pageOf, SOLO_PAGES } from "./soloPages";
import { resultRows } from "./stakes";

const born = S.createSoloCareer({ nick: "kaue", age: 17, nationality: "BR", city: "Curitiba", archetype: "AGRO_ENTRY", role: "ENTRY", seed: 7 });
/** Titular, numa semana sem ninguém pedindo resposta. */
const training: S.SoloCareerState = {
  ...born, week: 5, wealth: 14_500, contract: { clubId: "pain", rolePromise: "TITULAR", salaryK: 7, monthsLeft: 14 }, coachTrust: 66, chemistry: 50, mediaHype: 40,
  player: { ...born.player, fatigue: 48, morale: 62 },
};
const asked: S.SoloCareerState = { ...training, week: 4 },
  ready = S.runSoloWeek(training, ["DM_AIM", "ESTUDO_DEMO"]),
  live: S.SoloCareerState = { ...ready, liveMatch: S.createSoloMatch(ready, "de_mirage") };
const offered: S.SoloCareerState = (() => {
  let s = born;
  while (!s.offers.length) s = S.advanceSoloWeek(S.runSoloWeek(s, S.suggestSoloRoutine(s)));
  return s;
})();
const html = (s: S.SoloCareerState, tab = "hub") => renderToStaticMarkup(<Solo s={s} set={() => {}} nick="kaue" tab={tab} sub="" controls={<i data-tools />} profile={<i data-pill />} account={<i data-door />} />),
  bar = (s: S.SoloCareerState, tab?: string) => html(s, tab).split('role="banner"')[1].split("<main")[0],
  command = (s: S.SoloCareerState, tab?: string) => bar(s, tab).match(/<button class="fm-continue" data-command="(\w+)"[^>]*><span>([^<]*)/)?.slice(1),
  days = (s: S.SoloCareerState) => {
    const { beat, ask } = weekBeat(s);
    return soloDays(s, beat, ask);
  };

const locale = getLocale();
beforeAll(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

describe("menu do Road to Pro", () => {
  it("leva a todas as páginas, na ordem em que a troca de tela anda, e marca a que está aberta", () => {
    const side = html(training, "radar").split("<aside")[1].split("</aside>")[0],
      links = [...side.matchAll(/class="fm-nav-link" href="#solo\/([a-z0-9]+)[^"]*"/g)].map((m) => m[1]);
    // O portal sai no menu como draft5; por dentro a página dele continua hltv.
    expect(links).toEqual(SOLO_PAGES.map((p) => (p === "hltv" ? "draft5" : p)));
    expect(ORDER.solo).toEqual(SOLO_PAGES);
    expect([...side.matchAll(/href="#solo\/([a-z0-9]+)[^"]*" aria-current="page"/g)].map((m) => m[1])).toEqual(["radar"]);
    for (const part of ["data-tools", "data-pill", "data-door", 'href="#hub"', 'href="#draft5/noticias"']) expect(side).toContain(part);
  });

  it("cada página abre no endereço dela, e o que não existe cai na semana", () => {
    for (const page of SOLO_PAGES) expect(html(training, page), page).toContain(`data-page="${page}"`);
    expect(pageOf("nada")).toBe("hub");
    expect(html(training, "partida")).toContain('data-page="hub"');
  });

  it("proposta na mesa aparece no número do radar", () => {
    expect(html(offered)).toMatch(new RegExp(`href="#solo/radar"[^>]*aria-label="Radar, ${offered.offers.length} esperando você"`));
  });
});

describe("régua da semana", () => {
  it("segue o que o atleta fez: treino, jogo e a virada", () => {
    const at = (s: S.SoloCareerState) => days(s).days.map((d) => d.state);
    expect(days(training).now).toBe(0);
    expect(days(S.chooseSoloAction(training, "DM_AIM"))).toMatchObject({ now: 1 });
    expect(at(S.chooseSoloAction(training, "DM_AIM")).slice(0, 2)).toEqual(["done", "now"]);
    expect(days(ready).now).toBe(5);
    expect(at(ready).slice(0, 2)).toEqual(["done", "done"]);
    expect(days(live).now).toBe(5);
    const played = S.simulateSoloMatch(ready);
    expect(days(played).now).toBe(6);
    expect(at(played)[5]).toBe("done");
  });

  it("a pergunta aberta põe a marca no dia dela, e a resposta o fecha", () => {
    expect(days(asked).now).toBe(3);
    const interview = asked.hltv.interviews.find((i) => i.status === "ABERTA")!,
      after = S.answerSoloInterview(asked, interview.id, interview.options[0].id);
    expect(days(after).days[3].state).toBe("done");
  });

  it("conversa no vestiário conta só na semana dela, e sem clube não há vestiário", () => {
    const life = (talkedAbsWeek: number) => ({ ...training, life: { scene: null, pacts: [], bonds: {}, notes: [], seen: {}, talkedAbsWeek } });
    expect(days(life(S.soloAbsWeek(training))).days[2].state).toBe("done");
    expect(days(life(S.soloAbsWeek(training) - 1)).days[2].state).toBe("left");
    expect(days({ ...training, contract: null }).days[2].state).toBe("none");
  });

  it("diz em voz alta o dia, o que é e em que pé está", () => {
    const page = bar(ready);
    expect(page).toContain('aria-label="segunda: Treino, feito"');
    expect(page).toMatch(/aria-label="sábado: Jogo[^"]*, agora"/);
    expect([...page.matchAll(/aria-current="step"/g)]).toHaveLength(1);
  });
});

describe("comando principal", () => {
  it("é o mesmo passo em qualquer página", () => {
    for (const page of SOLO_PAGES) {
      expect(command(training, page), page).toEqual(["COACH", "Fazer o que o coach pede"]);
      expect(command(ready, page), page).toEqual(["PLAY", "Jogar"]);
      expect(command(live, page), page).toEqual(["RESUME", "Retomar partida"]);
      expect(command(S.simulateSoloMatch(ready), page), page).toEqual(["ADVANCE", "Avançar semana"]);
    }
  });

  it("com pergunta aberta, na semana a resposta é a escolha e aqui só cabe adiar; fora dela, leva até ela", () => {
    expect(command(asked)).toBeUndefined();
    expect(bar(asked)).toContain("Deixar para depois");
    expect(command(asked, "dinheiro")).toEqual(["GO", "Responder"]);
  });

  it("proposta nova leva ao radar, e no radar o caminho é de volta à semana", () => {
    expect(command(offered)).toEqual(["OFFER", "Ver a proposta"]);
    expect(command(offered, "radar")).toEqual(["GO", "Voltar à semana"]);
  });
});

describe("ganhou e perdeu, antes do jogo", () => {
  it("o que a tela promete é o que o recibo cobra", () => {
    const seen = new Set<string>();
    let s = ready;
    for (let i = 0; i < 40; i++) {
      const fixture = S.getSoloFixture(s);
      if (fixture && !S.hasPlayedSoloWeek(s)) {
        const after = S.simulateSoloMatch(s),
          won = after.history[0].result === "V",
          causes = after.receipts!.find((r) => r.kind === "PARTIDA")!.causes!,
          by = (key: string, gauge: string) => causes.find((c) => c.key === key)?.rows.filter((r) => r.gauge === gauge).reduce((n, r) => n + r.to - (r.from ?? 0), 0) ?? 0;
        for (const r of resultRows(s, fixture, won)) {
          const told = r.to - r.from!,
            paid = by(r.gauge === "DINHEIRO" ? "PREMIACAO" : won ? "VITORIA" : "DERROTA", r.gauge);
          expect(Math.abs(told - paid), `${r.gauge} ${told} ${paid}`).toBeLessThanOrEqual(1);
          seen.add(`${won}-${r.gauge}`);
        }
        s = after;
      }
      s = S.advanceSoloWeek(s);
      s = { ...s, coachTrust: 66, chemistry: 50, mediaHype: 40, player: { ...s.player, morale: 62 } };
    }
    for (const key of ["true-MORAL", "false-MORAL", "true-COACH", "false-COACH", "true-DINHEIRO"]) expect(seen).toContain(key);
  });
});
