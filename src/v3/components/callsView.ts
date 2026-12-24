import type { LiveMatchState } from "../types";
import { callTarget } from "../engine/liveMatch";
import { callWait, openCall } from "../engine/calls";
import { callHint, callLines, callName, callOptions } from "../engine/callStory";
import type { CallLine, CallOption, CallText } from "../engine/callStory";
import type { TranslationKey } from "../i18n";

export interface CallsView {
  /** Fora de hora: entre rounds, com o time morto ou com outra coisa na tela. */
  shut: boolean;
  /** Segundos até a próxima. Salvar não espera. */
  wait: number;
  options: (CallOption & { name: CallText; hint: TranslationKey | null; on: boolean; ready: boolean })[];
  lines: CallLine[];
}

/** O que o painel mostra agora. Plano, para a tela comparar com o quadro anterior. */
export function callsView(m: LiveMatchState, free: boolean, closed: boolean): CallsView {
  const side = m.userSide,
    call = openCall(m, side),
    wait = Math.ceil(callWait(m, side)),
    planted = m.c4State === "planted",
    shut = closed || m.finished || m.roundPhase === "ended" || !m.units.some((u) => u.side === side && u.alive);
  return {
    shut,
    wait: shut ? 0 : wait,
    options: callOptions(m, side, free).map((o) => {
      // Enquanto o time cumpre, o botão guarda o nome da chamada que saiu; depois volta a oferecer a próxima.
      const on = !shut && wait > 0 && call!.call === o.call && call!.planted === planted && (!o.wanted || call!.site === o.wanted);
      return { ...o, on, name: callName(on ? call! : { side, call: o.call, planted, ...callTarget(m, side, o.call, o.wanted) }), hint: shut ? null : callHint(m, o), ready: !shut && (!wait || o.call === "SAVE") };
    }),
    lines: call ? callLines(m, call) : [],
  };
}
