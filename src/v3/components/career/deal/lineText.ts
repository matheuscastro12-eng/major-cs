// As frases da negociação de line inteira.
import { t } from "../../../i18n/core";
import type { TranslationKey } from "../../../i18n/types";
import * as F from "../../../engine/career/fmCareer";
import { signed } from "../fmText";
import { cash as moneyK } from "../spotText";
import { willText } from "./dealText";

const key = (text: string) => text as TranslationKey;

export const reasonText = ({ code }: F.LineReason) => t(key(`line.reason.${code}`));
export const seatNo = (deal: F.LineDeal, seat: F.LineSeat) => t(key(`line.no.${seat.code}`), { nick: mateNick(deal, seat.playerId) });
export function mateNick(deal: Pick<F.LineDeal, "duo" | "seats">, id: string): string {
  const mate = deal.duo?.includes(id) ? deal.duo.find((x) => x !== id) : undefined;
  return deal.seats.find((x) => x.playerId === mate)?.nick ?? "";
}

export function lineBlockText(s: F.FmCareerState, clubId: string, ids: readonly string[], blocker: F.LineBlocker): string {
  const club = s.clubs.find((c) => c.id === clubId),
    far = (club?.players ?? []).filter((p) => ids.includes(p.id) && F.wontCome(s, { clubId, playerIds: [...ids] }, p));
  return t(key(`line.block.${blocker}`), {
    club: club?.name ?? "", floor: F.TRUST_FLOOR, now: s.board.confidence, other: F.openLineDeal(s)?.clubName ?? "", n: far.length, names: far.map((p) => p.nick).join(", "),
  });
}

/** Juntos contra um por um, e o que um não a mais custa. */
export const bondText = ({ solo, short }: F.LineBond) => `${t("line.chem.note", { solo })} ${short === null ? t("line.chem.fall") : t("line.chem.short", { short })}`;

/** O que o outro lado acabou de dizer. */
export function lineSay(deal: F.LineDeal): string {
  const last = deal.turns.findLast((x) => x.by === "ELES");
  if (deal.side === "VENDA")
    return t(last?.code === "SUBIU" ? "line.sale.up" : last?.code === "FIRME" ? "line.sale.firm" : "line.sale.say", { price: moneyK(deal.terms.cashK) });
  if (!last) return t("line.say.start", { n: deal.playerIds.length });
  const price = moneyK(last.valueK ?? last.terms?.cashK ?? 0);
  return last.code === "CHAMOU" ? t(deal.origin === "CRISE" ? "line.say.CRISE" : "line.say.RELAMPAGO", { price }) : t(key(`line.say.${last.code}`), { price, name: last.name ?? "" });
}

const OWN = new Set<F.LineWillCode>(["TIME_JUNTO", "CAPITAO_VAI", "CAPITAO_FICA", "MUDA_REGIAO", "DONOS"]);
export const lineWillText = (r: F.LineWill["reasons"][number]): string => (OWN.has(r.code) ? t(key(`line.will.${r.code}`), r.data) : willText(r as F.WillReason));

export function lineProblemText(deal: F.LineDeal, look: Pick<F.LineForecast, "agreed" | "needed">, problem: F.LineProblem, s: F.FmCareerState): string {
  switch (problem) {
    case "PARTIDA": case "CONGELADO": case "CONFIANCA": case "JA_COMPROU": case "MESA_FECHADA": case "CLUBE_EM_CAMPO": case "TRAVA": case "ESFRIOU": case "OUTRA_ABERTA": case "NA_MESA": case "EMPRESTADO": case "LONGE": case "PACOTE":
      return lineBlockText(s, deal.clubId, deal.playerIds, problem);
    default:
      return t(key(`line.problem.${problem}`), { n: look.needed - look.agreed, max: F.MAX_ROSTER });
  }
}
export const movedText = ([before, after]: [number, number]) => (before === after ? String(after) : `${before} → ${after}`);
export const moneyMoved = ([before, after]: [number, number]) => `${moneyK(before)} → ${after < 0 ? `−${moneyK(-after)}` : moneyK(after)}`;
export const signedText = (n: number) => signed(n);
