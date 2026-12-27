// A semana do Solo na tela: uma coisa por vez, um botão principal, e o número do botão é o que a chance anda.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClubById } from "../../data/realTeams";
import * as S from "../../engine/solo/soloCareer";
import { formatNumber, getLocale, LOCALES, setLocale } from "../../i18n";
import Solo from "../SoloCareerShell";
import { SoloRoutine } from "./SoloPick";
import { arenaText, nextPoint, signedPoints } from "./soloText";
import { weekBeat, weekSteps } from "./weekBeat";

const base = S.createSoloCareer({ nick: "kaue", age: 17, nationality: "BR", city: "Curitiba", archetype: "AGRO_ENTRY", role: "ENTRY", seed: 7 });
/** Semana de coletiva. */
const week: S.SoloCareerState = {
  ...base, week: 4, wealth: 14_500, contract: { clubId: "pain", rolePromise: "TITULAR", salaryK: 7, monthsLeft: 14 }, coachTrust: 66,
  player: { ...base.player, fatigue: 48, morale: 62 },
};
/** A seguinte, sem ninguém pedindo resposta: abre no treino. */
const training: S.SoloCareerState = { ...week, week: 5 };
const bench: S.SoloCareerState = { ...training, contract: { ...week.contract!, rolePromise: "RESERVA" }, coachTrust: 20 };
/** O calendário para e não há jogo, numa semana sem ninguém pedindo resposta. */
const off: S.SoloCareerState = Array.from({ length: 52 }, (_, i) => ({ ...training, week: i + 1 })).find((s) => s.week % 2 && !S.getSoloFixture(s))!;
const offered: S.SoloCareerState = (() => {
  let s = base;
  while (!s.offers.length) s = S.advanceSoloWeek(S.runSoloWeek(s, S.suggestSoloRoutine(s)));
  return s;
})();
const html = (s: S.SoloCareerState, tab = "hub") => renderToStaticMarkup(<Solo s={s} set={() => {}} nick="kaue" tab={tab} sub="" />),
  text = (s: S.SoloCareerState, tab?: string) => html(s, tab).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
  count = (page: string, words: string) => page.split(words).length - 1;
const ACTIONS = Object.keys(S.SOLO_ACTIONS) as S.SoloAction[],
  TABS = ["hub", "celular", "atleta", "evolucao", "dinheiro", "vestiario", "radar", "jornada", "trofeus"];

const locale = getLocale();
beforeAll(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

describe("semana do Solo na tela", () => {
  it("cada ação e cada compra mostra os pontos que a conta usa", () => {
    const page = text(training),
      shop = text(training, "dinheiro");
    for (const action of ACTIONS) {
      const points = S.soloActionPoints(training, action);
      expect(points, action).not.toBe(0);
      expect(page).toContain(`${S.SOLO_ACTIONS[action].label} ${signedPoints(points)} pts`);
      // O que o botão promete é o que a chance anda.
      expect(100 * (S.getSoloChance(S.chooseSoloAction(training, action))!.chance - S.getSoloChance(training)!.chance)).toBeCloseTo(points, 0);
    }
    for (const id of ["FISIO", "EQUIPAMENTO"] as const) expect(shop).toContain(`${S.SOLO_BUYS[id].label} ${signedPoints(S.previewSoloBuy(training, id).points)} pts`);
  });

  it("depois do jogo, o resultado cita o treino da semana e quanto ele pesou, na volta e na semana seguinte", () => {
    const worked = S.runSoloWeek(training, ["DM_AIM", "ESTUDO_DEMO"]),
      aim = S.getSoloChance(worked)!.parts.find((p) => p.key === "MIRA")!.points;
    for (const page of [text(S.simulateSoloMatch(worked)), text(S.advanceSoloWeek(worked))]) {
      expect(page).toContain("Você entrou em campo com");
      expect(page).toContain(`${signedPoints(aim)} ${S.SOLO_ACTIONS.DM_AIM.label}`);
      expect(page).toContain(S.SOLO_ACTIONS.ESTUDO_DEMO.label);
    }
  });

  it("depois do jogo, o escudo é o de quem ele enfrentou, e não o do próximo sorteio", () => {
    let s = S.runSoloWeek(training, ["DM_AIM", "ESTUDO_DEMO"]),
      moved = 0;
    for (let i = 0; i < 12; i++) {
      const played = S.getSoloFixture(s) ? S.simulateSoloMatch(s) : s,
        { fixture } = played.history[0];
      if (played !== s) {
        const head = html(played).split('class="solo-now"')[0].split('class="solo-head"')[1];
        expect(head.match(/class="crest"[^>]*(?:alt|aria-label)="([^"]+)"/)?.[1]).toBe(getClubById(fixture.opponentId)?.tag);
        expect(head).toContain(fixture.opponentName);
        moved += +(S.getSoloFixture(played)?.opponentId !== fixture.opponentId);
      }
      s = S.advanceSoloWeek(played);
    }
    // Sem nenhuma semana em que o sorteio muda, o teste não provaria nada.
    expect(moved).toBeGreaterThan(0);
  });

  it("arena cheia: o topo diz quanto a torcida soma para quem é do país e quanto tira de quem vem de fora", () => {
    const full = S.STAGE_PRESSURE.MAXIMA,
      at = (nationality: string, perks: S.SoloPerkId[] = [], pressure: S.SoloFixture["pressure"] = "MAXIMA") => arenaText({ nationality, perks }, { venue: "rio", pressure });
    expect(at("BR")).toBe(`Em casa: a torcida soma ${formatNumber(full / 2)} no acerto de cada momento`);
    expect(at("SE")).toBe(`Arena cheia: ela tira ${full} do acerto de cada momento`);
    expect(at("SE", ["PULSO_PALCO"])).toBe(`Arena cheia: ela soma ${formatNumber(full / 2)} no acerto de cada momento`);
    // Sem arena cheia, o topo continua com o palpite da torcida.
    expect(at("BR", [], "MEDIA")).toBeNull();
  });

  it("a imprensa pergunta e a resposta sai ali mesmo, com o que cada uma mexe", () => {
    const asked = week.hltv.interviews.find((i) => i.status === "ABERTA")!,
      page = text(week);
    expect(asked.options.length).toBeGreaterThan(1);
    for (const o of asked.options) expect(page).toContain(o.quote);
    const after = S.answerSoloInterview(week, asked.id, asked.options[0].id);
    expect(after.receipts![0]).toMatchObject({ kind: "ENTREVISTA" });
    expect(text(after)).not.toContain(asked.options[1].quote);
  });

  it("um botão principal por vez; no momento, a escolha é a própria resposta", () => {
    const main = (s: S.SoloCareerState) => [...html(s).matchAll(/<button class="fm-continue" data-command[^>]*><span>([^<]*)</g)].map((m) => m[1]),
      ready = S.runSoloWeek(training, ["DM_AIM", "ESTUDO_DEMO"]);
    expect(main(week)).toEqual([]);
    expect(main(training)).toEqual(["Fazer o que o coach pede"]);
    expect(main({ ...training, contract: null })).toEqual(["Fazer o treino sugerido"]);
    expect(main(ready)).toEqual(["Jogar"]);
    expect(main({ ...ready, liveMatch: S.createSoloMatch(ready, "de_mirage") })).toEqual(["Retomar partida"]);
    expect(main(S.simulateSoloMatch(ready))).toEqual(["Avançar semana"]);
    expect(main(S.runSoloWeek(off, ["DM_AIM", "ESTUDO_DEMO"]))).toEqual(["Avançar semana"]);
    expect(main(offered)).toEqual(["Ver a proposta"]);
  });

  it("deixar para depois leva ao treino, a lista traz de volta, e a resposta dada segura a cena", () => {
    const { ask } = weekBeat(week);
    expect(ask).toMatchObject({ kind: "ENTREVISTA" });
    expect(weekBeat(week, { later: [ask!.id] })).toEqual({ beat: "ROUTINE", ask: null });
    expect(weekBeat(week, { later: [ask!.id], opened: ask!.id })).toEqual({ beat: "ASK", ask });
    expect(weekBeat(week, { told: true, opened: ask!.id })).toEqual({ beat: "TOLD", ask: null });
    // Save que jogou com sessão sobrando ainda treina, sem voltar a oferecer o jogo.
    const played = S.simulateSoloMatch(training);
    expect(weekSteps(played, weekBeat(played))).toEqual({ main: "ADVANCE", quiet: "TRAIN" });
    expect(weekSteps(played, weekBeat(played, { training: true }))).toEqual({ main: "COACH", quiet: "ADVANCE" });
  });

  it("quem não quer treinar vai direto para o jogo, e só quando há jogo por jogar", () => {
    const steps = (s: S.SoloCareerState) => weekSteps(s, weekBeat(s)),
      half = S.chooseSoloAction(training, "DM_AIM");
    for (const s of [training, half]) {
      expect(steps(s)).toEqual({ main: "COACH", quiet: "SIMULATE", skip: "PLAY" });
      expect(count(text(s), "Ir direto para o jogo")).toBe(1);
    }
    for (const s of [off, week, S.runSoloWeek(training, ["DM_AIM", "ESTUDO_DEMO"]), S.simulateSoloMatch(training)]) {
      expect(steps(s).skip).toBeUndefined();
      expect(text(s)).not.toContain("Ir direto para o jogo");
    }
  });

  it("a barra da habilidade conta as sessões até o ponto virar", () => {
    expect(nextPoint([{ gauge: "ATRIBUTO", at: 0, from: 71.25, to: 71.5 }, { gauge: "FADIGA", from: 20, to: 30 }])).toEqual({ at: 0, value: 72, from: 0.25, to: 0.5, left: 3 });
    // A que vira primeiro é a que aparece.
    expect(nextPoint([{ gauge: "ATRIBUTO", at: 0, from: 60, to: 60.2 }, { gauge: "ATRIBUTO", at: 1, from: 60.9, to: 61.1 }])).toMatchObject({ at: 1, value: 61, to: 1, left: 1 });
    expect(nextPoint([{ gauge: "MORAL", from: 60, to: 67 }])).toBeUndefined();
  });

  it("o radar diz uma vez só o que o nível inteiro pede, e destaca o próximo degrau", () => {
    const page = text(base, "radar"),
      tiers = new Set(S.getScoutRadar(base).map((r) => r.tier));
    expect(count(page, "querem ver mais")).toBeLessThanOrEqual(tiers.size);
    expect(count(html(base, "radar"), "data-next")).toBe(1);
    for (const { clubName } of S.getScoutRadar(base)) expect(page).toContain(clubName);
  });

  it("save de antes dos recibos abre em todas as abas", () => {
    const old: S.SoloCareerState = { ...training, receipts: undefined, weekWork: undefined, duels: undefined, word: undefined };
    for (const tab of TABS) expect(text(old, tab), tab).not.toMatch(/\{\w+\}|undefined|NaN/);
    expect(text(S.simulateSoloMatch(old))).toContain("Avançar semana");
  });

  it.each(LOCALES.map((l) => l.code))("nenhum texto fica sem preencher em %s", async (lang) => {
    await setLocale(lang);
    const states = [
      week, training, bench, off, offered, { ...training, word: "“Amanhã eu ganho.”" }, S.runSoloWeek(training, ["DM_AIM", "DM_AIM"]), S.advanceSoloWeek(training), S.simulateSoloMatch(training),
    ];
    for (const s of states) expect(text(s)).not.toMatch(/\{\w+\}|undefined|NaN|solo\.\w/);
    for (const tab of TABS) for (const s of [offered, training, off]) expect(text(s, tab), tab).not.toMatch(/\{\w+\}|undefined|NaN|solo\.\w/);
    await setLocale("pt-BR");
  });
});

describe("a confiança passa da linha no meio da semana", () => {
  const academy = S.createSoloCareer({ nick: "faísca", age: 17, role: "ENTRY", archetype: "AGRO_ENTRY", seed: 7, startPath: "ACADEMIA" }),
    bench: S.SoloCareerState = { ...academy, week: 2, contract: { ...academy.contract!, rolePromise: "RESERVA" } },
    /** A um treino tático de virar titular. */
    edge = Array.from({ length: 101 }, (_, coachTrust) => ({ ...bench, coachTrust })).findLast((s) => S.getSoloSquadStatus(s) === "RESERVA")!;

  it("o jogo muda, e a tela diz isso no lugar de uma queda de chance", () => {
    const after = S.chooseSoloAction(edge, "TREINO_TATICO"),
      swap = S.soloGameSwap(edge, after)!;
    expect(S.getSoloSquadStatus(after)).toBe("TITULAR");
    expect(["JOGO_OFICIAL", "JOGO_NENHUM"]).toContain(swap.code);
    expect(swap.name).toBe(S.getSoloFixture(after)?.opponentName);
    expect(S.soloActionPoints(edge, "TREINO_TATICO")).toBe(0);
    expect(after.receipts![0].notes).toContainEqual(swap);
    expect(renderToStaticMarkup(<SoloRoutine s={edge} set={() => {}} />)).toContain("Você vira titular");
  });

  it("com o mesmo jogo, a conta segue igual e ninguém fala em troca", () => {
    const after = S.chooseSoloAction(bench, "TREINO_TATICO");
    expect(S.soloGameSwap(bench, after)).toBeNull();
    expect(S.soloActionPoints(bench, "TREINO_TATICO")).toBeGreaterThan(0);
  });
});
