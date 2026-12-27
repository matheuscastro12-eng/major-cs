import { td, useI18n } from "../../i18n";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { DecisionChoice, FmStop } from "../../engine/career/fmCareer";
import { SeasonBalance, WeekBalance } from "./Balance";
import { sit } from "./deal/sit";
import { Effects } from "./Effects";
import { fmHref } from "./fmRoutes";
import PrepReceipts from "./PrepReceipts";
import { TOPIC_NAME } from "../causeText";
import { choiceLabel, choiceNote, dayFull, dayShort, effectRows, isWayOut, outcomeText, stopDetail, stopTitle } from "./fmText";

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

/** O balanço de onde a pergunta saiu. Vem depois dela, para quem quer a conta, e continua ali depois da resposta. */
function Account({ s, kind }: { s: F.FmCareerState; kind: string | undefined }) {
  if (kind === "SEASON") return s.seasonReview && <div className="fm-decide-more"><SeasonBalance s={s} r={s.seasonReview} /></div>;
  return (kind === "REVIEW" || kind === "WEEK") && (
    <div className="fm-decide-more">
      <WeekBalance s={s} />
      <PrepReceipts s={s} list={F.weekReceipts(s)} week />
    </div>
  );
}

/** O assunto que parou o tempo, no alto da tela em que ele se resolve. Some com a saída da tela. */
export default function FmDecisionFocus({ s, set, stops, stop, halted }: Props) {
  const { t } = useI18n();
  const [held, hold] = useState(stop?.id),
    [last, answered] = useState<{ day: number; id?: string; kind?: string; text?: string; effects: [string, number][] }>();
  // Respondida, a parada sai da fila. A tela segura o id para mostrar o desfecho.
  if (stop && stop.id !== held) hold(stop.id);
  const today = F.absDay(s),
    // A resposta dada aqui fica à vista o dia inteiro, ainda que outra pergunta entre no lugar.
    mine = last?.day === today ? last : undefined,
    done = F.findDecision(s, (mine ? mine.id : stop ? "" : held) ?? ""),
    said = mine?.text ?? (done && outcomeText(s, done)),
    effects = mine?.effects ?? [];
  if (!stop)
    return said ? (
      <section className="fm-decide-focus" data-done>
        <p role="status" tabIndex={-1} data-fm-focus>
          <b>{said}</b> {effects.length > 0 && <Effects rows={effects} />}
        </p>
        {stops[0] && <small>{t("fm.advance.next", { title: stopTitle(s, stops[0]) })}</small>}
        <Account s={s} kind={mine?.kind} />
      </section>
    ) : null;
  const { ref } = stop,
    sunday = F.sundayCup(s),
    playerId = ref?.kind === "MORALE" ? ref.playerId : undefined,
    talked = ref?.kind === "REVIEW" ? effectRows(s, F.resolveDecision(s, stop.id, "TALK").state, ref.playerId) : [],
    // Contrato no fim: renovar é a resposta, e deixar sair é a saída. Sem mesa possível, resta deixar sair.
    renewId = ref?.kind === "CONTRACT" && (F.tableFor(s, ref.playerId) || !F.tableBlocker(s, "RENOVACAO", ref.playerId)) ? ref.playerId : undefined,
    due = stop.dueDay === undefined ? "" : dayFull(stop.dueDay),
    choose = (choice: DecisionChoice) => {
      const next = F.resolveDecision(s, stop.id, choice).state;
      if (next === s) return;
      answered({ day: today, id: stop.id, kind: ref?.kind, effects: effectRows(s, next, playerId) });
      set(next);
    },
    filled = stop.kind === "LINEUP" ? F.completeLineup(s) : s,
    was = new Set(F.orderedStarters(s).map((p) => p.id)),
    enters = F.orderedStarters(filled).filter((p) => !was.has(p.id));
  return (
    <section className="fm-decide-focus" data-kind={stop.kind}>
      <div>
        {said && (
          <p role="status" className="fm-decide-said">
            <b>{said}</b> {effects.length > 0 && <Effects rows={effects} />}
          </p>
        )}
        <StopLine s={s} stops={stops} stop={stop} halted={halted} />
        <h2 tabIndex={-1} data-fm-focus>
          {stopTitle(s, stop)}
        </h2>
        <p>{stopDetail(s, stop)}</p>
        {ref?.kind === "DRAW" && <a className="fm-goto" href={fmHref("tatica", s.selectedMapId, "veto")}>{t("fm.choice.veto")}</a>}
        {ref?.kind === "CONTRACT" && <a className="fm-goto" href={fmHref("mercado")}>{t("ut.squad.market")}</a>}
        {(ref?.kind === "REVIEW" || ref?.kind === "WEEK") && sunday && !sunday.shut && (
          <a className="fm-goto" href={fmHref("hub")}>{t("entry.sunday.ask", { event: td(sunday.event.name) })}</a>
        )}
        {/* Sem ninguém esperando, a abertura não para o dia: a notícia vem com a análise da semana. */}
        {(ref?.kind === "REVIEW" || ref?.kind === "WEEK") && F.deskOpenedToday(s) && !stops.some((x) => x.kind === "MARKET") && (
          <a className="fm-goto" href={fmHref("mercado")}>{t("fm.event.market")}</a>
        )}
      </div>
      {ref?.kind === "REVIEW" && s.workPlan && s.workPlan.topic !== ref.topic && <p className="fm-note">{t("work.replaces", { topic: t(TOPIC_NAME[s.workPlan.topic]) })}</p>}
      <div className="fm-choices" data-fm-answers>
        {stop.kind === "LINEUP" && (
          <button
            className="fm-choice"
            onClick={() => {
              answered({ day: today, text: t("fm.choice.filled", { nicks: enters.map((p) => p.nick).join(", ") }), effects: effectRows(s, filled) });
              set(filled);
            }}
          >
            <span>{t("fm.choice.fill")}</span>
            {enters.length > 0 && <small>{enters.map((p) => p.nick).join(", ")}</small>}
          </button>
        )}
        {renewId && (
          <button className="fm-choice" onClick={() => sit({ s, set }, renewId, "RENOVACAO")}>
            <span>{t(F.tableFor(s, renewId) ? "mesa.sitAgain" : "roster.renovarContrato")}</span>
          </button>
        )}
        {ref &&
          F.getDecisionChoices(s, stop.id).map((c) => (
            <button key={c} className="fm-choice" data-way-out={isWayOut(ref, c) || (c === "LET_GO" && !!renewId) || undefined} onClick={() => choose(c)}>
              <span>{choiceLabel(s, ref, c, due)}</span>
              {choiceNote(s, ref, c) && <small>{choiceNote(s, ref, c)}</small>}
              {ref.kind === "REVIEW" && c === "TALK" && talked.length > 0 && <Effects rows={talked} />}
              {playerId && (
                <Effects rows={effectRows(s, F.resolveDecision(s, stop.id, c).state, playerId)} />
              )}
            </button>
          ))}
      </div>
      <Account s={s} kind={ref?.kind} />
    </section>
  );
}
