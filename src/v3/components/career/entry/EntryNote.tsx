// A inscrição na Visão Geral: o que a escolha desta semana rendeu e o caminho curto até a próxima semana com mais de um evento aberto.
import { useMemo } from "react";
import * as F from "../../../engine/career/fmCareer";
import { td, useI18n } from "../../../i18n";
import { fmHref } from "../fmRoutes";
import { resultText } from "./entryText";

/** `after`: a semana que a tela já mostra com o próprio caminho. */
export default function EntryNote({ s, after = s.week }: { s: F.FmCareerState; after?: number }) {
  const { t } = useI18n(),
    next = useMemo(() => F.nextChoice(s, after), [s, after]),
    outcome = resultText(s, s.week);
  return (
    <>
      {outcome && <p className="fm-cup-cut">{outcome}</p>}
      {next && (
        <p className="fm-cup-cut">
          <a href={fmHref("calendario", String(next.week))}>{t("entry.next", { week: next.week, count: next.count, event: next.event ? td(next.event.name) : t("entry.at.home") })}</a>
        </p>
      )}
    </>
  );
}
