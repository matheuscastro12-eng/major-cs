import { useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { AdvanceView } from "./advanceController";
import { dayFull, dayShort, noteText } from "./fmText";
import type { ManagerSave, SaveStatus } from "./managerSave";

/** Sete posições da semana: passado, hoje, o dia do jogo e o dia em que o mercado abre. */
export function WeekRuler({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const { day, fixture } = F.getDayContext(s),
    rival = s.clubs.find((c) => c.id === fixture?.opponentId),
    opening = F.openingDay(s);
  return (
    <ol className="fm-progress" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((d) => (
        <li key={d} data-fixture={d === F.MATCH_DAY && !!rival || undefined} data-state={d < day ? "past" : d === day ? "now" : undefined}>
          <span>{dayShort(d)}</span>
          {d === F.MATCH_DAY && rival && <small>{rival.tag}</small>}
          {d === opening?.day && <small data-maybe={!opening.sure || undefined}>{t("desk.ruler")}</small>}
        </li>
      ))}
    </ol>
  );
}

/** Últimas notas da sequência, a mais nova por baixo. */
export function DayNotes({ s, view, limit }: { s: F.FmCareerState; view: AdvanceView; limit: number }) {
  return (
    <ul className="fm-day-notes">
      {view.notes.slice(-limit).map((n) => (
        <li key={`${n.at}-${n.code}-${n.refId ?? ""}`}>
          <b>{dayShort(n.at)}</b> {noteText(s, n)}
        </li>
      ))}
    </ul>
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

/** Fora da Visão Geral, o registro do avanço ocupa uma faixa abaixo da barra. O aviso de gravação vale para todas. */
export default function FmAdvanceStrip({
  s,
  view,
  save,
  status,
  quiet,
}: {
  s: F.FmCareerState;
  view: AdvanceView;
  save: ManagerSave;
  status: SaveStatus;
  /** A Visão Geral já mostra o registro na linha do título. */
  quiet: boolean;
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
      {!quiet && (view.running || view.halt === "PAUSED" || view.halt === "LIMIT") && (
        <div className="fm-advance-strip">
          {/* A nota de hoje já traz o dia. */}
          {(!view.running || view.notes.at(-1)?.at !== F.absDay(s)) && (
            <b>{view.running ? dayShort(F.getDiary(s).day) : days(t, view.days)}</b>
          )}
          <DayNotes s={s} view={view} limit={2} />
        </div>
      )}
    </>
  );
}
