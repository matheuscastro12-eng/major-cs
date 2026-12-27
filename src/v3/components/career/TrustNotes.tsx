import { t, td, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { BoardNote } from "../../engine/career/types";
import { signed } from "./fmText";
import { weekOf } from "./fmWeek";
import { cash } from "./spotText";
import "./trustNotes.css";

/** Linhas à vista: o resto fica recolhido. */
const TOP = 3;

/** Os números de onde a linha saiu. */
function facts({ kind, rank, against, wins, series, balanceK, goal }: BoardNote): string {
  const money = `${balanceK < 0 ? "−" : ""}${cash(Math.abs(balanceK))}`;
  switch (kind) {
    case "MES": return t("board.nota.partes", { rank, expected: against, wins, series, money });
    case "VERMELHO": return t("board.nota.devendo", { money });
    case "CORTE": return t("board.nota.abaixo", { rank, start: against });
    case "VAGA": return t("board.nota.fechou", { rank });
    case "META":
    case "META_NAO": return goal ? `${goal.sponsor}: ${td(goal.label)}.` : "";
    case "CELULAR": return t("board.nota.celular");
    case "LINE": return t("board.nota.line");
    case "CEDO": return t("board.nota.seguidas", { weeks: F.EARLY_ASK.weeks });
    default: return t("board.nota.terminou", { rank });
  }
}

function Note({ n }: { n: BoardNote }) {
  const { t } = useI18n();
  return (
    <li>
      <b className={n.delta < 0 ? "bad" : n.delta > 0 ? "good" : undefined}>{t(`board.nota.${n.kind}`, { delta: n.delta ? signed(n.delta) : t("board.nota.igual") })}</b>
      <small>
        {t("calendar.semana2", { week: weekOf(n.abs) })}
        {". "}
        {facts(n)}
        {n.weighed && ` ${t(`board.nota.pesou.${n.weighed}`)}`}
      </small>
    </li>
  );
}

/** A conta da confiança: uma linha por mês, com as três partes que a diretoria olha, e os descontos que não vêm de partida. */
export function TrustNotes({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const notes = s.boardroom.notes ?? [],
    line = (n: BoardNote, i: number) => <Note key={`${n.kind}${n.abs}-${i}`} n={n} />;
  return (
    <div className="trust-notes">
      <h3>{t("board.nota.title")}</h3>
      <p>{t("board.nota.regra", { week: weekOf(F.nextReviewWeek(s)) })}</p>
      {notes.length > 0 && <ul>{notes.slice(0, TOP).map(line)}</ul>}
      {notes.length > TOP && (
        <details>
          <summary>{t("season.more", { n: notes.length - TOP })}</summary>
          <ul>{notes.slice(TOP).map(line)}</ul>
        </details>
      )}
    </div>
  );
}
