// Lance, proposta a quem está livre e multa: o mesmo formulário, com o que cada um pede.
import { useState } from "react";
import type { Failure } from "./roomClient";
import Sheet from "./Sheet";
import type { View } from "./view";
import { failText } from "./roomText";
import { formatMoneyK } from "../../i18n";

export interface Target { kind: "LANCE" | "LIVRE" | "MULTA"; playerId: string; nick: string; cashK: number; salaryK: number }

export default function OfferSheet({ target, close, act, busy, t, freeK }: Pick<View, "act" | "busy" | "t"> & { target: Target; close: () => void; freeK: number }) {
  const { kind, nick, playerId } = target;
  const [cash, setCash] = useState(String(target.cashK)), [salary, setSalary] = useState(String(target.salaryK)), [months, setMonths] = useState(24), [failure, fail] = useState<Failure | null>(null);
  const send = async () => {
    const failed = await act("propor", { offer: { kind, playerId, terms: { cashK: kind === "LIVRE" ? 0 : Number(cash), salaryK: Number(salary), months } } });
    if (failed) fail(failed); else close();
  };
  const title = kind === "LANCE" ? t.market.bidTitle(nick) : kind === "LIVRE" ? t.market.signTitle(nick) : t.market.raidTitle(nick);
  return (
    <Sheet title={title} close={close} submit={() => void send()} foot={<><button type="button" className="fm-choice" onClick={close}>{t.cancel}</button><button className="fm-cta" disabled={busy}>{t.market.send}</button></>}>
      <p>{kind === "MULTA" ? t.market.raidNote : t.market.sealed}</p>
      <div className="sala-form">
        {kind !== "LIVRE" && (
          <label className="sala-field"><span>{t.market.cash}</span><input type="number" inputMode="numeric" required min={target.cashK} max={Math.max(freeK, target.cashK)} step={1} value={cash} onChange={(e) => setCash(e.target.value)} /><small>{t.market.atLeast(formatMoneyK(target.cashK))}</small></label>
        )}
        <label className="sala-field"><span>{t.market.salary}</span><input type="number" inputMode="numeric" required min={target.salaryK} max={5000} step={1} value={salary} onChange={(e) => setSalary(e.target.value)} /><small>{t.market.atLeast(formatMoneyK(target.salaryK))}</small></label>
        <label className="sala-field"><span>{t.squad.length}</span><select value={months} onChange={(e) => setMonths(Number(e.target.value))}>{[12, 24, 36].map((m) => <option key={m} value={m}>{t.months(m)}</option>)}</select></label>
      </div>
      <p className="sala-free">{t.squad.free}: <b>{formatMoneyK(freeK)}</b></p>
      {failure && <p className="sala-note" data-tone="bad" role="alert">{failText(t, failure)}</p>}
    </Sheet>
  );
}
