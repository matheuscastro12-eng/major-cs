import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it } from "vitest";
import * as F from "../../engine/career/fmCareer";
import { career, quiet } from "../../engine/career/depth/testKit";
import type { FmSidePlan } from "../../engine/career/types";
import { setLocale } from "../../i18n";
import BoardWorth from "./BoardWorth";

const MAP = "de_dust2" as const;
const s0 = quiet(career("galorys"));
const ids = F.orderedStarters(s0).map((p) => p.id);
const base = F.resolveFmSidePlan(s0, MAP, "CT");
/** O quinto homem sai do B para o A. */
const moreA: FmSidePlan = { ...base, assignments: { ...base.assignments, [ids[4]]: "ARamp" } };
/** O rival que mais ataca o A neste mapa. */
const s = s0.clubs
  .filter((c) => c.id !== s0.userClubId)
  .map((c) => ({ ...s0, nextOpponentId: c.id }))
  .reduce((a, b) => (F.boardWorth(b, MAP, "CT", moreA)!.points > F.boardWorth(a, MAP, "CT", moreA)!.points ? b : a));
const show = (state: F.FmCareerState, plan: FmSidePlan, saved: boolean) =>
  renderToStaticMarkup(<BoardWorth s={state} map={MAP} side="CT" plan={plan} saved={saved} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => setLocale("pt-BR"));

it("antes de salvar, a prancheta diz os pontos de chance, o costume do rival, a troca e o custo", () => {
  const worth = F.boardWorth(s, MAP, "CT", moreA)!,
    text = show(s, moreA, false);
  expect(worth.points).toBeGreaterThan(2);
  expect(text).toContain(`+${Math.round(worth.points)}`);
  expect(text).toContain("se salvar");
  expect(text).toContain(`Eles levam ${worth.habit.theirs}% dos ataques ao A. O normal do mapa é ${worth.habit.usual}%.`);
  expect(text).toMatch(/pontos por round quando eles vão no A, .+ quando vão no B\./);
  expect(text).toContain("Um muda de posição: −4 de familiaridade no mapa, já na conta.");
});

it("no padrão do mapa ela sugere o bomb que renderia, e depois de salvar não cobra de novo", () => {
  expect(show(s, base, false)).toMatch(/Um homem a mais no A vale \+\d+ na chance\./);
  const text = show(F.setFmSidePlan(s, MAP, "CT", moreA), moreA, true);
  expect(text).not.toContain("se salvar");
  expect(text).not.toContain("muda de posição");
});
