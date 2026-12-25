// A inscrição na Visão Geral: o caminho curto até a próxima semana com mais de um evento aberto, e o que a escolha desta semana rendeu.
import { useMemo } from "react";
import * as F from "../../../engine/career/fmCareer";
import { td, useI18n } from "../../../i18n";
import { fmHref } from "../fmRoutes";
import { resultText } from "./entryText";

/** Até onde olhar: mais longe que isso o ranking ainda muda a lista. */
const AHEAD = 3;

/** A próxima semana em que há o que escolher, com o evento de hoje e quantos estão abertos. */
export function nextChoice(s: F.FmCareerState): { week: number; event: F.EntryOption["event"]; count: number } | null {
  for (let week = s.week + 1; week <= s.week + AHEAD; week++) {
    const options = F.weekEntry(s, week)?.options ?? [],
      count = options.filter((o) => o.event).length;
    if (count > 1) return { week, count, event: options.find((o) => o.chosen)?.event ?? null };
  }
  return null;
}

export default function EntryNote({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    next = useMemo(() => nextChoice(s), [s]),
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
