// Como ver a tabela de uma partida: a série ou um mapa dela, e o desempenho ou o placar do TAB. A escolha da tabela vale para o jogo todo.
import { useI18n } from "../i18n";
import type { MapId } from "../types";
import { mapDisplayName } from "../engine/simulation";
import "./boardPick.css";

export default function BoardPick({ tab, show, maps = [], at = null, pick }: {
  tab: boolean;
  show: (tab: boolean) => void;
  /** Mapas com tabela própria, na ordem da série. */
  maps?: { mapId: MapId; score?: readonly [number, number] }[];
  /** null = a série inteira. */
  at?: number | null;
  pick?: (at: number | null) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="board-pick">
      {pick && maps.length > 1 && (
        <div role="group" aria-label={t("tab.scope")}>
          <button type="button" aria-pressed={at === null} onClick={() => pick(null)}>{t("tab.series")}</button>
          {maps.map((m, i) => (
            <button key={i} type="button" aria-pressed={at === i} onClick={() => pick(i)}>
              {mapDisplayName(m.mapId)}{m.score && <small>{m.score[0]}–{m.score[1]}</small>}
            </button>
          ))}
        </div>
      )}
      <div role="group" aria-label={t("tab.view")}>
        <button type="button" aria-pressed={!tab} onClick={() => show(false)}>{t("tab.usual")}</button>
        <button type="button" aria-pressed={tab} onClick={() => show(true)}>{t("tab.board")}</button>
      </div>
    </div>
  );
}
