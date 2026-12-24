import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import type { VenueThemeId } from "../data/tournaments";
import type { MapId } from "../types";
import { warmMatch } from "./matchWarmup";
import { readReel, readScreen, saveReel, saveScreen } from "./viewPrefs";
import type { MatchScreen } from "./viewPrefs";

/** A tela assenta primeiro; abrir o código da partida ocupa o processador. */
const WARM_MS = 800;

/**
 * Antes de a bola rolar: 3D ou minimapa, melhores momentos ou o mapa inteiro. Dá para trocar durante a partida.
 * Quem está aqui vai jogar: o que a tela escolhida pede já começa a baixar. Passe `map` quando ele já é o do jogo.
 */
export default function WatchChoice({ onScreen, map, venue }: { onScreen?: (screen: MatchScreen) => void; map?: MapId | null; venue?: VenueThemeId }) {
  const { t } = useI18n();
  const [screen, setScreen] = useState(readScreen),
    [reel, setReel] = useState(readReel);
  useEffect(() => {
    const id = setTimeout(() => warmMatch(map, venue), WARM_MS);
    return () => clearTimeout(id);
  }, [map, venue, screen]);
  return (
    <div className="watch-choice" role="group" aria-label={t("fm.pre.watch")}>
      <span>{t("fm.pre.watch")}</span>
      <div role="group" aria-label={t("live.tela")}>
        {(["3D", "RADAR"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={screen === k}
            onClick={() => {
              setScreen(k);
              saveScreen(k);
              onScreen?.(k);
            }}
          >
            {k === "3D" ? "3D" : t("live.minimapa")}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t("live.oQueVer")}>
        {[true, false].map((on) => (
          <button
            key={String(on)}
            type="button"
            aria-pressed={reel === on}
            onClick={() => {
              setReel(on);
              saveReel(on);
            }}
          >
            {on ? t("live.melhoresMomentos") : t("live.mapaInteiro")}
          </button>
        ))}
      </div>
    </div>
  );
}
