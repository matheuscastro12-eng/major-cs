import * as F from "../../engine/career/fmCareer";
import type { ScoutOrder } from "../../engine/career/types";
import { t } from "../../i18n";
import { moneyK } from "./fmWeek";

const byLevel = (a: { overall: number }, b: { overall: number }) => a.overall - b.overall;

/** O que a ordem da base faz, em número, antes do clique. Se não dá para cumprir hoje, o motivo. */
/** Por que não dá para mandar um olheiro agora: todos fora, ou falta caixa. */
export const scoutShut = (s: F.FmCareerState, costK: number): string =>
  F.getDepth(s).scouts.length >= F.scoutCapacity(s) ? t("scout.block.SLOTS")
    : F.getUserClub(s).balanceK < costK ? t("scout.block.CASH", { cost: moneyK(costK) }) : "";

export function orderText(s: F.FmCareerState, order: ScoutOrder): string {
  const focus = F.getDepth(s).academyFocus,
    cost = moneyK(F.focusCostK(s)),
    block = F.orderBlocker(s, order);
  if (block === "BUSY") return t("scout.block.BUSY", { nick: s.academy.find((p) => p.id === focus?.prospectId)?.nick ?? "", weeks: focus?.weeksLeft ?? 0 });
  if (block === "FROZEN" || block === "THEIRS") return t(`academy.block.${block}`);
  if (block === "CLOSED") return t("fm.reason.closed");
  if (block) return t(`scout.block.${block}`, { cost });
  switch (order.do) {
    case "KEEP":
      return t("scout.keep");
    // O que ela faz já está dito na própria carta.
    case "ACADEMY":
      return "";
    case "WATCH":
      return t("scout.watch", F.watchPlan(s));
    case "FOCUS": {
      const p = s.academy.find((a) => a.id === order.prospectId)!;
      return t("scout.focusOffer", { from: p.overall, to: p.overall + F.focusGain(p), weeks: F.FOCUS_WEEKS, cost });
    }
    case "PROMOTE": {
      const p = s.academy.find((a) => a.id === order.prospectId)!,
        last = F.getUserClub(s).players.filter((x) => x.isStarter).sort(byLevel)[0];
      return t("scout.promote", { salary: moneyK(p.salaryK), nick: last?.nick ?? "", overall: last?.overall ?? 0 });
    }
  }
}

/** Como anda o trabalho individual. */
export const focusText = (focus: F.AcademyFocus): string =>
  t("scout.focusing", { now: focus.from + F.focusDone(focus.gain, focus.weeksLeft), to: focus.from + focus.gain, weeks: focus.weeksLeft });
