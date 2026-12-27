// A semana do atleta em sete casas. Cada uma vale por algo que ele fez, está fazendo ou ainda pode fazer.
import type { SoloAsk } from "../../../engine/solo/asks";
import * as S from "../../../engine/solo/soloCareer";
import type { WeekBeat } from "../weekBeat";

export type DayWhat = "TREINO" | "VESTIARIO" | "IMPRENSA" | "CELULAR" | "JOGO" | "MERCADO";
/** Feito, agora, falta, ou nada a fazer nesta semana. */
export type DayState = "done" | "now" | "left" | "none";
export interface SoloDay {
  what: DayWhat;
  state: DayState;
  /** A página onde aquilo acontece. */
  href: string;
}

const HREF: Record<DayWhat, string> = {
  TREINO: "#solo/hub", VESTIARIO: "#solo/vestiario", IMPRENSA: "#solo/hub", CELULAR: "#solo/celular", JOGO: "#solo/hub", MERCADO: "#solo/radar",
};
/** De segunda a domingo. */
const WEEK: DayWhat[] = ["TREINO", "TREINO", "VESTIARIO", "IMPRENSA", "CELULAR", "JOGO", "MERCADO"];
const ROOM = 2, PRESS = 3, PHONE = 4, GAME = 5, MARKET = 6;

/** Cena que chega por ligação ou pela rede é do celular; o resto da vida cai no vestiário. */
function askDay(ask: SoloAsk): number {
  switch (ask.kind) {
    case "OFERTA": return MARKET;
    case "ENTREVISTA": return PRESS;
    case "CELULAR": return PHONE;
    case "CENA": return ask.scene.place === "LIGACAO" || ask.scene.place === "TIMELINE" ? PHONE : ROOM;
    case "DILEMA": return ROOM;
  }
}

/** A casa de agora. Resposta recém-dada não prende a marca: ela já anda para o que vem depois. */
function today(s: S.SoloCareerState, beat: WeekBeat, ask: SoloAsk | null): number {
  if (ask) return askDay(ask);
  if (beat === "LIVE") return GAME;
  const sessions = s.weekActions.length;
  if (beat === "ROUTINE") return Math.min(sessions, 1);
  if (S.hasPlayedSoloWeek(s)) return MARKET;
  if (sessions < S.ACTIONS_PER_WEEK) return sessions;
  return S.getSoloFixture(s) ? GAME : MARKET;
}

export function soloDays(s: S.SoloCareerState, beat: WeekBeat, ask: SoloAsk | null): { now: number; days: SoloDay[] } {
  const week = S.soloAbsWeek(s),
    now = today(s, beat, ask),
    answered = (kind: S.SoloReceipt["kind"]) => !!s.receipts?.some((r) => r.kind === kind && S.soloAbsWeek(r) === week),
    asked = s.immersion.phone.messages.some((m) => m.season === s.season && m.week === s.week && !m.answeredId && m.replies.length > 0),
    state: DayState[] = [
      s.weekActions.length > 0 ? "done" : "left",
      s.weekActions.length > 1 ? "done" : "left",
      !s.contract ? "none" : s.life?.talkedAbsWeek === week ? "done" : "left",
      s.hltv.interviews.some((i) => i.status === "ABERTA") ? "left" : answered("ENTREVISTA") ? "done" : "none",
      asked ? "left" : answered("CELULAR") ? "done" : "none",
      S.hasPlayedSoloWeek(s) ? "done" : s.liveMatch || S.getSoloFixture(s) ? "left" : "none",
      s.offers.length ? "left" : "none",
    ];
  return { now, days: WEEK.map((what, i) => ({ what, href: HREF[what], state: i === now ? "now" : state[i] })) };
}
