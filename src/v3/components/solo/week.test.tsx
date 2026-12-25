// A semana do Solo na tela: o número do botão é o que a chance anda, e o jogo que passou cita o que o atleta fez.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as S from "../../engine/solo/soloCareer";
import { getLocale, LOCALES, setLocale } from "../../i18n";
import Solo from "../SoloCareerShell";
import { signedPoints } from "./soloText";

const base = S.createSoloCareer({ nick: "kaue", age: 17, nationality: "BR", city: "Curitiba", archetype: "AGRO_ENTRY", role: "ENTRY", seed: 7 });
const week: S.SoloCareerState = {
  ...base, week: 4, wealth: 14_500, contract: { clubId: "pain", rolePromise: "TITULAR", salaryK: 7, monthsLeft: 14 }, coachTrust: 66,
  player: { ...base.player, fatigue: 48, morale: 62 },
};
const text = (s: S.SoloCareerState) => renderToStaticMarkup(<Solo s={s} set={() => {}} nick="kaue" tab="hub" sub="" />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const ACTIONS = Object.keys(S.SOLO_ACTIONS) as S.SoloAction[];

describe("semana do Solo na tela", () => {
  it("cada ação e cada compra mostra os pontos que a conta usa", async () => {
    const previous = getLocale();
    await setLocale("pt-BR");
    const page = text(week);
    for (const action of ACTIONS) {
      const points = S.soloActionPoints(week, action);
      expect(points, action).not.toBe(0);
      expect(page).toContain(`${S.SOLO_ACTIONS[action].label} ${signedPoints(points)} pts`);
      // O que o botão promete é o que a chance anda.
      expect(100 * (S.getSoloChance(S.chooseSoloAction(week, action))!.chance - S.getSoloChance(week)!.chance)).toBeCloseTo(points, 0);
    }
    for (const id of ["FISIO", "EQUIPAMENTO"] as const) expect(page).toContain(`${S.SOLO_BUYS[id].label} ${signedPoints(S.previewSoloBuy(week, id).points)} pts`);
    await setLocale(previous);
  });

  it("depois do jogo, o resultado cita o treino da semana e quanto ele pesou", async () => {
    const previous = getLocale();
    await setLocale("pt-BR");
    const worked = S.runSoloWeek(week, ["DM_AIM", "ESTUDO_DEMO"]),
      aim = S.getSoloChance(worked)!.parts.find((p) => p.key === "MIRA")!.points,
      page = text(S.advanceSoloWeek(worked));
    expect(page).toContain("Você entrou em campo com");
    expect(page).toContain(`${signedPoints(aim)} ${S.SOLO_ACTIONS.DM_AIM.label}`);
    expect(page).toContain(S.SOLO_ACTIONS.ESTUDO_DEMO.label);
    await setLocale(previous);
  });

  it("a imprensa pergunta e a resposta sai ali mesmo, com o que cada uma mexe", async () => {
    const previous = getLocale();
    await setLocale("pt-BR");
    const asked = week.hltv.interviews.find((i) => i.status === "ABERTA")!,
      html = renderToStaticMarkup(<Solo s={week} set={() => {}} nick="kaue" tab="hub" sub="" />);
    expect(asked.options.length).toBeGreaterThan(1);
    for (const o of asked.options) expect(text(week)).toContain(o.quote);
    expect(html).not.toContain("entrevistas");
    const after = S.answerSoloInterview(week, asked.id, asked.options[0].id);
    expect(after.receipts![0]).toMatchObject({ kind: "ENTREVISTA" });
    expect(text(after)).not.toContain(asked.options[1].quote);
    await setLocale(previous);
  });

  it.each(LOCALES.map((l) => l.code))("nenhum texto fica sem preencher em %s", async (lang) => {
    const previous = getLocale();
    try {
      await setLocale(lang);
      const word = { ...week, word: "“Amanhã eu ganho.”" },
        states = [week, word, S.runSoloWeek(week, ["DM_AIM", "DM_AIM"]), S.advanceSoloWeek(week)];
      for (const s of states) expect(text(s)).not.toMatch(/\{\w+\}|undefined|NaN|solo\.\w/);
    } finally {
      await setLocale(previous);
    }
  });
});
