import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { readGpu } from "../engine/render3d/device";
import type { ScenePhase } from "./useScene3d";
import { lighterUntold, noteTold } from "./viewPrefs";

/** Dá para ler com calma, e sai antes de o round pedir atenção. */
const LIGHT_MS = 9000;

/** Por que a partida está no minimapa com o 3D escolhido, e o que acontece agora. */
export default function SceneNote({ phase, retry }: { phase: Exclude<ScenePhase, "ON">; retry: () => void }) {
  const { t } = useI18n();
  const text = {
    BACK: t("live.scene.back"),
    WAIT: t("live.scene.wait"),
    OFF: t(readGpu().software ? "live.scene.software" : "live.scene.off"),
  }[phase];
  return (
    <p className="gotv-notice" role="status">
      {text}
      {phase === "OFF" && <button onClick={retry}>{t("live.scene.retry")}</button>}
    </p>
  );
}

/** O jogo desceu para o leve por conta própria. Diz uma vez a cada vez que a placa não dá conta, e não em toda partida dos três dias seguintes. */
export function LightNote() {
  const { t } = useI18n(),
    [on, show] = useState(lighterUntold);
  useEffect(() => {
    if (!on) return;
    noteTold();
    const id = setTimeout(() => show(false), LIGHT_MS);
    return () => clearTimeout(id);
  }, [on]);
  return on && <p className="gotv-notice gotv-lighter" role="status">{t("live.scene.lighter", { menu: t("live.mais"), item: t("live.graphics") })}</p>;
}
