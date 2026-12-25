import { useI18n } from "../../i18n";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { DecisionChoice, FmStop } from "../../engine/career/fmCareer";
import { SeasonBalance, WeekBalance } from "./Balance";
import { Effects } from "./Effects";
import { fmHref, goTo } from "./fmRoutes";
import PrepReceipts from "./PrepReceipts";
import { TOPIC_NAME } from "../causeText";
import { choiceLabel, choiceNote, dayFull, dayShort, effectRows, outcomeText, stopDetail, stopTitle } from "./fmText";

type Props = {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  /** Fila inteira do dia. */
  stops: FmStop[];
  /** A parada que se resolve nesta tela, se ainda houver uma. */
  stop: FmStop | undefined;
  /** O avanço parou aqui, em vez de a pessoa ter aberto a tela. */
  halted: boolean;
};

/** "Qua · Avanço interrompido · Decisão 1 de 2". */
export function StopLine({ s, stops, stop, halted }: Omit<Props, "set"> & { stop: FmStop }) {
  const { t } = useI18n();
  return (
    <p className="fm-stop-line">
      <b>{dayShort(F.getDiary(s).day)}</b>
      <span>{t(halted ? "fm.advance.stopped" : "fm.advance.required")}</span>
      {stops.length > 1 && (
        <span>{t("fm.advance.queue", { index: stops.findIndex((x) => x.id === stop.id) + 1, total: stops.length })}</span>
      )}
    </p>
  );
}

/** O assunto que parou o tempo, no alto da tela em que ele se resolve. Some com a saída da tela. */
export default function FmDecisionFocus({ s, set, stops, stop, halted }: Props) {
  const { t } = useI18n();
  const [held, hold] = useState(stop?.id),
    [effects, felt] = useState<[string, number][]>([]);
  // Respondida, a parada sai da fila. A tela segura o id para mostrar o desfecho.
  if (stop && stop.id !== held) {
    hold(stop.id);
    felt([]);
  }
  if (!stop) {
    const done = held ? F.findDecision(s, held) : undefined;
    if (!done) return null;
    return (
      <section className="fm-decide-focus" data-done>
        <p role="status" tabIndex={-1} data-fm-focus>
          <b>{outcomeText(s, done)}</b> {effects.length > 0 && <Effects rows={effects} />}
        </p>
        {stops[0] && <small>{t("fm.advance.next", { title: stopTitle(s, stops[0]) })}</small>}
      </section>
    );
  }
  const { ref } = stop,
    playerId = ref?.kind === "MORALE" ? ref.playerId : undefined,
    talked = ref?.kind === "REVIEW" ? effectRows(s, F.resolveDecision(s, stop.id, "TALK").state, ref.playerId) : [],
    due = stop.dueDay === undefined ? "" : dayFull(stop.dueDay),
    choose = (choice: DecisionChoice, then?: string) => {
      const next = F.resolveDecision(s, stop.id, choice).state;
      if (next === s) return;
      felt(effectRows(s, next, playerId));
      set(next);
      if (then) goTo(then);
    },
    filled = stop.kind === "LINEUP" ? F.completeLineup(s) : s,
    was = new Set(F.orderedStarters(s).map((p) => p.id)),
    enters = F.orderedStarters(filled).filter((p) => !was.has(p.id));
  return (
    <section className="fm-decide-focus" data-kind={stop.kind}>
      <div>
        <StopLine s={s} stops={stops} stop={stop} halted={halted} />
        <h2 tabIndex={-1} data-fm-focus>
          {stopTitle(s, stop)}
        </h2>
        <p>{stopDetail(s, stop)}</p>
        {/* Sem ninguém esperando, a abertura não para o dia: a notícia vem com a análise da semana. */}
        {(ref?.kind === "REVIEW" || ref?.kind === "WEEK") && F.deskOpenedToday(s) && !stops.some((x) => x.kind === "MARKET") && (
          <a className="fm-goto" href={fmHref("mercado")}>{t("fm.event.market")}</a>
        )}
        {(ref?.kind === "REVIEW" || ref?.kind === "WEEK") && (
          <>
            <WeekBalance s={s} />
            <PrepReceipts s={s} list={F.weekReceipts(s)} week />
          </>
        )}
        {ref?.kind === "SEASON" && s.seasonReview && <SeasonBalance s={s} r={s.seasonReview} />}
      </div>
      {ref?.kind === "REVIEW" && s.workPlan && s.workPlan.topic !== ref.topic && <p className="fm-note">{t("work.replaces", { topic: t(TOPIC_NAME[s.workPlan.topic]) })}</p>}
      <div className="fm-choices" data-fm-answers>
        {stop.kind === "LINEUP" && (
          <button className="fm-choice" onClick={() => set(filled)}>
            <span>{t("fm.choice.fill")}</span>
            {enters.length > 0 && <small>{enters.map((p) => p.nick).join(", ")}</small>}
          </button>
        )}
        {ref &&
          F.getDecisionChoices(s, stop.id).map((c) => (
            <button key={c} className="fm-choice" onClick={() => choose(c)}>
              <span>{choiceLabel(s, ref, c, due)}</span>
              {choiceNote(s, ref, c) && <small>{choiceNote(s, ref, c)}</small>}
              {ref.kind === "REVIEW" && c === "TALK" && talked.length > 0 && <Effects rows={talked} />}
              {playerId && (
                <Effects rows={effectRows(s, F.resolveDecision(s, stop.id, c).state, playerId)} />
              )}
            </button>
          ))}
        {ref?.kind === "DRAW" && (
          <button className="fm-choice" onClick={() => choose("CONFIRM", fmHref("tatica", s.selectedMapId, "veto"))}>
            {t("fm.choice.veto")}
          </button>
        )}
      </div>
    </section>
  );
}
