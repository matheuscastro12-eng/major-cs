// O que sobra do primeiro dia nas outras telas: o caminho de volta à análise e o que cada jogador ouviu.
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { arrivalHref } from "../fmRoutes";
import { weekOf } from "../fmWeek";

/** No alto do Elenco: rever a análise ou, em save que nunca a viu, fazer a primeira. */
export function ReviewSquad({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  return <a href={arrivalHref("elenco")}>{t(typeof F.getDepth(s).firstDay?.day === "number" ? "chegada.rever" : "chegada.analisar")}</a>;
}

/** Na ficha, embaixo do contrato: ele ouviu que fica, e até quando isso vale. */
export function StayWord({ s, id }: { s: F.FmCareerState; id: string }) {
  const { t } = useI18n(),
    until = F.stayUntil(s, id);
  return until === null ? null : <p>{t("chegada.ouviu", { week: weekOf(until) })}</p>;
}
