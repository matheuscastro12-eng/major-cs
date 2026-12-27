// A sala criada, à espera do amigo.
import { useState } from "react";
import type { ReactNode } from "react";
import { getClubById } from "../../data/realTeams";
import { Logo } from "../PlayerJerseyPortrait";
import { roomHref } from "./address";
import type { RoomSnapshot } from "./roomClient";
import { useRoomText } from "./roomText";

export default function RoomLobby({ room, tools, offline }: { room: RoomSnapshot; tools: ReactNode; offline: boolean }) {
  const t = useRoomText(), [copied, copy] = useState(false);
  const link = location.origin + roomHref(room.code), [me] = room.seats, club = getClubById(me.clubId)?.name ?? "";
  return (
    <>
      <div className="sala-bar"><b>{t.room} {room.code}</b>{tools}</div>
      <main className="sala-body sala-lobby">
        <div className="sala-invite">
          <h1>{t.lobby.title}</h1>
          <p>{t.lobby.lead}</p>
          <dl><dt>{t.lobby.code}</dt><dd>{room.code}</dd></dl>
          <div className="sala-acts">
            <a className="fm-cta" href={`https://wa.me/?text=${encodeURIComponent(t.lobby.invite(club, link))}`} target="_blank" rel="noreferrer">{t.lobby.whats}</a>
            <button className="fm-choice" onClick={() => void navigator.clipboard.writeText(link).then(() => copy(true), () => copy(false))}>{copied ? t.lobby.copied : t.lobby.copy}</button>
          </div>
          <input readOnly value={link} aria-label={t.lobby.copy} onFocus={(e) => e.currentTarget.select()} />
          <small>{t.lobby.device}</small>
          {offline && <p className="sala-note" role="status">{t.offline}</p>}
        </div>
        <ul className="sala-seats">
          <li><span className="sala-crest"><Logo id={me.clubId} /></span><div><strong>{club}</strong><span>{me.nick} · {t.ready.you}</span></div></li>
          <li data-empty><span className="sala-crest">?</span><div><strong>{t.lobby.waiting}</strong></div></li>
        </ul>
      </main>
    </>
  );
}
