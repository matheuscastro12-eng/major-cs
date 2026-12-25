import { useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { BoardNote } from "../../engine/career/types";
import { signed } from "./fmText";
import { weekOf } from "./fmWeek";
import { cash } from "./spotText";
import "./trustNotes.css";

/** Linhas à vista: o resto fica recolhido. */
const TOP = 3;

function Note({ n }: { n: BoardNote }) {
  const { t } = useI18n();
  const { rank, against, wins, series } = n,
    delta = signed(n.delta),
    money = `${n.balanceK < 0 ? "−" : ""}${cash(Math.abs(n.balanceK))}`;
  return (
    <li>
      <b className={n.delta < 0 ? "bad" : n.delta > 0 ? "good" : undefined}>{n.kind === "MES" && !n.delta ? t("board.nota.igual") : t(`board.nota.${n.kind}`, { delta })}</b>
      <small>
        {t("calendar.semana2", { week: weekOf(n.abs) })}
        {". "}
        {n.kind === "MES" ? t("board.nota.partes", { rank, expected: against, wins, series, money }) : n.kind === "VERMELHO" ? t("board.nota.devendo", { money }) : n.kind === "CORTE" ? t("board.nota.abaixo", { rank, start: against }) : t("board.nota.fechou", { rank })}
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
