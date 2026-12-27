import { useI18n, td } from "../../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import * as audio from "../../audio/soundEngine";
import { createReplayMatch } from "../../engine/immersion/fragmovie";
import type { CareerJersey, SavedPlay } from "../../engine/immersion/fragmovie";
import { CAMERA_VIEWS } from "../../engine/render3d/broadcast";
import type { CameraView } from "../../engine/render3d/broadcast";
import type { MapGraffiti } from "../../engine/render3d/cs2Effects";
import type { ViewportHandle } from "../../engine/render3d/matchScene";
import type { WeaponSticker } from "../../engine/render3d/stickers";
import { useClubs } from "../saveClubs";
import { MatchViewport3D } from "../MatchViewport3D";
import { afterExit } from "../motion/afterExit";

/** Um lance do Hall na cena 3D. onDone vem quando a fita acaba: o fragmovie passa ao próximo. */
export default function ReplayTheater({
  play,
  jersey,
  grafites,
  weaponSticker,
  onDone,
  onClose,
}: {
  play: SavedPlay;
  /** A camisa que o time vestia naquela temporada. */
  jersey: CareerJersey | null;
  grafites: readonly MapGraffiti[];
  weaponSticker: WeaponSticker | null;
  onDone?: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n(),
    findClub = useClubs();
  const match = useMemo(() => createReplayMatch(play), [play]),
    clubs = useMemo(() => {
      const mine = jersey && findClub(jersey.clubId);
      return {
        home: jersey && { ...jersey, id: jersey.clubId, accentColor: mine?.accentColor ?? jersey.secondaryColor, logoUrl: mine?.logoUrl, crest: mine?.crest },
        rival: { ...play.opponent, logoUrl: findClub(play.opponent.id)?.logoUrl },
      };
    }, [jersey, play, findClub]),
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
    audio.preloadMatchAudio();
    return audio.stopBroadcastAudio;
  }, []);
  async function toggleRecording() {
    try {
      if (recording) {
        record(false);
        await viewport.current?.stopClip();
        tell(t("live.clipeSalvoNosDownloads"));
        return;
      }
      const kind = await viewport.current?.startClip();
      record(kind === "video");
      tell(
        kind === "video"
          ? t("replay.gravando")
          : kind === "photo"
            ? t("live.esteNavegadorNaoGravaVideoFoto")
            : t("live.aCena3dAindaNaoAbriu"),
      );
    } catch {
      record(false);
      tell(t("live.aGravacaoFalhouTenteDeNovo"));
    }
  }
  return (
    <dialog ref={sheet} className="theater" aria-label={t("replay.replay3d")} onClose={afterExit(onClose)}>
      <div className="row">
        <div>
          <small>{t("replay.contra", { tournamentName: td(play.tournamentName), scoreline: play.scoreline, tag: play.opponent.tag })}</small>
          <strong>{td(play.clip.label)}</strong>
        </div>
        <button onClick={() => sheet.current?.close()}>{t("backstage.fechar")}</button>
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
          clubs={clubs}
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
            {td(v.label)}
          </button>
        ))}
        <button
          onClick={() => {
            watch(play.clip.playerId);
            over.current = false;
            end(false);
            again((n) => n + 1);
          }}
        >{t("replay.repetir")}</button>
        <button
          className={recording ? "rec" : ""}
          aria-pressed={recording}
          onClick={() => void toggleRecording()}
        >
          {recording ? t("replay.pararESalvar") : t("live.gravarClipe")}
        </button>
        {onDone && <button onClick={onDone}>{t("replay.proximoLance")}</button>}
        <span role="status">{notice || (ended ? t("replay.fimDoLance") : "")}</span>
      </div>
    </dialog>
  );
}
