import { useI18n } from "../../i18n";
import type { MapId } from "../../types";
import type { SeriesMap } from "./bracket";
import { mapName } from "./fmWeek";

/** Os mapas da série na ordem do veto: os jogados com placar, o de agora aceso, os outros à espera. */
export default function SeriesMaps({ bestOf, maps, order = [], at, pick }: {
  bestOf: number;
  maps: SeriesMap[];
  /** Mapas do veto, quando ainda há jogo pela frente. */
  order?: MapId[];
  /** Mapa escolhido, quando dá para trocar. */
  at?: number;
  pick?: (i: number) => void;
}) {
  const { t } = useI18n();
  const all: SeriesMap[] = [...maps, ...order.slice(maps.length).map((mapId) => ({ mapId }))];
  if (bestOf === 1 || !all.length) return null;
  return (
    <ol className="series-maps" data-count={bestOf}>
      {all.map((m, i) => {
        const played = m.scoreUser !== undefined && m.scoreOpponent !== undefined,
          next = !played && i === maps.length,
          body = (
            <>
              <img alt="" src={`/maps/table/${m.mapId}.webp`} />
              <small>{t("cup.map", { map: i + 1, bestOf })}</small>
              <b>{mapName(m.mapId)}</b>
              {played && <strong data-travel={i === maps.length - 1 ? "placar" : undefined}>{m.scoreUser}–{m.scoreOpponent}</strong>}
            </>
          );
        return (
          <li key={m.mapId} data-state={played ? (m.scoreUser! > m.scoreOpponent! ? "won" : "lost") : next ? "next" : "ahead"}>
            {pick && played ? <button aria-pressed={at === i} onClick={() => pick(i)}>{body}</button> : <div>{body}</div>}
          </li>
        );
      })}
    </ol>
  );
}
