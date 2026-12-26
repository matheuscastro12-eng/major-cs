import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import * as F from "../engine/career/fmCareer";
import { quiet } from "../engine/career/depth/testKit";
import { COACH_CHOICES, matchupPp, TEAM_STYLES } from "../engine/coach";
import { getLocale, LOCALES, setLocale, t } from "../i18n";
import type { CoachDecisionKind } from "../types";
import CoachDecisionScene from "./CoachDecisionScene";
import { CoachPanel } from "./CoachPanel";
import { roundPts } from "./coachText";

const before = getLocale();
afterAll(() => setLocale(before));

const day = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((s) => F.stepCareerDay(s).state, quiet(F.createFmCareer("furia")));
const vetoed = Array.from({ length: 7 }).reduce<F.FmCareerState>((s) => (s.veto.completed ? s : F.stepFmVeto(s, F.suggestVetoMap(s)!)), day);
const match = F.playCurrentFixture(vetoed, F.getDayContext(day).fixture!.key).liveMatch!;
const words = (html: string) => html.replace(/<[^>]+>/g, "");

describe("quanto o banco soma à chance do round", () => {
  it("sai em pontos nas dez línguas, e o % fica para chance e risco", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const style of TEAM_STYLES) for (const rivalStyle of TEAM_STYLES) {
        const plan = { ...match.coach!.plans.TR, style },
          edge = matchupPp(style, rivalStyle),
          panel = words(renderToStaticMarkup(<CoachPanel m={{ ...match, antiStratBonus: 1, coach: { ...match.coach!, rivalStyle, rivalNumbers: undefined, plans: { TR: plan, CT: plan } } }} order={() => {}} />));
        expect([code, style, rivalStyle, !edge || panel.includes(roundPts(edge)), panel.includes("%")]).toEqual([code, style, rivalStyle, true, false]);
      }
      for (const kind of Object.keys(COACH_CHOICES) as CoachDecisionKind[]) {
        const effects = COACH_CHOICES[kind].options.map(([, e]) => e),
          scene = words(renderToStaticMarkup(<CoachDecisionScene m={match} decision={{ kind, round: 4, unitId: match.units[0].id }} home="furia" answer={() => {}} />));
        for (const pp of effects.flatMap((e) => [e.pp, e.backfire])) if (pp) expect([code, kind, pp, scene.includes(roundPts(pp))]).toEqual([code, kind, pp, true]);
        expect([code, kind, scene.split("%").length - 1]).toEqual([code, kind, effects.filter((e) => e.risk).length]);
      }
      for (const key of ["coach.worked", "coach.failed"] as const) expect([code, t(key, { pp: roundPts(-4) }).includes(`−4\u00a0${t("solo.pts.unit")}`)]).toEqual([code, true]);
    }
  });
});
