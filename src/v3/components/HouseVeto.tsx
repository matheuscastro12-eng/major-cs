import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createVetoState } from "../data/initialState";
import { adviseVeto, answerVeto, finishVeto } from "../engine/mapVeto";
import type { VetoSides } from "../engine/mapVeto";
import { useI18n } from "../i18n";
import type { MapId } from "../types";
import { dropVeto, keepVeto, readVeto } from "./houseVetoStore";
import VetoStage from "./VetoStage";
import { readScreen } from "./viewPrefs";

/** Veto de um mapa só contra a casa, no Solo e no Ultimate. Fechou no meio, volta de onde parou até a partida abrir. */
export default function HouseVeto({ id, us, them, onReady, close }: VetoSides & {
  /** De qual partida é este veto. Sem ele, vale o adversário com o elenco que ele tem. */
  id?: string;
  onReady: (mapId: MapId) => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const key = id ?? `${them.id}:${Object.values(them.mapWinrates).join()}`;
  const [veto, step] = useState(() => readVeto(key) ?? createVetoState("BO1"));
  useEffect(() => {
    if (veto.steps.length) keepVeto(key, veto);
  }, [key, veto]);
  // Direto na raiz: dentro do cartão que abriu o veto, o estilo dele vazaria para o palco.
  // As cores e os tamanhos são os da carreira; `contents` deixa de fora o layout dela.
  return createPortal(
    <div className="fm-shell" style={{ display: "contents" }}>
      <VetoStage
        veto={veto}
        tip={adviseVeto(veto, us, them)}
        onStep={(map) => step((v) => answerVeto(v, map, us, them))}
        onAssist={() => step((v) => finishVeto(v, us, them))}
        us={us}
        them={them}
        goLabel={`${t("fm.match.play")} · ${readScreen() === "3D" ? "3D" : t("live.minimapa")}`}
        onGo={() => {
          dropVeto(key);
          onReady(veto.pickedMaps[0]);
        }}
        close={close}
      />
    </div>,
    document.querySelector(".rtm") ?? document.body,
  );
}
