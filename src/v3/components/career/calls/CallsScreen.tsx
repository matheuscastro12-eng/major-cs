import { useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import { formatNumber, useI18n } from "../../../i18n";
import type { Side } from "../../../types";
import { loadKeys } from "../../callKeys";
import { dayFull, dayShort } from "../fmText";
import { trainingName } from "../plays/playText";
import { tenths } from "../prepText";
import TacticTabs from "./TacticTabs";
import "./calls.css";

/** A letra dela na partida. As de sempre moram no painel principal, e no CT a de reforçar tem uma por bomb. */
function lettersOf(key: F.DrillKey): string {
  const { side, call } = F.drillOfKey(key), keys = loadKeys();
  if (call === "ROTACIONAR") return side === "TR" ? keys.MAIN.Z : `${keys.MAIN.Z} / ${keys.MAIN.C}`;
  if (call === "FAKE") return side === "TR" ? keys.MAIN.C : keys.MAIN.B;
  if (call === "SEGURAR_BOMB") return keys.MAIN.V;
  const own = [call, `${call}_A`, `${call}_B`].flatMap((id) => keys[side][id] ?? []);
  return `${keys.MAIN.BOOK} + ${own.join(" / ")}`;
}

/** O treino das chamadas do meio do round: quanto o time domina cada uma, o que muda ao treinar, e o dia que ensaia. */
export default function CallsScreen({ s, set, initial = "" }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; initial?: string }) {
  const { t } = useI18n(),
    [on, pick] = useState<F.DrillKey>(F.isDrillKey(initial) ? (initial as F.DrillKey) : "EXECUTAR"),
    level = Math.round(F.callLevel(s, on)),
    then = F.nextLesson(s, on),
    now = F.forecast(s, level),
    after = F.forecast(s, then),
    { blocks } = F.getWeeklySchedule(s),
    open = F.openDays(s),
    booked = F.callDays(s, on),
    /** O que cada dia livre passa a somar no próximo jogo, se ele virar ensaio desta chamada. */
    cost = (() => {
      const base = F.isWeekClosed(s) ? null : F.weekWorth(s);
      return blocks.map((_, i) => (base && (open as number[]).includes(i) ? F.weekChange(base, F.weekWorth(F.setTrainingBlock(s, i, F.callBlock(on)))!) : null));
    })(),
    seconds = (v: number) => t("calls.seconds", { sec: formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  return (
    <div className="cl-page">
      <div className="cl-head">
        <h1>{t("career.taticaETreino")}</h1>
        <TacticTabs on="CALLS" />
        <p>{t("calls.lead")}</p>
      </div>
      <div className="cl-stage">
        {(["TR", "CT"] as const).map((side: Side) => (
          <section key={side} className="cl-list" data-side={side}>
            <h2>{t(side === "TR" ? "calls.bookTR" : "calls.bookCT")}</h2>
            <ul>
              {F.DRILLED_CALLS[side].map((call) => {
                const key = F.drillKey(side, call) as F.DrillKey, value = Math.round(F.callLevel(s, key)), days = F.callDays(s, key);
                return (
                  <li key={key}>
                    <button type="button" aria-pressed={key === on} onClick={() => pick(key)}>
                      <span>{t(`calls.name.${key}`)}{days.length > 0 && <small> {days.map((d) => dayShort(d)).join(", ")}</small>}</span>
                      <b>{value}</b>
                      <i aria-hidden="true"><em style={{ transform: `scaleX(${value / 100})` }} /></i>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <section className="cl-detail" aria-live="polite">
          <h2>{t(`calls.name.${on}`)}</h2>
          <p>{t(`calls.does.${on}`)}</p>
          <dl className="cl-when">
            <div data-tone="good"><dt>{t("calls.goodWhen")}</dt><dd>{t(`calls.good.${on}`)}</dd></div>
            <div data-tone="bad"><dt>{t("calls.badWhen")}</dt><dd>{t(`calls.bad.${on}`)}</dd></div>
          </dl>
          <dl className="cl-figs">
            <div><dt>{t("calls.level")}</dt><dd><strong>{level}</strong> → {then}</dd></div>
            <div><dt>{t("calls.delay")}</dt><dd><strong>{seconds(now.delay)}</strong> → {seconds(after.delay)}</dd></div>
            <div><dt>{t("calls.miss")}</dt><dd><strong>{now.miss}%</strong> → {after.miss}%</dd></div>
          </dl>
          <p className="cl-note">{t("calls.after")}</p>
          <h3>{t("calls.days")}</h3>
          <ol className="cl-days">
            {blocks.map((b, i) => {
              const day = i as F.FmWorkday, mine = booked.includes(day), gain = cost[i];
              return (
                <li key={i}>
                  <button type="button" aria-label={dayFull(day)} aria-pressed={mine} disabled={!(open as number[]).includes(i)} onClick={() => set(F.setTrainingBlock(s, i, mine ? { kind: "UTILITARIO" } : F.callBlock(on)))}>
                    <b>{dayShort(day)}</b>
                    <small>{trainingName(s, b)}</small>
                    {!mine && gain !== null && Math.abs(gain) >= 0.05 && <em data-bad={gain < 0 || undefined}>{tenths(gain)}</em>}
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="cl-note">{t("calls.forget")}</p>
          <p className="cl-keys">{t("calls.inMatch")} <kbd>{lettersOf(on)}</kbd></p>
        </section>
      </div>
    </div>
  );
}
