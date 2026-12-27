import type { GuideDuty, LiveMatchState } from "../types";
import { allIn, callTarget } from "../engine/liveMatch";
import { callWait, openCall } from "../engine/calls";
import { callLines, callName, callOptions } from "../engine/callStory";
import type { CallLine, CallOption, CallText } from "../engine/callStory";
import { bookFact, callFact, gunsWorth } from "../engine/callFacts";
import type { CallFact } from "../engine/callFacts";
import { bookBlocker, bookChoices } from "../engine/callBook";
import type { BookChoice } from "../engine/callBook";
import { GUIDE_DUTIES, guideBlocker, guideOf, readGuide } from "../engine/guide";
import type { GuideBlocker } from "../engine/guide";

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
  /** O livro: quantas chamadas a mais dá para pedir agora, e elas, com o painel dele aberto. */
  more: number;
  book: (BookChoice & { fact: CallFact | null; ready: boolean })[] | null;
}

/** O que o painel mostra agora. `open`: o livro está aberto. `live`: contra a máquina; no online só valem as chamadas de sempre. Plano, para a tela comparar com o quadro anterior. */
export function callsView(m: LiveMatchState, closed: boolean, open = false, live = true): CallsView {
  const side = m.userSide,
    call = openCall(m, side),
    wait = Math.ceil(callWait(m, side)),
    planted = m.c4State === "planted",
    shut = closed || m.finished || m.roundPhase === "ended" || !m.units.some((u) => u.side === side && u.alive);
  const choices = shut || !live ? [] : bookChoices(m, side);
  return {
    shut,
    more: choices.length,
    book: open && choices.length ? choices.map((c) => ({ ...c, fact: bookFact(m, side, c.call, c.site), ready: !wait && !bookBlocker(m, side, c.call, c.site) })) : null,
    wait: shut ? 0 : wait,
    options: callOptions(m, side).map((o) => {
      // Enquanto o time cumpre, o botão guarda o nome da chamada que saiu; depois volta a oferecer a próxima.
      const on = !shut && wait > 0 && call!.call === o.call && call!.planted === planted && (!o.wanted || call!.site === o.wanted);
      const save = o.call === "SAVE", noNext = save && !shut && allIn(m, side);
      const ready = !shut && !noNext && (!wait || save);
      return {
        ...o, on, ready, name: callName(on ? call! : { side, call: o.call, planted, ...callTarget(m, side, o.call, o.wanted) }),
        // Enquanto o time cumpre a última, o motivo da próxima só ocuparia lugar.
        fact: (ready || noNext) && !on ? callFact(m, side, o) : null, guns: ready && save ? gunsWorth(m, side) || null : null,
      };
    }),
    lines: call ? callLines(m, call) : [],
  };
}

export interface GuideView {
  mates: { id: string; n: number; nick: string }[];
  id: string;
  nick: string;
  options: { duty: GuideDuty; on: boolean; ready: boolean; blocker: GuideBlocker | null; fit: number }[];
  /** O que está valendo ou no que deu a última, e quanto falta para ele começar. */
  now: { duty: GuideDuty; wait: number; over?: "KILL" | "DEAD" | "KEPT" } | null;
  react: number;
  drilled: GuideDuty[];
}
/** De quem é a vez de ser orientado: o escolhido, ou o primeiro vivo. A câmera troca sozinha e não pode mudar quem recebe a ordem. */
export function guideView(m: LiveMatchState, wanted: string | null, closed: boolean): GuideView | null {
  if (closed || m.solo || m.finished || m.roundPhase === "ended") return null;
  const own = m.units.flatMap((u, i) => (u.side === m.userSide && u.alive ? [{ u, n: (i + 1) % 10 }] : [])),
    pick = own.find((x) => x.u.id === wanted) ?? own[0];
  if (!pick) return null;
  const { u } = pick, g = guideOf(m, u.id), reads = GUIDE_DUTIES.map((duty) => ({ duty, ...readGuide(m, u, duty) }));
  return {
    mates: own.map((x) => ({ id: x.u.id, n: x.n, nick: x.u.nick })), id: u.id, nick: u.nick,
    options: reads.map(({ duty, fit }) => {
      const blocker = guideBlocker(m, u, duty), on = !!g && !g.over && g.duty === duty;
      return { duty, on, ready: !blocker && !on, blocker, fit };
    }),
    now: g ? { duty: g.duty, wait: Math.max(0, Math.ceil(g.starts - m.roundElapsedSec)), ...(g.over && { over: g.over }) } : null,
    react: Math.max(...reads.map((x) => x.react)), drilled: reads.filter((x) => x.drilled).map((x) => x.duty),
  };
}
