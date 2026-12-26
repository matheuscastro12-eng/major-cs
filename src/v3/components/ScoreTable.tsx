import type { ReactNode } from "react";
import { formatNumber, useI18n } from "../i18n";

export interface ScoreLine {
  id: string;
  kills?: number;
  assists?: number;
  deaths?: number;
  /** Ausente em relatório de save antigo. */
  hs?: number;
  adr: number;
  kast?: number;
  impact?: number;
  clutches?: number;
  rating: number;
}

interface Column<T> { head: ReactNode; title?: string; cell: (l: T) => ReactNode; diff?: (l: T) => number }

/** A tabela de um time. `tab` é o placar do TAB, com quem abateu mais em cima; sem ele, o desempenho, do maior rating ao menor. */
export default function ScoreTable<T extends ScoreLine>({ head, lines, name, tab = true }: { head: ReactNode; lines: T[]; name: (line: T) => ReactNode; tab?: boolean }) {
  const { t } = useI18n();
  const num = (n: number, digits: number) => formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    has = (key: keyof ScoreLine) => lines.some((l) => l[key] !== undefined),
    diffOf = (l: T) => (l.kills ?? 0) - (l.deaths ?? 0),
    adr: Column<T> = { head: t("roster.adr"), cell: (l) => num(l.adr, 1) },
    rating: Column<T> = { head: t("ut.rating"), cell: (l) => num(l.rating, 2) },
    columns: Column<T>[] = tab
      ? [
          { head: "K", title: t("tab.kills"), cell: (l) => l.kills },
          { head: "A", title: t("tab.assists"), cell: (l) => l.assists },
          { head: "D", title: t("tab.deaths"), cell: (l) => l.deaths },
          { head: "+/−", title: t("tab.diff"), diff: diffOf, cell: (l) => `${diffOf(l) > 0 ? "+" : diffOf(l) < 0 ? "−" : ""}${Math.abs(diffOf(l))}` },
          ...(has("hs") ? [{ head: "HS", title: t("tab.hs"), cell: (l: T) => (l.hs === undefined ? "" : `${l.hs}%`) }] : []),
          adr, rating,
        ]
      : [
          ...(has("kills") ? [{ head: "K/D", cell: (l: T) => `${l.kills}/${l.deaths}` }] : []),
          ...(has("clutches") ? [{ head: "1vX", title: t("hltv.clutches"), cell: (l: T) => l.clutches }] : []),
          adr,
          ...(has("kast") ? [{ head: "KAST", cell: (l: T) => `${num(l.kast!, 0)}%` }] : []),
          ...(has("impact") ? [{ head: t("hltv.impact"), cell: (l: T) => num(l.impact!, 2) }] : []),
          rating,
        ];
  const rows = [...lines].sort((a, b) => (tab ? (b.kills ?? 0) - (a.kills ?? 0) || b.adr - a.adr : b.rating - a.rating));
  return (
    <table className={tab ? "tab-score" : "tab-form"}>
      <thead>
        <tr>
          <th scope="col">{head}</th>
          {columns.map((c, i) => <th key={i} scope="col">{c.title ? <abbr title={c.title}>{c.head}</abbr> : c.head}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.id}>
            <th scope="row">{name(l)}</th>
            {columns.map((c, i) => <td key={i} data-diff={(c.diff && Math.sign(c.diff(l))) || undefined}>{c.cell(l)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
