import type { CSSProperties } from "react";
import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { MapId } from "../../types";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { points } from "./prepText";
import "./prep.css";

const PART: Record<F.ChancePart, TranslationKey> = {
  SQUAD: "chance.SQUAD", MAP: "chance.MAP", MOOD: "chance.MOOD", BODY: "chance.BODY", STAFF: "chance.STAFF", PREP: "chance.PREP", STYLE: "chance.STYLE",
  PLAN: "chance.PLAN", HUNT: "chance.HUNT",
};
/** Pontos que enchem meia barra: parcela pequena continua pequena quando o jogo é parelho. */
const FULL = 20;

/** Por que a chance do mapa é essa: cada parcela, a partir de 50. A soma fecha com o número do título. Sem `map`, o do jogo da semana. */
export default function ChanceWhy({ s, w, map = w.mapId }: { s: F.FmCareerState; w: FmWeek; map?: MapId }) {
  const { t } = useI18n();
  const chance = F.explainFmChance(s, map);
  if (!chance || w.chance === null) return null;
  const rows = F.chancePoints(chance),
    hunt = rows.some(([part]) => part === "HUNT") ? F.huntOf(s, map) : null,
    full = Math.max(FULL, ...rows.map(([, n]) => Math.abs(n)));
  return (
    <section className="chance-why" aria-labelledby="chance-title">
      <h2 id="chance-title">{t(F.getDayContext(s).day < F.MATCH_DAY ? "chance.titleToday" : "chance.title", { pct: Math.round(chance.chance * 100), map: mapName(map) })}</h2>
      <p>{t("chance.even")} {map === w.mapId && (w.series?.bestOf ?? 3) > 1 && t("chance.series", { pct: w.chance })}</p>
      <dl>
        {rows.map(([part, n]) => (
          <div key={part} data-bad={n < 0 || undefined}>
            <dt>{t(PART[part])}</dt>
            <dd>{points(n)}</dd>
            <i aria-hidden="true" style={{ "--to": n / full } as CSSProperties} />
          </div>
        ))}
      </dl>
      {hunt && <p>{t("chance.huntNote", { won: hunt.won, matches: hunt.matches, map: mapName(map), shown: hunt.shown })}</p>}
    </section>
  );
}
