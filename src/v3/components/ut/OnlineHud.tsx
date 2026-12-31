import { canPause, type OnlineRoom } from "./onlineText";
import { useI18n } from "../../i18n";
import type { LiveMatchState } from "../../types";
import { openingName } from "./onlineText";
import "./onlineHud.css";

/** Sempre à vista em cima dos botões: a chamada que acabou de sair, ou a abertura que o time está cumprindo. */
export function CallStatus({ room, m }: { room: OnlineRoom; m: LiveMatchState }) {
  const { t } = useI18n(), { sent } = room;
  const name = sent?.round === m.round ? sent.name : openingName(room.opening);
  return (
    <p key={sent?.round === m.round ? sent.at : "open"} className="ut-sent" role="status" data-sent={sent?.round === m.round || undefined}>
      {t(sent?.round === m.round ? "online.sent" : "online.opening", { call: t(name.key, name.params) })}
    </p>
  );
}

/** A pausa do time, com quantas sobram. Pedida no meio do round, o botão conta que ela vem no próximo freeze-time. */
export function PauseButton({ room, onPause }: { room: OnlineRoom; onPause: () => void }) {
  const { t } = useI18n(), { you, opponent } = room.pauseNext;
  return (
    <>
      {(you || opponent) && <p className="ut-paused" role="status">{t(you && opponent ? "online.pauseBoth" : you ? "online.pauseMine" : "online.pauseTheirs")}</p>}
      <button className="gotv-next ut-pause" aria-label={t("online.pause")} aria-keyshortcuts="P" aria-pressed={you} disabled={!canPause(room)} onClick={onPause}>
        <kbd aria-hidden="true">P</kbd>
        <span>{t("online.pause")}</span>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3.500 2.500h3v11h-3zM9.500 2.500h3v11h-3z" /></svg>
        <b aria-label={t("online.pausesLeft", { n: room.timeoutsLeft.you })}>{room.timeoutsLeft.you}</b>
      </button>
    </>
  );
}
