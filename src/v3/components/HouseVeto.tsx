import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { createVetoState } from "../data/initialState";
import { adviseVeto, answerVeto } from "../engine/mapVeto";
import type { VetoSides } from "../engine/mapVeto";
import { useI18n } from "../i18n";
import type { MapId } from "../types";
import VetoStage from "./VetoStage";
import { readScreen } from "./viewPrefs";

/** Veto de um mapa só contra a casa, no Solo e no Ultimate. Vive enquanto a tela está aberta. */
export default function HouseVeto({ us, them, onReady, close }: VetoSides & { onReady: (mapId: MapId) => void; close: () => void }) {
  const { t } = useI18n();
  const [veto, step] = useState(() => createVetoState("BO1"));
  const answer = useCallback((id: MapId) => step((v) => answerVeto(v, id, us, them)), [us, them]);
  // Direto na raiz: dentro do cartão que abriu o veto, o estilo dele vazaria para o palco.
  // As cores e os tamanhos são os da carreira; `contents` deixa de fora o layout dela.
  return createPortal(
    <div className="fm-shell" style={{ display: "contents" }}>
      <VetoStage
        veto={veto}
        tip={adviseVeto(veto, us, them)}
        onStep={answer}
        us={us}
        them={them}
        goLabel={`${t("fm.match.play")} · ${readScreen() === "3D" ? "3D" : t("live.minimapa")}`}
        onGo={() => onReady(veto.pickedMaps[0])}
        close={close}
      />
    </div>,
    document.querySelector(".rtm") ?? document.body,
  );
}
