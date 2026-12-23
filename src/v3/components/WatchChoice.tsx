import { useState } from "react";
import { useI18n } from "../i18n";
import { readReel, readScreen, saveReel, saveScreen } from "./viewPrefs";
import type { MatchScreen } from "./viewPrefs";

/** Antes de a bola rolar: 3D ou minimapa, melhores momentos ou o mapa inteiro. Dá para trocar durante a partida. */
export default function WatchChoice({ onScreen }: { onScreen?: (screen: MatchScreen) => void }) {
  const { t } = useI18n();
  const [screen, setScreen] = useState(readScreen),
    [reel, setReel] = useState(readReel);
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
