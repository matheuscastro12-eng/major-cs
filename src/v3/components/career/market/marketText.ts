// Texto do mercado: o motivo de olhar para um nome, a falta do time e o que o circuito anda fazendo.
import { t, td } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { decimal, moneyK } from "../fmWeek";
import { shelfText } from "../deal/dealText";
import { ROLE } from "../roles";

export const moneyRange = ([low, high]: readonly [number, number]) => (low === high ? moneyK(low) : t("mesa.fromTo", { low: moneyK(low), high: moneyK(high) }));

const WHY = {
  RUMOR: "mkt.why.RUMOR", LIVRE: "mkt.why.LIVRE", FIM_CONTRATO: "mesa.will.FIM_CONTRATO", CRISE: "mesa.will.CRISE", RESERVA: "mesa.will.RESERVA",
  INSATISFEITO: "mkt.why.INSATISFEITO", JOVEM: "mkt.why.JOVEM", EM_ALTA: "mkt.why.EM_ALTA",
} as const satisfies Record<Exclude<F.InterestCode, "FORA_DOS_PLANOS">, TranslationKey>;
export const whyText = ({ code, data }: F.Interest) =>
  code === "FORA_DOS_PLANOS" ? shelfText(data) : t(code === "JOVEM" && data.low === data.high ? "mkt.why.young" : code === "FIM_CONTRATO" && data.months === 1 ? "mesa.will.contractOne" : WHY[code], code === "EM_ALTA" ? { rating: decimal(Number(data.rating), 2) } : data);

const NEED = {
  PROCURA: "mkt.need.PROCURA", VAGA: "mkt.need.VAGA", ELO_FRACO: "mkt.need.ELO_FRACO", CONTRATO: "mkt.need.CONTRATO", IDADE: "mkt.need.IDADE", SEM_RESERVA: "mkt.need.SEM_RESERVA",
} as const satisfies Record<F.NeedCode, TranslationKey>;
export const needText = (n: F.SquadNeed) => t(n.code === "CONTRATO" && n.value === 1 ? "mkt.need.contractOne" : NEED[n.code], { nick: n.player?.nick, value: n.value, role: n.role ? td(ROLE[n.role]) : "" });

export function feedText(m: F.MarketMove): string {
  const data = { nick: m.playerNick, from: m.fromName, to: m.toName, price: moneyK(m.priceK) };
  if (m.status === "NOSSO") return t("mkt.feed.NOSSO", data);
  if (m.status === "RUMOR") return t(m.priceK ? "mkt.feed.RUMOR" : "mkt.feed.rumorFree", data);
  return t(m.priceK ? "mkt.feed.FECHADO" : "mkt.feed.free", data);
}
