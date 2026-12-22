import { ACTIVE_DUTY_MAPS } from "../../data/maps";
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import type { FmWeek } from "./fmWeek";

/** Mapa em pauta primeiro, depois os melhores mapas do clube. Barras em escalas iguais. */
export default function FmMapRates({ w, limit }: { w: FmWeek; limit?: number }) {
  const { t } = useI18n();
  const { club, opponent } = w;
  if (!opponent) return null;
  const maps = [...ACTIVE_DUTY_MAPS].sort((a, b) =>
    Number(b.id === w.mapId) - Number(a.id === w.mapId) || club.mapWinrates[b.id] - club.mapWinrates[a.id]);
  return (
    <div className="fm-rates">
      <div><b>{club.tag}</b><span>{t("fm.sim.mapRates")}</span><b>{opponent.tag}</b></div>
      {maps.slice(0, limit).map(({ id, displayName }) => (
        <div key={id} data-picked={id === w.mapId || undefined}>
          <b>{club.mapWinrates[id]}%</b>
          <progress max={100} value={club.mapWinrates[id]} aria-label={club.tag + " · " + displayName} />
          <span><Icon name={id} size={16} />{displayName}</span>
          <progress max={100} value={opponent.mapWinrates[id]} aria-label={opponent.tag + " · " + displayName} />
          <b>{opponent.mapWinrates[id]}%</b>
        </div>
      ))}
    </div>
  );
}
