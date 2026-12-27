// O elenco do amigo: pagar a multa de um jogador, ou propor uma troca e responder à dele.
import { useState } from "react";
import type { OfferRow, SeatPanel } from "../../engine/career/room/panel";
import { formatMoneyK, td } from "../../i18n";
import { ROLE } from "../career/roles";
import Portrait from "../PlayerJerseyPortrait";
import OfferSheet from "./OfferSheet";
import type { Target } from "./OfferSheet";
import Sheet from "./Sheet";
import type { Failure } from "./roomClient";
import { failText } from "./roomText";
import type { View } from "./view";

type Draft = { give: string[]; want: string[]; cashK: number; answers?: string };
const nicks = (panel: SeatPanel, ids: string[] = []) => ids.map((id) => [...panel.squad, ...panel.friend.squad].find((p) => p.id === id)?.nick).filter(Boolean).join(", ");

export default function RoomFriend({ panel, busy, act, t }: View) {
  const [target, raid] = useState<Target | null>(null), [draft, trade] = useState<Draft | null>(null);
  const open = panel.offers.filter((o) => o.kind === "TROCA" && o.status === "ABERTA");
  const hunting = new Set(panel.offers.filter((o) => o.mine && o.kind === "MULTA" && o.status === "ABERTA").map((o) => o.playerId));
  // A troca conta de quem a fez: na recebida, os lados se invertem.
  const sides = (o: OfferRow) => (o.mine ? { give: o.terms.giveIds, want: o.terms.wantIds, cashK: o.terms.cashK } : { give: o.terms.wantIds, want: o.terms.giveIds, cashK: -o.terms.cashK });
  return (
    <>
      <div className="sala-block">
        <div className="sala-row-head"><h2>{t.friend.offers}</h2><button className="fm-choice" disabled={busy} onClick={() => trade({ give: [], want: [], cashK: 0 })}>{t.friend.trade}</button></div>
        {open.length ? (
          <ul className="sala-list">
            {open.map((o) => {
              const { give, want, cashK } = sides(o);
              return (
                <li key={o.id}>
                  <p>
                    <b>{o.mine ? t.friend.sent : t.friend.got}</b>
                    <small>{t.friend.give}: {nicks(panel, give) || t.friend.nobody} · {t.friend.want}: {nicks(panel, want) || t.friend.nobody}{cashK !== 0 && ` · ${cashK > 0 ? t.friend.youPay(formatMoneyK(cashK)) : t.friend.youGet(formatMoneyK(-cashK))}`}</small>
                  </p>
                  {o.mine ? <button className="fm-choice" disabled={busy} onClick={() => void act("retirar", { id: o.id })}>{t.market.withdraw}</button> : (
                    <div className="sala-acts">
                      <button className="fm-choice" data-main disabled={busy} onClick={() => void act("responder", { id: o.id, reply: "ACEITAR" })}>{t.friend.accept}</button>
                      <button className="fm-choice" disabled={busy} onClick={() => trade({ give: give ?? [], want: want ?? [], cashK, answers: o.id })}>{t.friend.counter}</button>
                      <button className="fm-choice" disabled={busy} onClick={() => void act("responder", { id: o.id, reply: "RECUSAR" })}>{t.friend.refuse}</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <p className="sala-empty">{t.friend.none}</p>}
      </div>
      <div className="sala-block">
        <h2>{t.friend.title(panel.friend.name)}</h2>
        <table className="sala-table sala-rival">
          <thead><tr><th scope="col">{t.squad.player}</th><th scope="col" data-num>{t.squad.ovr}</th><th scope="col" data-num>{t.squad.salary}</th><th scope="col"><span className="fm-sr">{t.squad.actions}</span></th></tr></thead>
          <tbody>
            {[...panel.friend.squad].sort((a, b) => Number(b.isStarter) - Number(a.isStarter) || b.overall - a.overall).map((p) => (
              <tr key={p.id} data-bench={!p.isStarter || undefined}>
                <th scope="row"><Portrait nick={p.nick} playerId={p.id} displayClubId={panel.friend.id} size="sm" /><span><b>{p.nick}</b><small>{td(ROLE[p.role])} · {p.isStarter ? t.squad.starter : t.squad.bench}</small></span></th>
                <td data-num data-label={t.squad.ovr}><b>{p.overall}</b></td>
                <td data-num data-label={t.squad.salary}>{formatMoneyK(p.salaryK)}</td>
                <td className="sala-acts">
                  {hunting.has(p.id) ? <small>{t.friend.raidSent}</small> : p.raidBlocked && <small>{t.refusals[p.raidBlocked]}</small>}
                  <button className="fm-choice" disabled={busy || !!p.raidBlocked} onClick={() => raid({ kind: "MULTA", playerId: p.id, nick: p.nick, cashK: p.raidK, salaryK: p.salaryK })}>{t.friend.raid(formatMoneyK(p.raidK))}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {target && <OfferSheet target={target} close={() => raid(null)} act={act} busy={busy} t={t} freeK={panel.money.freeK} />}
      {draft && <Trade start={draft} close={() => trade(null)} panel={panel} act={act} busy={busy} t={t} />}
    </>
  );
}

function Trade({ start, close, panel, act, busy, t }: Pick<View, "panel" | "act" | "busy" | "t"> & { start: Draft; close: () => void }) {
  const [give, setGive] = useState(start.give), [want, setWant] = useState(start.want), [cash, setCash] = useState(String(start.cashK)), [failure, fail] = useState<Failure | null>(null);
  const send = async () => {
    const offer = { kind: "TROCA", terms: { cashK: Number(cash) || 0, salaryK: 0, months: 0, giveIds: give, wantIds: want } };
    const failed = await (start.answers ? act("responder", { id: start.answers, reply: "CONTRAPROPOR", offer }) : act("propor", { offer }));
    if (failed) fail(failed); else close();
  };
  const list = (title: string, squad: { id: string; nick: string; overall: number }[], on: string[], set: (ids: string[]) => void) => (
    <fieldset>
      <legend>{title}</legend>
      {squad.map((p) => <label key={p.id}><input type="checkbox" checked={on.includes(p.id)} disabled={!on.includes(p.id) && on.length >= 3} onChange={(e) => set(e.target.checked ? [...on, p.id] : on.filter((x) => x !== p.id))} /> {p.nick} <small>{p.overall}</small></label>)}
    </fieldset>
  );
  const empty = !give.length && !want.length;
  return (
    <Sheet title={t.friend.tradeTitle} close={close} submit={() => void send()} foot={<><button type="button" className="fm-choice" onClick={close}>{t.cancel}</button><button className="fm-cta" disabled={busy || empty}>{t.friend.send}</button></>}>
      <div className="sala-trade">{list(t.friend.give, panel.squad, give, setGive)}{list(t.friend.want, panel.friend.squad, want, setWant)}</div>
      <label className="sala-field"><span>{t.friend.cash}</span><input type="number" step={1} value={cash} onChange={(e) => setCash(e.target.value)} /><small>{t.friend.cashHint}</small></label>
      {empty && <p className="sala-empty">{t.friend.nothing}</p>}
      {failure && <p className="sala-note" data-tone="bad" role="alert">{failText(t, failure)}</p>}
    </Sheet>
  );
}
