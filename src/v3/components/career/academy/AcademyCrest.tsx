import { academyInfo } from "../../../data/academies";
import type { RealClub } from "../../../data/realTeams";
import { Logo } from "../../PlayerJerseyPortrait";

/** Escudos claros: num quadro claro eles somem. */
const LIGHT = /^(b8|bestia|infinite)-/;
/** O escudo do academy. Sem um próprio, vale o do clube. */
export default function AcademyCrest({ club }: { club: RealClub }) {
  const { logo } = academyInfo(club);
  return logo ? <img className="crest" data-light={LIGHT.test(logo.split("/").at(-1)!) || undefined} src={logo.startsWith("/") ? logo : `/logos/${logo}`} alt="" /> : <Logo id={club.id} clubs={[club]} />;
}
