import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import * as F from "../engine/career/fmCareer";
import { quiet } from "../engine/career/depth/testKit";
import { beginLoad, coverLoad, endLoad, goFlat, loadFailed, loadStep } from "../engine/matchLoad";
import { getLocale, LOCALES, setLocale, t } from "../i18n";
import type { LiveMatchState, PrepCard } from "../types";
import MatchLoading from "./MatchLoading";

const noop = () => {};
const monday = quiet(F.createFmCareer("furia"));
const day = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((s) => F.stepCareerDay(s).state, monday);
const key = F.getDayContext(day).fixture!.key;
const vetoed = Array.from({ length: 7 }).reduce<F.FmCareerState>((s) => (s.veto.completed ? s : F.stepFmVeto(s, F.suggestVetoMap(s)!)), day);
const match = F.playCurrentFixture(vetoed, key).liveMatch!;
const card = (id: string, pp: number, label: string): PrepCard => ({ id, source: "STUDY", when: "ALWAYS", pp, label });
const show = (m: LiveMatchState) =>
  renderToStaticMarkup(<MatchLoading m={m} home="furia" tag="FURIA" exit={noop}><p>partida</p></MatchLoading>);

afterEach(endLoad);

describe("carregamento da partida", () => {
  it("mostra o confronto, o mapa e quem decide de cada lado, com a partida já montando por trás", () => {
    beginLoad(match.id);
    const html = show(match),
      [ours, theirs] = [match.units.slice(0, 5), match.units.slice(5)].map((five) => five.reduce((a, b) => (b.skill > a.skill ? b : a)));
    for (const text of ["<p>partida</p>", "FURIA", match.opponent.tag, ours.nick, theirs.nick, t("load.theirs"), t("live.sair")]) expect(html).toContain(text);
    expect(html).toContain('aria-valuenow="0"');
  });

  it("diz a etapa de verdade e quanto falta", () => {
    beginLoad(match.id);
    loadStep("map");
    loadStep("teams");
    const html = show(match);
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain(`aria-valuetext="${t("load.light")}"`);
  });

  it("lembra a preparação que mais pesa a favor, e não inventa uma", () => {
    beginLoad(match.id);
    const plain = { ...match, coach: undefined, prep: [] },
      html = show({ ...plain, prep: [card("a", 2, "Demo vista"), card("b", 6, "Retake ensaiado"), card("c", -9, "Cansaço")] });
    expect(html).toContain("Retake ensaiado");
    expect(html).not.toContain("Demo vista");
    expect(html).not.toContain("Cansaço");
    expect(show({ ...plain, prep: [card("c", -9, "Cansaço")] })).not.toContain(t("load.prep"));
  });

  it("sai da frente quando a entrada dos times ou a partida assumem", () => {
    beginLoad(match.id);
    expect(show(match)).not.toContain("inert");
    coverLoad(true);
    expect(show(match)).toContain("inert");
    coverLoad(false);
    for (const step of ["map", "teams", "light", "round"] as const) loadStep(step);
    expect(show(match)).toContain('data-leaving="true"');
  });

  it("falhou: diz que o save está guardado e oferece tentar de novo e sair, sem barra parada", () => {
    beginLoad(match.id);
    loadFailed();
    const html = show(match);
    for (const text of [t("load.failed"), t("load.failedHint"), t("live.tentarDeNovo"), t("live.sair")]) expect(html).toContain(text);
    expect(html).not.toContain("progressbar");
  });

  it("falhou no 3D: oferece o minimapa. Já no minimapa, não oferece o que ele já tem", () => {
    beginLoad(match.id);
    loadFailed();
    expect(show(match)).toContain(t("load.flat"));
    goFlat();
    const html = show(match);
    expect(html).toContain("progressbar");
    expect(html).toContain(t("load.flatNow"));
    expect(html).not.toContain(t("load.flat"));
    loadFailed();
    expect(show(match)).toContain(t("load.failed"));
    expect(show(match)).not.toContain(t("load.flat"));
  });

  it("quem acabou de pedir a partida ainda não vê o convite do minimapa", () => {
    beginLoad(match.id);
    expect(show(match)).not.toContain(t("load.flat"));
  });

  it("a carga de outra partida não aparece nesta", () => {
    beginLoad("outra");
    loadFailed();
    expect(show(match)).not.toContain(t("load.failed"));
  });

  it.each(LOCALES.map((l) => l.code))("tem todos os textos em %s", async (lang) => {
    const previous = getLocale();
    try {
      await setLocale(lang);
      beginLoad(match.id);
      expect(show(match)).not.toMatch(/\bload\.\w+|\{\w+\}/);
    } finally {
      await setLocale(previous);
    }
  });
});
