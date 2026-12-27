// O meu clube: elenco e contratos, treino da semana, comissão e dinheiro.
import { useState } from "react";
import type { SquadRow } from "../../engine/career/room/panel";
import { formatDecimal, formatMoneyK, td } from "../../i18n";
import { ROLE } from "../career/roles";
import Portrait from "../PlayerJerseyPortrait";
import Sheet from "./Sheet";
import type { Failure } from "./roomClient";
import { failText } from "./roomText";
import type { View } from "./view";

const FOCUS = ["MAPA", "UTILITARIO", "RETAKE", "MIRA", "ANTI_ECO", "DESCANSO"] as const;

export default function RoomSquad({ panel, busy, act, t }: View) {
  const [ask, open] = useState<{ kind: "RENOVAR" | "DISPENSAR"; p: SquadRow } | null>(null);
  const order = (command: Record<string, unknown>) => act("ordem", { command });
  const { money } = panel;
  const hunted = new Set(panel.offers.filter((o) => !o.mine && o.kind === "MULTA" && o.status === "ABERTA").map((o) => o.playerId));
  return (
    <>
      <dl className="sala-money">
        {([[t.squad.money, money.balanceK], [t.squad.free, money.freeK], [t.squad.reserved, money.reservedK], [t.squad.payroll, money.payrollK], [t.squad.sponsor, money.sponsorK]] as const).map(([label, k]) => <div key={label}><dt>{label}</dt><dd>{formatMoneyK(k)}</dd></div>)}
        <div><dt>{t.squad.confidence}</dt><dd>{panel.confidence}%</dd></div>
      </dl>
      <div className="sala-block">
        <h2>{t.squad.title}</h2>
        <table className="sala-table sala-squad">
          <thead><tr><th scope="col">{t.squad.player}</th><th scope="col" data-num>{t.squad.ovr}</th><th scope="col" data-num>{t.squad.form}</th><th scope="col" data-num>{t.squad.morale}</th><th scope="col" data-num>{t.squad.fatigue}</th><th scope="col">{t.squad.contract}</th><th scope="col"><span className="fm-sr">{t.squad.actions}</span></th></tr></thead>
          <tbody>
            {[...panel.squad].sort((a, b) => Number(b.isStarter) - Number(a.isStarter) || b.overall - a.overall).map((p) => (
              <tr key={p.id} data-bench={!p.isStarter || undefined} data-hot={hunted.has(p.id) || undefined}>
                <th scope="row"><Portrait nick={p.nick} playerId={p.id} displayClubId={panel.club.id} size="sm" /><span><b>{p.nick}</b><small>{td(ROLE[p.role])} · {p.isStarter ? t.squad.starter : t.squad.bench}</small></span></th>
                <td data-num data-label={t.squad.ovr}><b>{p.overall}</b></td>
                <td data-num data-label={t.squad.form}>{formatDecimal(p.rating, 2)}</td>
                <td data-num data-label={t.squad.morale}>{p.morale}</td>
                <td data-num data-label={t.squad.fatigue}>{p.fatigue}</td>
                <td data-label={t.squad.contract} data-tone={p.contractMonths <= 3 ? "bad" : undefined}>{t.squad.months(p.contractMonths)}<small>{formatMoneyK(p.salaryK)}</small></td>
                <td className="sala-acts">
                  <button className="fm-choice" disabled={busy} onClick={() => void order({ type: "TITULAR", playerId: p.id })}>{p.isStarter ? t.squad.swap : t.squad.promote}</button>
                  <button className="fm-choice" disabled={busy || p.loaned} onClick={() => open({ kind: "RENOVAR", p })}>{t.squad.renew}</button>
                  <button className="fm-choice" disabled={busy || !p.canRelease} onClick={() => open({ kind: "DISPENSAR", p })}>{t.squad.release}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sala-cols" data-even>
        <div className="sala-block">
          <h2>{t.squad.training}</h2>
          <div className="sala-options" role="group" aria-label={t.squad.training}>
            {FOCUS.map((f) => <button key={f} className="fm-choice" aria-pressed={panel.training === f} disabled={busy} onClick={() => void order({ type: "TREINO", focus: f })}>{t.squad.focus[f]}</button>)}
          </div>
        </div>
        <div className="sala-block">
          <h2>{t.squad.staff}</h2>
          <ul className="sala-list">
            {panel.staff.map((s) => (
              <li key={s.role}>
                <p><b>{t.squad.staffRole[s.role]}</b><small>{t.squad.level(s.level)}</small></p>
                {s.costK === null ? <small>{t.squad.top}</small> : <button className="fm-choice" disabled={busy || s.costK > money.freeK} onClick={() => void order({ type: "COMISSAO", role: s.role })}>{s.level ? t.squad.upgrade(formatMoneyK(s.costK)) : t.squad.hire(formatMoneyK(s.costK))}</button>}
              </li>
            ))}
          </ul>
        </div>
      </div>
      {ask?.kind === "RENOVAR" && <Renew p={ask.p} close={() => open(null)} act={act} busy={busy} t={t} />}
      {ask?.kind === "DISPENSAR" && (
        <Sheet title={t.squad.releaseTitle(ask.p.nick)} close={() => open(null)} submit={() => void order({ type: "DISPENSAR", playerId: ask.p.id }).then(() => open(null))}
          foot={<><button type="button" className="fm-choice" onClick={() => open(null)}>{t.cancel}</button><button className="fm-choice" data-danger disabled={busy}>{t.squad.release}</button></>}>
          <p>{t.squad.releaseBody(formatMoneyK(ask.p.severanceK))}</p>
        </Sheet>
      )}
    </>
  );
}

function Renew({ p, close, act, busy, t }: Pick<View, "act" | "busy" | "t"> & { p: SquadRow; close: () => void }) {
  const [months, setMonths] = useState<12 | 24>(24), [salary, setSalary] = useState(String(p.renewal[24])), [failure, fail] = useState<Failure | null>(null);
  const sign = async () => {
    const failed = await act("ordem", { command: { type: "RENOVAR", playerId: p.id, salaryK: Number(salary), months } });
    if (failed) fail(failed); else close();
  };
  return (
    <Sheet title={t.squad.renewTitle(p.nick)} close={close} submit={() => void sign()} foot={<><button type="button" className="fm-choice" onClick={close}>{t.cancel}</button><button className="fm-cta" disabled={busy}>{t.squad.confirm}</button></>}>
      <p>{t.squad.ask(formatMoneyK(p.renewal[months]))}</p>
      <div className="sala-form">
        <label className="sala-field"><span>{t.squad.length}</span><select value={months} onChange={(e) => { const m = Number(e.target.value) as 12 | 24; setMonths(m); setSalary(String(p.renewal[m])); }}>{([12, 24] as const).map((m) => <option key={m} value={m}>{t.months(m)}</option>)}</select></label>
        <label className="sala-field"><span>{t.squad.offer}</span><input type="number" inputMode="numeric" min={p.renewal[months]} max={5000} step={1} required value={salary} onChange={(e) => setSalary(e.target.value)} /></label>
      </div>
      {failure && <p className="sala-note" data-tone="bad" role="alert">{failText(t, failure)}</p>}
    </Sheet>
  );
}
