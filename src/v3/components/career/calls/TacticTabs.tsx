import { useI18n } from "../../../i18n";
import { CALLS_SUB, fmHref } from "../fmRoutes";
import "./calls.css";

/** Jogadas e chamadas: as duas metades de Tática e treino. */
export default function TacticTabs({ on }: { on: "PLAYS" | "CALLS" }) {
  const { t } = useI18n();
  return (
    <nav className="cl-tabs" aria-label={t("career.taticaETreino")}>
      <a href={fmHref("tatica")} aria-current={on === "PLAYS" ? "page" : undefined}>{t("calls.tabPlays")}</a>
      <a href={fmHref("staff", CALLS_SUB)} aria-current={on === "CALLS" ? "page" : undefined}>{t("calls.tab")}</a>
    </nav>
  );
}
