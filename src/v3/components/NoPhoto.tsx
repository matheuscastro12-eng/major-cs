import { isRealProspect } from "../data/academies";
import { isRealPlayer } from "../data/realTeams";
import type { ClubBadge } from "../engine/render3d/clubKit";
import type { SoloAppearance } from "../engine/solo/types";
import AcademyPortraitSvg from "./AcademyPortraitSvg";
import Bust from "./Bust";

/**
 * Quem não tem foto, com a camisa do clube. Pessoa de verdade aparece sem rosto: desenhar um seria mostrar outra pessoa.
 * Jovem da base é criação do jogo, e o rosto desenhado é o dele. Quem a pessoa criou no Solo traz em `look` o rosto que ela escolheu.
 */
export default function NoPhoto({ nick, playerId, club, clubId = club?.id ?? "", look, small, late, faceless = isRealPlayer(nick) || isRealProspect(nick) }: {
  nick: string;
  playerId?: string;
  club?: ClubBadge;
  clubId?: string;
  look?: SoloAppearance;
  small?: boolean;
  /** A foto existe e está a caminho. */
  late?: boolean;
  faceless?: boolean;
}) {
  return faceless ? <Bust nick={nick} clubId={clubId} club={club} late={late} /> : <AcademyPortraitSvg nick={nick} playerId={playerId} club={club} look={look} small={small} />;
}
