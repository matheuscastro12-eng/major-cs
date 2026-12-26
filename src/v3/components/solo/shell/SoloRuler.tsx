// A régua da semana: sete casas, a marca na de agora, e cada casa leva aonde aquilo acontece.
import type { CSSProperties } from "react";
import { useI18n } from "../../../i18n";
import { dayFull, dayShort } from "../../career/fmText";
import type { SoloDay } from "./soloDays";
import "../../career/dayBar.css";

export default function SoloRuler({ week, now, days, rival }: {
  /** Semana nova, marca nova: ela não varre a régua para trás. */
  week: number;
  now: number;
  days: SoloDay[];
  /** A sigla de quem está do outro lado no sábado. */
  rival?: string;
}) {
  const { t } = useI18n();
  return (
    <ol className="fm-progress pro-ruler" aria-label={t("rp.shell.ruler")} style={{ "--day": now } as CSSProperties}>
      <li key={`semana-${week}`} className="fm-progress-now" aria-hidden="true" />
      {days.map(({ what, state, href }, i) => (
        <li key={i} data-what={what} data-day={state} data-state={state === "now" ? "now" : undefined}>
          <a href={href} aria-current={state === "now" ? "step" : undefined} aria-label={`${dayFull(i)}: ${t(`rp.shell.d.${what}`)}${what === "JOGO" && rival ? ` (${rival})` : ""}, ${t(`rp.shell.s.${state}`)}`}>
            <span>{dayShort(i)}</span>
            <small>{what === "JOGO" && rival ? rival : t(`rp.shell.d.${what}`)}</small>
          </a>
        </li>
      ))}
    </ol>
  );
}
