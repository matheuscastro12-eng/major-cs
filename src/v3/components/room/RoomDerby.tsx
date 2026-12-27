// O confronto entre os dois: placar geral, amistoso, plano escondido e a história de cada jogo.
import { useState } from "react";
import type { DuelOrders, DuelStyle } from "../../engine/career/room/state";
import type { MapId } from "../../types";
import { MAP_IDS } from "../../data/maps";
import { mapDisplayName } from "../../engine/career";
import { formatDecimal, td } from "../../i18n";
import type { DuelRow } from "../../engine/career/room/panel";
import type { View } from "./view";

const STYLES: DuelStyle[] = ["PADRAO", "AGRESSIVO", "LENTO", "ANTI_STRAT"];
const FORMATS = [1, 3, 5] as const;

export default function RoomDerby({ panel, friend, busy, act, t }: View) {
  const { h2h } = panel, [bestOf, setBestOf] = useState<(typeof FORMATS)[number]>(3), [orders, set] = useState<DuelOrders>(panel.orders), [saved, keep] = useState(false);
  const open = panel.duels.find((d) => d.status === "ABERTO"), played = panel.duels.filter((d) => d.score);
  const change = (next: Partial<DuelOrders>) => { set({ ...orders, ...next }); keep(false); };
  const choose = (key: "bans" | "picks", label: string) => (
    <label className="sala-field">
      <span>{label}</span>
      <select value={orders[key][0] ?? ""} onChange={(e) => change({ [key]: e.target.value ? [e.target.value as MapId] : [] })}>
        <option value="">{t.duel.auto}</option>
        {MAP_IDS.map((id) => <option key={id} value={id} disabled={orders[key === "bans" ? "picks" : "bans"][0] === id}>{mapDisplayName(id)}</option>)}
      </select>
    </label>
  );
  return (
    <>
      <div className="sala-h2h">
        <span>{panel.club.name}</span>
        <strong>{h2h.wins}<span>×</span>{h2h.losses}</strong>
        <span>{panel.friend.name}</span>
        <dl>
          <div><dt>{t.duel.official}</dt><dd>{t.duel.record(...h2h.official)}</dd></div>
          <div><dt>{t.duel.maps}</dt><dd>{t.duel.record(...h2h.maps)}</dd></div>
        </dl>
      </div>
      <div className="sala-cols" data-even>
        <div className="sala-block">
          <h2>{t.duel.plan}</h2>
          <p>{t.duel.planNote}</p>
          <div className="sala-form">{choose("bans", t.duel.ban)}{choose("picks", t.duel.pick)}</div>
          <div className="sala-options" role="group" aria-label={t.duel.style}>
            {STYLES.map((s) => <button key={s} className="fm-choice" aria-pressed={orders.style === s} onClick={() => change({ style: s })}>{t.duel.styles[s]}</button>)}
          </div>
          <p className="sala-hint">{t.duel.beats[orders.style]}</p>
          <button className="fm-choice" disabled={busy || saved || JSON.stringify(orders) === JSON.stringify(panel.orders)} onClick={() => void act("ordem", { command: { type: "ORDENS", orders } }).then((f) => keep(!f))}>{t.duel.save}</button>
        </div>
        <div className="sala-block">
          <h2>{t.duel.friendly}</h2>
          <p>{t.duel.note}</p>
          {open ? (
            <>
              <p className="sala-note">{open.mine ? t.duel.open : t.duel.got(open.bestOf)}</p>
              <div className="sala-acts">
                {open.mine ? <button className="fm-choice" disabled={busy} onClick={() => void act("desafio", { id: open.id, reply: "RETIRAR" })}>{t.duel.cancel}</button> : (
                  <>
                    <button className="fm-cta" disabled={busy} onClick={() => void act("desafio", { id: open.id, reply: "ACEITAR", orders })}>{t.duel.accept}</button>
                    <button className="fm-choice" disabled={busy} onClick={() => void act("desafio", { id: open.id, reply: "RECUSAR" })}>{t.duel.refuse}</button>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="sala-options" role="group" aria-label={t.duel.bestOf}>{FORMATS.map((n) => <button key={n} className="fm-choice" aria-pressed={bestOf === n} onClick={() => setBestOf(n)}>{t.semana.bestOf(n)}</button>)}</div>
              <button className="fm-cta" disabled={busy} onClick={() => void act("desafiar", { bestOf, orders })}>{t.duel.play}</button>
            </>
          )}
        </div>
      </div>
      <div className="sala-block">
        <h2>{t.duel.history}</h2>
        {played.length ? <ol className="sala-duels">{played.map((d, i) => <Duel key={d.id} d={d} first={!i} friend={friend.nick} t={t} />)}</ol> : <p className="sala-empty">{t.duel.never}</p>}
      </div>
    </>
  );
}

function Duel({ d, first, friend, t }: { d: DuelRow; first: boolean; friend: string; t: View["t"] }) {
  const who = (by: "EU" | "AMIGO" | null) => (by === "EU" ? t.duel.you : friend);
  // Melhor de um conta em rounds, como no placar de verdade.
  const [us, them] = d.bestOf === 1 ? d.maps![0].score : d.score!;
  return (
    <li data-won={d.score![0] > d.score![1] || undefined}>
      <details open={first}>
        <summary><b>{us}:{them}</b><span>{d.event ? td(d.event) : t.duel.friendly}<small>{t.week(d.season, d.week)}</small></span><small>{t.semana.bestOf(d.bestOf)}</small></summary>
        <div className="sala-duel">
          <ul>{d.maps!.map((m) => <li key={m.mapId} data-won={m.score[0] > m.score[1] || undefined}><span>{mapDisplayName(m.mapId)}</span><b>{m.score[0]}:{m.score[1]}</b></li>)}</ul>
          <div>
            <p><b>{t.duel.veto}</b> {d.steps!.map((s) => (s.by ? `${who(s.by)} ${s.action === "BAN" ? t.duel.ban2 : t.duel.pick2} ${mapDisplayName(s.mapId)}` : `${t.duel.decider}: ${mapDisplayName(s.mapId)}`)).join(" · ")}</p>
            <p><b>{t.duel.style}</b> {t.duel.you}: {t.duel.styles[d.styles![0]]} · {friend}: {t.duel.styles[d.styles![1]]}</p>
            <p>{t.duel.best(d.mvp!.nick, formatDecimal(d.mvp!.rating, 2))}</p>
          </div>
        </div>
      </details>
    </li>
  );
}
