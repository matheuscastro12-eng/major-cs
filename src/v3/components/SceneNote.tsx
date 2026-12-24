import { useI18n } from "../i18n";
import { readGpu } from "../engine/render3d/device";
import type { ScenePhase } from "./useScene3d";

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
