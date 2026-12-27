import { useI18n, td } from "../../i18n";
/** Quadrado de forma: V, D ou sem dado. */
export function FormMark({ r }: { r: string | null }) {
  const { t } = useI18n();
  if (!r)
    return (
      <b className="fm-none" role="img" aria-label={t("common.semDados")}>
        –
      </b>
    );
  const won = r === "V",
    text = won ? t("ut.vitoria") : t("ut.derrota");
  return (
    <b className={won ? "V" : "D"} role="img" aria-label={td(text)} title={td(text)}>
      {won ? t("data.enum.v") : t("data.enum.d")}
    </b>
  );
}
