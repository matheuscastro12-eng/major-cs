// Contas da Visão Geral. Sem JSX, para os testes lerem o mesmo que a tela.
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import type { FmDecision, InboxMessage } from "../../engine/career/types";
import type { FormResult } from "../../types";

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

export type Suggestion = "RESULT" | "REST" | "UPSET" | "VETO" | "TRAIN" | "STUDY" | "PAUSE";
/** O que vale fazer agora, com o tempo livre. */
export function suggestionFor(s: F.FmCareerState, fatigue: number): Suggestion {
  const { phase } = F.getDayContext(s);
  if (phase === "PLAYED") return "RESULT";
  if (F.canRunSchedule(s) && fatigue > 65 && F.trainingFocus(s) !== "DESCANSO") return "REST";
  if (phase === "FREE" || phase === "PAUSE") return "PAUSE";
  // Contra o favorito nada rende mais que um plano, e a cada dia ele rende menos.
  if (F.upsetView(s)?.chosen === null) return "UPSET";
  if (s.veto.steps.some((x) => x.by === "TR") && !s.veto.completed) return "VETO";
  return F.canStudyRival(s) ? "STUDY" : "TRAIN";
}

/** Coletiva desta semana ainda sem resposta. */
export const openPressMail = (s: F.FmCareerState) =>
  s.inbox.find((m) => (m.pressId || (m.story && F.fromOutside(m.story.kind) && m.choices.length > 0)) && !m.answered && m.season === s.season && m.week === s.week);
