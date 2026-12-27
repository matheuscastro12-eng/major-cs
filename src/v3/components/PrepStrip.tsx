import { formatNumber, td, useI18n } from "../i18n";
import type { Mood } from "../engine/nerves";
import type { PrepView } from "../engine/prep";
import NumberShift from "./motion/NumberShift";
import { CHOICE, SPEECHES, STYLE_LABEL } from "./coachText";

const MOOD = { SHAKEN: "live.mood.SHAKEN", FIGHT: "live.mood.FIGHT", LOOSE: "live.mood.LOOSE" } as const satisfies Record<Mood, string>;

/** O que a semana e o banco deixaram valendo. Cada ficha acende no momento em que pesa e guarda em quantos rounds deu certo. */
export function PrepStrip({ rows, result }: { rows: PrepView[]; result: "won" | "lost" | null }) {
  const { t } = useI18n();
  if (!rows.length) return null;
  const nameOf = ({ name }: PrepView): string => {
    if ("label" in name) return td(name.label);
    if ("choice" in name) return t(CHOICE[name.choice]);
    if ("mood" in name) return t(MOOD[name.mood]);
    if ("speech" in name) return t(SPEECHES.find(([id]) => id === name.speech)![1]);
    return t("live.prepStyle", { mine: t(STYLE_LABEL[name.mine]), rival: t(STYLE_LABEL[name.rival]) });
  };
  return (
    <ul className="gotv-prep" aria-label={t("live.prep")}>
      {rows.map((r) => (
        <li key={r.id} data-live={r.live || undefined} data-bad={(!r.open && r.pp < 0) || undefined} data-result={(r.counted && result) || undefined}>
          {r.open ? <b title={t("live.prepOpen")}>?</b> : <b>{(r.pp < 0 ? "−" : "+") + formatNumber(Math.abs(r.pp), { maximumFractionDigits: 1 })}</b>}
          <span>{nameOf(r)}</span>
          {r.left !== undefined ? <small>{t("live.prepUntil", { round: r.left })}</small> : r.total > 0 && <small><NumberShift value={r.won} bare />/<NumberShift value={r.total} bare /></small>}
        </li>
      ))}
    </ul>
  );
}
