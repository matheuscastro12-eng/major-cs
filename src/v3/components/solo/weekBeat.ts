// O que ocupa a cena da semana: uma coisa por vez.
import { getSoloAsks, getSoloWeekAsk } from "../../engine/solo/asks";
import type { SoloAsk } from "../../engine/solo/asks";
import * as S from "../../engine/solo/soloCareer";

/** Partida aberta, resposta dada, pergunta, resultado, treino, pronto para jogar e semana sem jogo com o treino feito. */
export type WeekBeat = "LIVE" | "TOLD" | "ASK" | "RESULT" | "ROUTINE" | "READY" | "OFF";

export interface WeekView {
  /** A resposta que acabou de ser dada ainda está na cena. */
  told?: boolean;
  /** A pergunta que a pessoa abriu pela lista. */
  opened?: string;
  /** As que ficaram para depois nesta semana. */
  later?: readonly string[];
  /** Foi treinar depois do jogo. Só há o que treinar em save que jogou com sessão sobrando. */
  training?: boolean;
}

export function weekBeat(s: S.SoloCareerState, { told, opened, later = [], training }: WeekView = {}): { beat: WeekBeat; ask: SoloAsk | null } {
  const at = (beat: WeekBeat, ask: SoloAsk | null = null) => ({ beat, ask });
  if (told) return at("TOLD");
  const picked = opened ? getSoloAsks(s).find((a) => a.id === opened) : undefined;
  if (picked) return at("ASK", picked);
  if (s.liveMatch) return at("LIVE");
  const left = S.ACTIONS_PER_WEEK - s.weekActions.length;
  if (S.hasPlayedSoloWeek(s)) return at(training && left ? "ROUTINE" : "RESULT");
  const ask = getSoloWeekAsk(s);
  if (ask && !later.includes(ask.id)) return at("ASK", ask);
  return at(left ? "ROUTINE" : S.getSoloFixture(s) ? "READY" : "OFF");
}

/** O que cada botão da semana faz. */
export type WeekStep = "RESUME" | "CONTINUE" | "OFFER" | "LATER" | "TRAIN" | "COACH" | "PLAY" | "SIMULATE" | "ADVANCE";

/** O botão principal da cena e a alternativa discreta ao lado. Nunca mais de um principal; no momento, a resposta é a própria escolha. skip: ir para o jogo com sessão sobrando. */
export function weekSteps(s: S.SoloCareerState, { beat, ask }: { beat: WeekBeat; ask: SoloAsk | null }): { main?: WeekStep; quiet?: WeekStep; skip?: WeekStep } {
  switch (beat) {
    case "LIVE": return { main: "RESUME" };
    case "TOLD": return { main: "CONTINUE" };
    case "ASK": return { ...(ask?.kind === "OFERTA" && { main: "OFFER" }), quiet: "LATER" };
    case "RESULT": return { main: "ADVANCE", ...(s.weekActions.length < S.ACTIONS_PER_WEEK && { quiet: "TRAIN" }) };
    case "ROUTINE": return { main: "COACH", quiet: S.hasPlayedSoloWeek(s) ? "ADVANCE" : "SIMULATE", ...(!S.hasPlayedSoloWeek(s) && S.getSoloFixture(s) && { skip: "PLAY" }) };
    case "READY": return { main: "PLAY", quiet: "SIMULATE" };
    case "OFF": return { main: "ADVANCE" };
  }
}

/** O que ficou para depois, por semana. Mora fora da tela: ir a outra aba e voltar não traz a pergunta de novo. */
const shelf: { week: string; ids: readonly string[] } = { week: "", ids: [] };
export const putOff = (week: string): readonly string[] => (shelf.week === week ? shelf.ids : []);
export function leaveForLater(week: string, id: string): readonly string[] {
  shelf.ids = [...putOff(week), id];
  shelf.week = week;
  return shelf.ids;
}
