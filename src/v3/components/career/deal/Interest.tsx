import type { CSSProperties } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { heatText } from "./dealText";

const STEPS = [0, 1, 2, 3, 4] as const;
const MOVED = { up: "mesa.moved.up", down: "mesa.moved.down", same: "mesa.moved.same" } as const;

/** Interesse e paciência do outro lado. A agulha anda com a causa ao lado; o contorno é o que a próxima proposta deve dar. */
export default function Interest({ heat, before, cause, none, forecast, patience }: {
  heat: F.TableHeat | null;
  /** Interesse antes da última resposta. */
  before: F.TableHeat | null;
  cause: string;
  /** O que dizer enquanto ninguém respondeu nada nosso. */
  none: string;
  forecast: readonly [worst: F.TableHeat, best: F.TableHeat] | null;
  /** null quando a conversa já acabou. */
  patience: number | null;
}) {
  const { t } = useI18n();
  const moved = heat === null || before === null || !cause ? null : heat > before ? "up" : heat < before ? "down" : "same";
  return (
    <div className="deal-interest">
      <div className="deal-heat" role="img" aria-label={`${t("mesa.interest")}: ${heat === null ? none : heatText(heat)}`}>
        {STEPS.map((step) => (
          <span
            key={step}
            data-on={(heat !== null && step <= heat) || undefined}
            data-now={step === heat || undefined}
            data-next={(forecast && step >= forecast[0] && step <= forecast[1]) || undefined}
          >
            {heatText(step)}
          </span>
        ))}
        {heat !== null && <span className="deal-needle" style={{ "--at": (heat + 0.5) / 5 } as CSSProperties} />}
      </div>
      <p className="deal-cause">
        <span data-dir={moved ?? undefined}>
          {heat === null ? none : moved ? t(MOVED[moved], { cause }) : cause}
        </span>
        {patience !== null && (
          <span className="deal-patience">
            {t("mesa.patience", { n: patience, total: F.TABLE_ROUNDS })}
            <span aria-hidden="true">
              {Array.from({ length: F.TABLE_ROUNDS }, (_, i) => (
                <span key={i} data-on={i < patience || undefined} />
              ))}
            </span>
          </span>
        )}
      </p>
    </div>
  );
}
