import { useId } from "react";
import { td, useI18n } from "../../i18n";

const metals = ["#d79363", "#b4cee1", "#46acff", "#ffca59"];

export function DivisionBadge({ division }: { division: string }) {
  const { t } = useI18n();
  const id = useId();
  const rank = Number(division.slice(4)) || 0;
  const tier = rank > 7 ? 0 : rank > 4 ? 1 : rank ? 2 : 3;
  const metal = metals[tier];
  const fill = 'url(#' + id + ')';
  return (
    <svg className="division-badge" viewBox="0 0 120 112" role="img" aria-label={rank ? t("ut.divisaoN", { division: rank }) : td("Elite")}>
      <defs>
        <linearGradient id={id} x2=".6" y2="1">
          <stop stopColor={metal}/><stop offset=".3" stopColor="white"/>
          <stop offset=".47" stopColor={metal}/><stop offset=".49" stopColor={metal} stopOpacity=".6"/>
          <stop offset="1" stopColor={metal}/>
        </linearGradient>
      </defs>
      {tier >= 1 && <path fill={fill} d="M0 25L120 25 109 43H11ZM9 47H111L101 62H19Z"/>}
      {tier >= 2 && <path fill={fill} d="M21 26L12 3 42 18 60 0 78 18 108 3 99 26Z"/>}
      <path fill="#091931" stroke={fill} strokeWidth="6" d="M60 12L99 25 92 76 60 103 28 76 21 25Z"/>
      <path fill={metal} fillOpacity=".18" stroke={metal} d="M60 21L90 31 85 71 60 92 35 71 30 31Z"/>
      <path fill={fill} d="M34 66L60 78 86 66 60 89Z"/>
      {tier === 3 && <path fill={fill} d="M60 18L64 30 77 30 67 38 71 50 60 43 49 50 53 38 43 30 56 30Z"/>}
      <text x="60" y="65" textAnchor="middle" fill="white" fontFamily="Barlow Condensed,sans-serif" fontWeight="800" fontSize={rank ? 46 : 22}>{rank || "ELITE"}</text>
    </svg>
  );
}
