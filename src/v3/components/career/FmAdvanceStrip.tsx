import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { AdvanceView } from "./advanceController";
import { dayFull, dayShort, dayStamp, noteText } from "./fmText";
import type { ManagerSave, SaveStatus } from "./managerSave";
import "./dayBar.css";

/** A semana em sete casas. A marca anda até o dia de hoje; a casa do jogo diz contra quem, e a do mercado, quando ele abre. */
export function WeekRuler({ s, match }: {
  s: F.FmCareerState;
  /** Pré-jogo, nas páginas que não falam dele: a casa do jogo vira o caminho. */
  match?: string;
}) {
  const { t } = useI18n(),
    { day, fixture } = F.getDayContext(s),
    rival = s.clubs.find((c) => c.id === fixture?.opponentId),
    opening = F.openingDay(s),
    open = !!rival && !!match;
  return (
    <ol className="fm-progress" aria-hidden={!open || undefined} style={{ "--day": day } as CSSProperties}>
      {/* Semana nova, marca nova: ela não varre a régua para trás. */}
      <li key={`semana-${F.absWeek(s)}`} className="fm-progress-now" aria-hidden="true" />
      {[0, 1, 2, 3, 4, 5, 6].map((d) => {
        const game = d === F.MATCH_DAY && !!rival,
          name = (
            <>
              <span>{dayShort(d)}</span>
              {game && <small>{rival.tag}</small>}
              {d === opening?.day && <small data-maybe={!opening.sure || undefined}>{t("desk.ruler")}</small>}
            </>
          );
        return (
          <li key={d} aria-hidden={!(game && open) || undefined} data-fixture={game || undefined} data-state={d < day ? "past" : d === day ? "now" : undefined}>
            {game && open ? <a href={match} aria-label={`${t("fm.match.preview")}: ${rival.name}`}>{name}</a> : name}
          </li>
        );
      })}
    </ol>
  );
}

/** Tempo de ler a última novidade depois que os dias param. Todas ficam em Últimos dias. */
const READ_MS = 4000;
/** A data e o torneio da semana. Com os dias correndo, o lugar do torneio diz o que o último deles trouxe. */
export function DayNow({ s, view, event, children }: { s: F.FmCareerState; view: AdvanceView; event: ReactNode; children?: ReactNode }) {
  const last = view.notes.at(-1)?.at,
    [read, close] = useState<number>(),
    fresh = last !== undefined && last !== read;
  useEffect(() => {
    if (!fresh || view.running) return;
    const end = setTimeout(() => close(last), READ_MS);
    return () => clearTimeout(end);
  }, [fresh, last, view.running]);
  return (
    <div className="fm-when" data-news={fresh || undefined}>
      {children}
      <small>{dayStamp(s)}</small>
      <b>{event}</b>
      {last !== undefined && (
        <ul className="fm-day-news" aria-hidden="true">
          {view.notes.filter((n) => n.at === last).map((n) => (
            <li key={`${n.at}-${n.code}-${n.refId ?? ""}`}>
              <b>{dayShort(n.at)}</b>
              {noteText(s, n)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Registro recolhido: dá para rever os dias depois da animação. */
export function DayLog({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const today = F.absDay(s),
    log = F.getDiary(s).log.filter((n) => n.at > today - 7 && n.at <= today);
  return (
    <details className="fm-day-log">
      <summary>{t("fm.advance.log")}</summary>
      {log.length ? (
        <ul className="fm-day-notes">
          {log.map((n, i) => (
            <li key={i}>
              <b>{dayShort(n.at)}</b> {noteText(s, n)}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("fm.advance.noNews")}</p>
      )}
    </details>
  );
}

const days = (t: ReturnType<typeof useI18n>["t"], count: number) =>
  t(count === 1 ? "fm.advance.days.one" : "fm.advance.days.other", { count });

/** O avanço para quem ouve a tela, e os avisos de gravação. */
export default function FmAdvanceStrip({
  s,
  view,
  save,
  status,
}: {
  s: F.FmCareerState;
  view: AdvanceView;
  save: ManagerSave;
  status: SaveStatus;
}) {
  const { t } = useI18n();
  const day = dayFull(F.getDiary(s).day);
  return (
    <>
      <p className="fm-sr" role="status">
        {view.running
          ? view.days <= 1
            ? t("fm.advance.started", { day })
            : ""
          : view.halt === "PAUSED" || view.halt === "LIMIT"
            ? `${days(t, view.days)}. ${t("fm.advance.resume", { day })}`
            : view.halt === "STOP" && view.days > 0
              ? t("fm.advance.stopped")
              : ""}
      </p>
      {status !== "SAVED" && (
        <div className="fm-save-alert" role="alert">
          <b>
            {t(status === "FAILED" ? "fm.advance.saveFailed" : status === "CONFLICT" ? "fm.advance.conflict" : "fm.advance.sessionNote", { day })}
          </b>
          {status === "CONFLICT" ? (
            <>
              <button onClick={save.reload}>{t("fm.advance.reload")}</button>
              <button onClick={save.keepMine}>{t("fm.advance.keepMine")}</button>
            </>
          ) : (
            <>
              <button onClick={save.retry}>{t("fm.advance.retry")}</button>
              {status === "FAILED" && <button onClick={save.keepSession}>{t("fm.advance.sessionOnly")}</button>}
            </>
          )}
        </div>
      )}
      {view.halt === "ERROR" && (
        <div className="fm-save-alert" role="alert">
          <b>{t("fm.advance.error")}</b>
          <a href="#carreira/hub">{t("fm.advance.home")}</a>
        </div>
      )}
    </>
  );
}
