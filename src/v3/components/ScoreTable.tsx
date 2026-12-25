import type { ReactNode } from "react";
import { formatNumber, useI18n } from "../i18n";

export interface ScoreLine {
  id: string;
  kills: number;
  assists: number;
  deaths: number;
  /** Ausente em relatório de save antigo. */
  hs?: number;
  adr: number;
  rating: number;
}

/** O placar do TAB: quem abateu mais em cima. */
export default function ScoreTable<T extends ScoreLine>({ head, lines, name }: { head: ReactNode; lines: T[]; name: (line: T) => ReactNode }) {
  const { t } = useI18n();
  const num = (n: number, digits: number) => formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    hs = lines.some((l) => l.hs !== undefined);
  return (
    <table className="tab-score">
      <thead>
        <tr>
          <th scope="col">{head}</th>
          <th scope="col"><abbr title={t("tab.kills")}>K</abbr></th>
          <th scope="col"><abbr title={t("tab.assists")}>A</abbr></th>
          <th scope="col"><abbr title={t("tab.deaths")}>D</abbr></th>
          <th scope="col"><abbr title={t("tab.diff")}>+/−</abbr></th>
          {hs && <th scope="col"><abbr title={t("tab.hs")}>HS</abbr></th>}
          <th scope="col">{t("roster.adr")}</th>
          <th scope="col">{t("ut.rating")}</th>
        </tr>
      </thead>
      <tbody>
        {[...lines].sort((a, b) => b.kills - a.kills || b.adr - a.adr).map((l) => {
          const diff = l.kills - l.deaths;
          return (
            <tr key={l.id}>
              <th scope="row">{name(l)}</th>
              <td>{l.kills}</td>
              <td>{l.assists}</td>
              <td>{l.deaths}</td>
              <td data-diff={Math.sign(diff) || undefined}>{diff > 0 ? "+" : diff < 0 ? "−" : ""}{Math.abs(diff)}</td>
              {hs && <td>{l.hs === undefined ? "" : `${l.hs}%`}</td>}
              <td>{num(l.adr, 1)}</td>
              <td>{num(l.rating, 2)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
