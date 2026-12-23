// Contas da Visão Geral. Sem JSX, para os testes lerem o mesmo que a tela.
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import type { FmDecision, InboxMessage } from "../../engine/career/types";
import type { FormResult } from "../../types";
import { SEASON_CALENDAR, getEligibleTournamentsForClub } from "../../data/tournaments";

export type SaleDecision = FmDecision & { ref: Extract<FmDecision["ref"], { kind: "SALE" }> };
export const isSale = (d: FmDecision | undefined): d is SaleDecision => d?.ref.kind === "SALE";

/** Carta que ainda pede algo. A proposta de compra não tem escolhas próprias: quem manda é a decisão. */
export const mailPending = (s: F.FmCareerState, m: InboxMessage) => {
  if (m.answered) return false;
  if (m.choices.length > 0) return true;
  const d = m.decisionId ? F.findDecision(s, m.decisionId) : undefined;
  return !!d && F.isPending(d);
};

/** Cinco posições, a mais recente à direita. */
export const formSlots = (form: FormResult[]): (FormResult | null)[] => [
  ...Array<null>(Math.max(0, 5 - form.length)).fill(null),
  ...form.slice(-5),
];

export type PriorityItem =
  | { key: string; kind: "STOP"; stop: FmStop }
  | { key: string; kind: "LATER"; decision: FmDecision }
  | { key: string; kind: "MAIL"; mail: InboxMessage };

/** Travas de hoje, adiadas por vencimento e, por fim, as cartas com escolha. */
export function priorityItems(s: F.FmCareerState): PriorityItem[] {
  const stops = F.getAdvanceStops(s).filter((x) => x.ref),
    later = F.getDeferredDecisions(s),
    taken = new Set(
      [...stops.map((x) => x.ref!), ...later.map((d) => d.ref)].map((r) =>
        r.kind === "SALE" ? r.messageId : r.kind === "MAIL" ? r.sourceId : "",
      ),
    );
  return [
    ...stops.map((stop) => ({ key: stop.id, kind: "STOP" as const, stop })),
    ...later.map((decision) => ({ key: decision.id, kind: "LATER" as const, decision })),
    ...s.inbox
      .filter((m) => mailPending(s, m) && !taken.has(m.id))
      .map((mail) => ({ key: mail.id, kind: "MAIL" as const, mail })),
  ];
}

export type Suggestion = "RESULT" | "REST" | "VETO" | "TRAIN" | "STUDY" | "PAUSE";
/** O que vale fazer agora, com o tempo livre. */
export function suggestionFor(s: F.FmCareerState, fatigue: number): Suggestion {
  const { phase } = F.getDayContext(s);
  if (phase === "PLAYED") return "RESULT";
  if (F.canRunSchedule(s) && fatigue > 65 && F.trainingFocus(s) !== "DESCANSO") return "REST";
  if (phase === "FREE" || phase === "PAUSE") return "PAUSE";
  if (s.veto.steps.length > 0 && !s.veto.completed) return "VETO";
  return F.canStudyRival(s) ? "STUDY" : "TRAIN";
}

/** Próxima semana em que o ranking de hoje dá vaga. Estimativa, sem adversário. */
export function nextWindow(s: F.FmCareerState) {
  const club = F.getUserClub(s);
  for (const { week } of SEASON_CALENDAR.filter((w) => w.week > s.week)) {
    const [event] = getEligibleTournamentsForClub(
      club.tier, club.vrsRank, week, s.careerMode === "BRASIL_MAJOR", club.region,
    ).filter((e) => e.kind !== "PAUSA" && e.majorStage !== "LEGENDS");
    if (event) return { week, event };
  }
  return null;
}

/** Coletiva desta semana ainda sem resposta. */
export const openPressMail = (s: F.FmCareerState) =>
  s.inbox.find((m) => m.pressId && !m.answered && m.season === s.season && m.week === s.week);
