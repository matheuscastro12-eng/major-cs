import { useI18n } from "../../i18n";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { DecisionChoice, FmStop } from "../../engine/career/fmCareer";
import { Effects } from "./Effects";
import { goTo } from "./fmRoutes";
import PrepReceipts from "./PrepReceipts";
import { boardFixText, choiceLabel, dayFull, dayShort, effectRows, outcomeText, stopDetail, stopTitle } from "./fmText";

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
    due = stop.dueDay === undefined ? "" : dayFull(stop.dueDay),
    choose = (choice: DecisionChoice, go?: string) => {
      const next = F.resolveDecision(s, stop.id, choice).state;
      if (next === s) return;
      felt(effectRows(s, next, playerId));
      set(next);
      if (go) goTo(go);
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
        {ref?.kind === "REVIEW" && <PrepReceipts s={s} list={F.weekReceipts(s)} week />}
      </div>
      <div className="fm-choices">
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
              {ref.kind === "REVIEW" && c === "REBOARD" && <small>{boardFixText(s, ref.topic, F.topicMatch(s, ref.topic)!.mapId)}</small>}
              {ref.kind === "REVIEW" && c === "TALK" && <Effects rows={effectRows(s, F.resolveDecision(s, stop.id, c).state, ref.playerId)} />}
              {playerId && (
                <Effects rows={effectRows(s, F.resolveDecision(s, stop.id, c).state, playerId)} />
              )}
            </button>
          ))}
        {ref?.kind === "DRAW" && (
          <button className="fm-choice" onClick={() => choose("CONFIRM", `carreira/tatica/${s.selectedMapId}/veto`)}>
            {t("fm.choice.veto")}
          </button>
        )}
      </div>
    </section>
  );
}
