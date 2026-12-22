import { useEffect, useMemo, useRef, useState } from "react";
import * as audio from "../../audio/soundEngine";
import { createReplayMatch } from "../../engine/immersion/fragmovie";
import type { SavedPlay } from "../../engine/immersion/fragmovie";
import { CAMERA_VIEWS } from "../../engine/render3d/broadcast";
import type { CameraView } from "../../engine/render3d/broadcast";
import type { MapGraffiti } from "../../engine/render3d/cs2Effects";
import type { ViewportHandle } from "../../engine/render3d/matchScene";
import type { WeaponSticker } from "../../engine/render3d/stickers";
import { MatchViewport3D } from "../MatchViewport3D";

/** Um lance do Hall na cena 3D. onDone vem quando a fita acaba: o fragmovie passa ao próximo. */
export default function ReplayTheater({
  play,
  grafites,
  weaponSticker,
  onDone,
  onClose,
}: {
  play: SavedPlay;
  grafites: readonly MapGraffiti[];
  weaponSticker: WeaponSticker | null;
  onDone?: () => void;
  onClose: () => void;
}) {
  const match = useMemo(() => createReplayMatch(play), [play]),
    [view, look] = useState<CameraView>("GOTV_FPS"),
    [pov, watch] = useState(play.clip.playerId),
    [take, again] = useState(0),
    [ended, end] = useState(false),
    [recording, record] = useState(false),
    [notice, tell] = useState(""),
    viewport = useRef<ViewportHandle>(null),
    sheet = useRef<HTMLDialogElement>(null),
    over = useRef(false),
    // Um objeto novo a cada repetição faz a cena voltar a fita.
    clip = useMemo(() => ({ ...play.clip, id: play.clip.id + "#" + take }), [play, take]);
  useEffect(() => {
    sheet.current?.showModal();
    return audio.stopBroadcastAudio;
  }, []);
  async function toggleRecording() {
    try {
      if (recording) {
        record(false);
        await viewport.current?.stopClip();
        tell("Clipe salvo nos downloads.");
        return;
      }
      const kind = await viewport.current?.startClip();
      record(kind === "video");
      tell(
        kind === "video"
          ? "Gravando."
          : kind === "photo"
            ? "Este navegador não grava vídeo. Foto salva nos downloads."
            : "A cena 3D ainda não abriu.",
      );
    } catch {
      record(false);
      tell("A gravação falhou. Tente de novo.");
    }
  }
  return (
    <dialog ref={sheet} className="theater" aria-label="Replay 3D" onClose={onClose}>
      <div className="row">
        <div>
          <small>
            {play.tournamentName} / {play.scoreline} contra {play.opponent.tag}
          </small>
          <strong>{play.clip.label}</strong>
        </div>
        <button onClick={() => sheet.current?.close()}>Fechar</button>
      </div>
      <div className="stage">
        <MatchViewport3D
          ref={viewport}
          match={match}
          replay={ended ? null : clip}
          onReplayEnd={() => {
            // A cena avisa a cada quadro até o clipe trocar.
            if (over.current) return;
            over.current = true;
            if (onDone && !recording) onDone();
            else end(true);
          }}
          view={view}
          povPlayerId={pov}
          onPovChange={watch}
          grafites={grafites}
          weaponSticker={weaponSticker}
        />
      </div>
      <div className="flex">
        {CAMERA_VIEWS.map((v) => (
          <button
            key={v.id}
            className={v.id === view ? "on" : ""}
            aria-pressed={v.id === view}
            onClick={() => look(v.id)}
          >
            {v.label}
          </button>
        ))}
        <button
          onClick={() => {
            watch(play.clip.playerId);
            over.current = false;
            end(false);
            again((n) => n + 1);
          }}
        >
          Repetir
        </button>
        <button
          className={recording ? "rec" : ""}
          aria-pressed={recording}
          onClick={() => void toggleRecording()}
        >
          {recording ? "Parar e salvar" : "Gravar clipe"}
        </button>
        {onDone && <button onClick={onDone}>Próximo lance</button>}
        <span role="status">{notice || (ended ? "Fim do lance." : "")}</span>
      </div>
    </dialog>
  );
}
