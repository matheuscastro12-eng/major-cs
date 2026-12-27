// O mercado que os dois disputam. Lance fechado: a tela só mostra o que é meu.
import { useMemo, useState } from "react";
import type { MarketRow } from "../../engine/career/room/panel";
import { formatMoneyK, td } from "../../i18n";
import { ROLE } from "../career/roles";
import Flag from "../Flag";
import { Logo } from "../PlayerJerseyPortrait";
import OfferSheet from "./OfferSheet";
import type { Target } from "./OfferSheet";
import { useMarket } from "./roomClient";
import type { View } from "./view";

const PAGE = 30;
const ROLES = ["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"] as const;

export default function RoomMarket({ panel, room, busy, act, t, code, token }: View & { code: string; token: string }) {
  const rows = useMarket(code, token, room.version);
  const [query, search] = useState(""), [role, setRole] = useState(""), [only, setOnly] = useState(true), [free, setFree] = useState(false), [count, more] = useState(PAGE), [target, open] = useState<Target | null>(null);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter((r) => (!role || r.role === role) && (!only || !r.blocked) && (!free || !r.clubId) && (!q || r.nick.toLowerCase().includes(q) || !!r.clubTag?.toLowerCase().includes(q)));
  }, [rows, query, role, only, free]);
  const mine = panel.offers.filter((o) => o.mine && o.kind !== "TROCA").reverse();
  const row = (r: MarketRow) => (
    <tr key={r.id}>
      <th scope="row"><Flag code={r.nationality} /><span><b>{r.nick}</b><small>{td(ROLE[r.role])} · {r.age}</small></span></th>
      <td data-num data-label={t.squad.ovr}><b>{r.overall}</b></td>
      <td className="sala-from">{r.clubId ? <><span className="sala-crest"><Logo id={r.clubId} /></span>{r.clubTag}</> : t.market.free}</td>
      <td data-num data-label={t.market.price}>{r.clubId ? formatMoneyK(r.askK) : "–"}</td>
      <td data-num data-label={t.squad.salary}>{formatMoneyK(r.salaryK)}</td>
      <td className="sala-acts">
        {r.blocked ? <small>{t.refusals[r.blocked]}</small>
          : <button className="fm-choice" disabled={busy} onClick={() => open({ kind: r.clubId ? "LANCE" : "LIVRE", playerId: r.id, nick: r.nick, cashK: r.askK, salaryK: r.salaryK })}>{t.market.bid}</button>}
      </td>
    </tr>
  );
  return (
    <>
      <div className="sala-block">
        <h2>{t.market.open(panel.market.openOffers, panel.market.maxOffers)}</h2>
        {mine.length ? (
          <ul className="sala-list">
            {mine.map((o) => (
              <li key={o.id}>
                <p><b>{o.nick ?? "–"}</b><small>{t.market.kind[o.kind]} · {t.market.worth(formatMoneyK(o.terms.cashK), formatMoneyK(o.terms.salaryK), o.terms.months)}</small></p>
                <span data-status={o.status}>{t.market.status[o.status]}</span>
                {o.status === "ABERTA" && <button className="fm-choice" disabled={busy} onClick={() => void act("retirar", { id: o.id })}>{t.market.withdraw}</button>}
                {o.note && <small className="sala-why">{t.refusals[o.note]}</small>}
              </li>
            ))}
          </ul>
        ) : <p className="sala-empty">{t.market.noOffers}</p>}
      </div>
      <div className="sala-block">
        <h2>{t.market.title}</h2>
        <p>{panel.market.closed ? t.market.closed : t.market.lead} {t.squad.free}: <b>{formatMoneyK(panel.money.freeK)}</b></p>
        <div className="sala-filters">
          <input type="search" value={query} onChange={(e) => { search(e.target.value); more(PAGE); }} placeholder={t.market.search} aria-label={t.market.search} />
          <select value={role} aria-label={t.squad.role} onChange={(e) => { setRole(e.target.value); more(PAGE); }}><option value="">{t.market.all}</option>{ROLES.map((r) => <option key={r} value={r}>{td(ROLE[r])}</option>)}</select>
          <label><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> {t.market.only}</label>
          <label><input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> {t.market.freeOnly}</label>
        </div>
        {!rows ? <p className="sala-empty" role="status">{t.market.loading}</p> : !shown.length ? <p className="sala-empty">{t.market.none}</p> : (
          <table className="sala-table sala-market">
            <thead><tr><th scope="col">{t.squad.player}</th><th scope="col" data-num>{t.squad.ovr}</th><th scope="col">{t.semana.club}</th><th scope="col" data-num>{t.market.price}</th><th scope="col" data-num>{t.squad.salary}</th><th scope="col"><span className="fm-sr">{t.squad.actions}</span></th></tr></thead>
            <tbody>{shown.slice(0, count).map(row)}</tbody>
          </table>
        )}
        {shown.length > count && <button className="fm-choice sala-more" onClick={() => more(count + PAGE)}>{t.market.more}</button>}
      </div>
      {target && <OfferSheet target={target} close={() => open(null)} act={act} busy={busy} t={t} freeK={panel.money.freeK} />}
    </>
  );
}
