// Na carreira solo a tela fala com quem joga: a call é dele, o rosto do fim é o dele, e a semana que vira diz o que mudou.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { COACH_CHOICES } from "../../engine/coach";
import { matchStory } from "../../engine/matchStory";
import * as S from "../../engine/solo/soloCareer";
import { getLocale, LOCALES, setLocale, td } from "../../i18n";
import type { CoachDecisionKind, LiveMatchState } from "../../types";
import CoachDecisionScene from "../CoachDecisionScene";
import MatchFinale from "../MatchFinale";
import type { FinaleMatch } from "../MatchFinale";
import { stageName } from "../stageName";
import { turnLines } from "./soloText";

// Com movimento reduzido, o placar final já entra parado.
vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
const locale = getLocale();
beforeAll(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const codes = LOCALES.map((l) => l.code),
  rookie = S.createSoloCareer({ nick: "kaue", age: 17, nationality: "BR", city: "Curitiba", archetype: "CEREBRO_IGL", role: "IGL", seed: 7 }),
  base: S.SoloCareerState = { ...rookie, week: 4, contract: { clubId: "pain", rolePromise: "TITULAR", salaryK: 7, monthsLeft: 14 }, coachTrust: 66 },
  live = S.createSoloMatch(base, "de_mirage")!,
  text = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("a call de quem joga de IGL", () => {
  const ask = (kind: CoachDecisionKind, m: LiveMatchState = live, unitId = live.units[1].id) =>
    text(<CoachDecisionScene m={m} home="pain" decision={{ kind, round: 5, unitId }} answer={() => {}} />);

  it("a decisão é dele, em primeira pessoa, sem técnico nem assistente", () => {
    const page = ask("PISTOL_PERDIDO");
    for (const words of ["Sua call", "Forçamos agora", "Cada um decide a própria compra", "Deixar o time decidir", "O time iria nesta"]) expect(page).toContain(words);
    expect(page).not.toMatch(/técnico|assistente|O IGL/i);
    // Na carreira quem decide continua sendo o técnico.
    const coach = ask("PISTOL_PERDIDO", { ...live, solo: undefined });
    for (const words of ["Decisão do técnico", "O IGL decide a compra", "Deixar com o assistente"]) expect(coach).toContain(words);
  });

  it("quando a cabeça quente é a dele, a saída também é", () => {
    const own = ask("ESTRELA", live, S.SOLO_PLAYER_ID);
    for (const words of ["Você perdeu a cabeça", "Respiro e zero a cabeça", "Você volta ao foco", "O coach iria nesta", "Ouvir o coach"]) expect(own).toContain(words);
    expect(own).not.toMatch(/em particular|O time iria|Deixar o time/);
    const mate = ask("ESTRELA");
    expect(mate).toContain(`${live.units[1].nick} perdeu a cabeça`);
    expect(mate).toContain("Puxo uma conversa em particular");
  });

  it.each(codes)("toda situação sai inteira em %s", async (lang) => {
    await setLocale(lang);
    for (const kind of Object.keys(COACH_CHOICES) as CoachDecisionKind[]) for (const unit of [S.SOLO_PLAYER_ID, live.units[1].id]) {
      expect(ask(kind, live, unit)).not.toMatch(/\{\w+\}|undefined|solo\.call|coach\./);
    }
    await setLocale("pt-BR");
  });
});

describe("o fim da partida", () => {
  const line = (id: string, nick: string, mine: boolean, rating: number) => ({ id, nick, mine, rating, adr: 90, kast: 70, impact: 1.2 }),
    m: FinaleMatch = {
      mapId: "de_mirage", event: "Circuito de Academias", sides: [{ id: "pain", tag: "PAIN" }, { id: "furia", tag: "FUR" }], mvpId: S.SOLO_PLAYER_ID,
      lines: [line(S.SOLO_PLAYER_ID, "kaue", true, 1.83), line("r1", "vitao", false, 1.58)],
      story: matchStory(Array.from({ length: 22 }, (_, i) => ({ mine: i % 5 < 2, winnerSide: "TR" })))!,
    },
    face = (you?: FinaleMatch["you"]) => text(<MatchFinale m={{ ...m, you }} onDone={() => {}} doneLabel="Continuar" />);

  it("o rosto é o do atleta mesmo na derrota, com a linha dele e o duelo da geração", () => {
    const lost = face({ best: false, duel: { nick: "vitao", rating: 1.58, won: true } });
    expect(lost).toMatch(/Sua partida kaue Rating 1,83/);
    expect(lost).toContain("Duelo vencido: vitao fechou com 1,58");
    expect(lost).not.toContain("Melhor em campo");
    expect(face({ best: true })).toContain("Melhor em campo kaue");
    expect(face({ best: true })).not.toContain("Duelo");
  });
});

describe("o nome do campeonato", () => {
  it.each(codes)("sai uma vez só em %s", async (lang) => {
    await setLocale(lang);
    expect(stageName("Circuito de Academias", "CIRCUITO DE ACADEMIAS")).toBe("");
    const phase = stageName("IEM Katowice", "IEM KATOWICE • SEMIFINAL");
    expect(phase.toLowerCase()).not.toContain("katowice");
    expect(phase).not.toBe("");
    // Sem o nome na frente, a fase fica como veio.
    expect(stageName("IEM Katowice", "SELETIVA")).toBe(td("SELETIVA"));
    await setLocale("pt-BR");
  });
});

describe("a semana que vira", () => {
  it("conta primeiro a partida que ela simulou e deixa o salário por último", () => {
    const next = S.advanceSoloWeek(base),
      lines = turnLines(base, next),
      [game] = next.history;
    expect(lines[0]).toContain(`por ${game.scoreUser} a ${game.scoreOpponent} contra`);
    expect(lines.at(-1)).toMatch(/^(Salário|Patrocínios) da semana/);
    expect(lines.length).toBeLessThanOrEqual(4);
  });

  it("a partida jogada não volta como novidade", () => {
    const played = S.simulateSoloMatch(base);
    expect(S.hasPlayedSoloWeek(played)).toBe(true);
    expect(turnLines(played, S.advanceSoloWeek(played)).join(" ")).not.toMatch(/Vitória por|Derrota por/);
  });
});
