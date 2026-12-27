import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import * as F from "../engine/career/fmCareer";
import { ClubWipe } from "./ClubWipe";
import { Logo } from "./PlayerJerseyPortrait";
import { SaveClubs } from "./saveClubs";

const shown = (s: F.FmCareerState, node: React.ReactNode) => renderToStaticMarkup(<SaveClubs value={s.clubs}>{node}</SaveClubs>);

it("a org que voltou leva o escudo de verdade, sem a tela precisar passar os clubes", () => {
  const s = F.createFmCareer("", { dormantOrg: "skgaming", matchSalt: "t" });
  expect(shown(s, <Logo id="skgaming" />)).toContain("/logos/org-skgaming.webp");
  expect(shown(s, <ClubWipe id="skgaming" />)).toContain("/logos/org-skgaming.webp");
});

it("o clube criado leva o escudo desenhado, e não as três letras do id", () => {
  const s = F.createFmCareer("", { customClub: { name: "Clube Novo", tag: "CNV", region: "BR/SA", primaryColor: "#2255cc", secondaryColor: "#eeeeee" }, matchSalt: "t" });
  expect(shown(s, <Logo id={s.userClubId} />)).toMatch(/^<svg/);
});
