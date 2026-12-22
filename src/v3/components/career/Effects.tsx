import { useI18n } from "../../i18n";

/** Efeito previsto junto da opção: vale igual para mouse, toque e teclado. */
export function Effects({ rows }: { rows: [string, number][] }) {
  const { t } = useI18n();
  return (
    <span className="fm-effects">
      {rows.length ? (
        rows.map(([k, v]) => (
          <span key={k} data-tone={v > 0 ? "up" : "down"}>
            {k} {v > 0 ? "+" : "−"}
            {Math.abs(v)}
          </span>
        ))
      ) : (
        <span>{t("inbox.semEfeitoPrevisto")}</span>
      )}
    </span>
  );
}
