// A sala aberta: os dois clubes frente a frente, a semana no meio e o Pronto sempre à mão.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { getClubById } from "../../data/realTeams";
import { Logo } from "../PlayerJerseyPortrait";
import RoomDerby from "./RoomDerby";
import RoomFriend from "./RoomFriend";
import RoomLobby from "./RoomLobby";
import RoomMarket from "./RoomMarket";
import RoomSquad from "./RoomSquad";
import RoomWeek from "./RoomWeek";
import { useRoom } from "./roomClient";
import type { Act, SeatInfo } from "./roomClient";
import { failText, useRoomText } from "./roomText";
import type { RoomText } from "./roomText";
import { span, TABS } from "./view";
import type { Tab } from "./view";


export default function RoomTable({ code, token, tools }: { code: string; token: string; tools: ReactNode }) {
  const t = useRoomText(), { room, failure, busy, act } = useRoom(code, token);
  const [tab, open] = useState<Tab>("semana"),
    [note, say] = useState<string | null>(null),
    [now, tick] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => tick(Date.now()), 30_000); return () => window.clearInterval(id); }, []);
  const send: Act = async (action, more) => {
    const failed = await act(action, more);
    say(failed && failText(t, failed));
    return failed;
  };
  const gone = failure && t.gone[failure.error];
  if (gone || !room) return (
    <>
      <div className="sala-bar"><b>{t.room} {code}</b>{tools}</div>
      <main className="sala-body sala-alone" aria-busy={!gone && !failure}><h1>{gone || (failure ? failText(t, failure) : t.loading)}</h1></main>
    </>
  );
  if (room.status === "LOBBY" || !room.panel) return <RoomLobby room={room} tools={tools} offline={!!failure} />;

  const { panel } = room, me = room.seats[room.seat], friend = room.seats[1 - room.seat];
  const left = room.deadline ? (Date.parse(room.deadline) - now) / 1000 : 0, late = left <= 0;
  const waiting = panel.offers.filter((o) => !o.mine && o.status === "ABERTA");
  const badge: Partial<Record<Tab, number>> = {
    elenco: waiting.filter((o) => o.kind === "MULTA").length, amigo: waiting.filter((o) => o.kind === "TROCA").length, classico: panel.duels.filter((d) => d.status === "ABERTO" && !d.mine).length,
  };
  const view = { panel, room, friend, busy, act: send, open, t };
  return (
    <>
      <div className="sala-bar">
        <b>{t.room} {code}</b>
        {tools}
      </div>
      <header className="sala-versus">
        <Side seat={me} rank={panel.club.rank} name={panel.club.name} you t={t} />
        <p><b>{t.week(panel.season, panel.week)}</b><span>{panel.h2h.wins} × {panel.h2h.losses}</span></p>
        <Side seat={friend} rank={panel.friend.rank} name={panel.friend.name} t={t} />
      </header>
      <nav className="sala-tabs" aria-label={t.room}>
        {TABS.map((id) => (
          <button key={id} aria-current={id === tab ? "page" : undefined} onClick={() => { open(id); say(null); }}>{t.tabs[id]}{!!badge[id] && <span className="sala-badge">{badge[id]}</span>}</button>
        ))}
      </nav>
      <main className="sala-body">
        {failure && <p className="sala-note" role="status">{failure.error === "REDE" ? t.offline : failText(t, failure)}</p>}
        {note && <p className="sala-note" data-tone="bad" role="alert">{note}</p>}
        {tab === "semana" && <RoomWeek {...view} />}
        {tab === "elenco" && <RoomSquad {...view} />}
        {tab === "mercado" && <RoomMarket {...view} code={code} token={token} />}
        {tab === "amigo" && <RoomFriend {...view} />}
        {tab === "classico" && <RoomDerby key={JSON.stringify(panel.orders)} {...view} />}
      </main>
      <div className="sala-foot">
        <p>{late ? t.ready.late : me.ready ? t.ready.waiting(friend.nick, span(t, left)) : friend.ready ? t.ready.turn(friend.nick) : t.ready.bothOpen(span(t, left))}</p>
        <button className={me.ready ? "fm-choice" : "fm-cta"} disabled={busy} onClick={() => void send("pronto", { season: panel.season, week: panel.week, ready: !me.ready })}>
          {busy && friend.ready && !me.ready ? t.ready.turning : me.ready ? t.ready.undo : t.ready.go(panel.week)}
        </button>
      </div>
    </>
  );
}

function Side({ seat, rank, name, you, t }: { seat: SeatInfo; rank: number; name: string; you?: boolean; t: RoomText }) {
  return (
    <div className="sala-side" data-you={you || undefined}>
      <span className="sala-crest"><Logo id={seat.clubId} /></span>
      <div>
        <strong><span className="sala-long">{name}</span><span className="sala-short">{getClubById(seat.clubId)?.tag ?? name}</span> <small>#{rank}</small></strong>
        <span>{seat.nick}{you && <span> · {t.ready.you}</span>}</span>
      </div>
      <em data-ready={seat.ready || undefined} title={you ? undefined : seat.seenAgo < 120 ? t.ready.seenNow : t.ready.seen(span(t, seat.seenAgo))}>{seat.ready ? t.ready.ready : t.ready.thinking}</em>
    </div>
  );
}
