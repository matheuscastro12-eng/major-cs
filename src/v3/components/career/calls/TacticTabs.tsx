import { useI18n } from "../../../i18n";
import { CALLS_SUB, fmHref, ROLES_SUB } from "../fmRoutes";
import "./calls.css";

/** Jogadas, chamadas e funções: as três partes de Tática e treino. */
export default function TacticTabs({ on }: { on: "PLAYS" | "CALLS" | "ROLES" }) {
  const { t } = useI18n();
  return (
    <nav className="cl-tabs" aria-label={t("career.taticaETreino")}>
      <a href={fmHref("tatica")} aria-current={on === "PLAYS" ? "page" : undefined}>{t("calls.tabPlays")}</a>
      <a href={fmHref("staff", CALLS_SUB)} aria-current={on === "CALLS" ? "page" : undefined}>{t("calls.tab")}</a>
      <a href={fmHref("staff", ROLES_SUB)} aria-current={on === "ROLES" ? "page" : undefined}>{t("funcao.tab")}</a>
    </nav>
  );
}
