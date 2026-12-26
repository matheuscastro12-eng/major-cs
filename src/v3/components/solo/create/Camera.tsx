// O jogador no quarto dele: a cena que acompanha a criação e o primeiro contrato. Tudo o que se escolhe aparece aqui.
import type { ReactNode } from "react";
import type { RealClub } from "../../../data/realTeams";
import type { SoloAppearance } from "../../../engine/solo/types";
import type { PlayerRole } from "../../../types";
import { td, useI18n } from "../../../i18n";
import { countryName } from "../../../i18n/country";
import AcademyPortraitSvg from "../../AcademyPortraitSvg";
import { ROLE } from "../../career/roles";
import Flag from "../../Flag";
import NumberShift from "../../motion/NumberShift";
import Room from "./Room";

/** A cor da cadeira enquanto ele não tem clube: a do jogo. */
const OWN_CHAIR = "#ed6b34";

export default function Camera({ who, club, ovr, ceiling, children }: {
  who: { nick: string; nationality: string; age: number; role: PlayerRole; appearance: SoloAppearance };
  /** Depois da assinatura: a camisa e a cadeira na cor dele. */
  club?: RealClub;
  ovr: number;
  ceiling: number;
  /** O nick: um campo na criação, um nome no contrato. */
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="cr-me">
      <div className="cr-cam" aria-hidden="true">
        <div>
          <Room code={who.nationality} role={who.role} glow={club?.primaryColor ?? OWN_CHAIR} />
          <span data-shirt={club?.id}><AcademyPortraitSvg nick={who.nick} club={club} look={who.appearance} /></span>
        </div>
      </div>
      <div className="cr-id">
        {children}
        <p><Flag code={who.nationality} /> {countryName(who.nationality)}, {who.age} <span>{td(ROLE[who.role])}</span></p>
        <dl>
          <div><dt>OVR</dt><dd><NumberShift value={ovr} place="above" /></dd></div>
          <div><dt>{t("depth.teto")}</dt><dd><NumberShift value={ceiling} place="above" /></dd></div>
        </dl>
      </div>
    </div>
  );
}
