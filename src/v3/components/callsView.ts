import type { LiveMatchState } from "../types";
import { callTarget } from "../engine/liveMatch";
import { callWait, openCall } from "../engine/calls";
import { callLines, callName, callOptions } from "../engine/callStory";
import type { CallLine, CallOption, CallText } from "../engine/callStory";
import { callFact, gunsWorth } from "../engine/callFacts";
import type { CallFact } from "../engine/callFacts";

export interface CallsView {
  /** Fora de hora: entre rounds, com o time morto ou com outra coisa na tela. */
  shut: boolean;
  /** Segundos até a próxima. Salvar não espera. */
  wait: number;
  options: (CallOption & {
    name: CallText;
    /** O motivo para apertar, ou para não apertar. */
    fact: CallFact | null;
    /** O que as armas guardadas valem, na chamada de salvar. De pistola, nada. */
    guns: number | null;
    on: boolean;
    ready: boolean;
  })[];
  lines: CallLine[];
}

/** O que o painel mostra agora. Plano, para a tela comparar com o quadro anterior. */
export function callsView(m: LiveMatchState, closed: boolean): CallsView {
  const side = m.userSide,
    call = openCall(m, side),
    wait = Math.ceil(callWait(m, side)),
    planted = m.c4State === "planted",
    shut = closed || m.finished || m.roundPhase === "ended" || !m.units.some((u) => u.side === side && u.alive);
  return {
    shut,
    wait: shut ? 0 : wait,
    options: callOptions(m, side).map((o) => {
      // Enquanto o time cumpre, o botão guarda o nome da chamada que saiu; depois volta a oferecer a próxima.
      const on = !shut && wait > 0 && call!.call === o.call && call!.planted === planted && (!o.wanted || call!.site === o.wanted);
      const ready = !shut && (!wait || o.call === "SAVE");
      return {
        ...o, on, ready, name: callName(on ? call! : { side, call: o.call, planted, ...callTarget(m, side, o.call, o.wanted) }),
        // Enquanto o time cumpre a última, o motivo da próxima só ocuparia lugar.
        fact: ready && !on ? callFact(m, side, o) : null, guns: ready && o.call === "SAVE" ? gunsWorth(m, side) || null : null,
      };
    }),
    lines: call ? callLines(m, call) : [],
  };
}
