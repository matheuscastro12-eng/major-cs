// As contas do comparador: uma linha por assunto, e quem ganha cada uma.
import { ageText } from "../../../data/realTeams";
import * as F from "../../../engine/career/fmCareer";
import { td } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { ppRange } from "../deal/dealText";
import { monthsText, signed } from "../fmText";
import { decimal } from "../fmWeek";
import { ROLE } from "../roles";
import { moneyRange } from "./marketText";

const mid = (r: readonly [number, number] | null | undefined) => (r ? (r[0] + r[1]) / 2 : 0);

interface Line {
  label: string;
  cells: (string | number)[];
  /** Quanto cada um vale nesta linha, do pior ao melhor. Sem ele, ninguém ganha a linha. */
  worth?: number[];
}
/** Quem ganha a linha. Empate no alto é de todos os empatados; todos iguais, de ninguém. */
export function winners(worth: readonly number[] = []): boolean[] {
  const top = Math.max(...worth);
  return worth.map((x) => x === top && worth.some((y) => y < top));
}

/** As linhas da tabela, na ordem em que se decide: o que muda em campo, quanto custa e se ele vem. */
export function linesOf(s: F.FmCareerState, list: readonly F.MarketTarget[], t: (key: TranslationKey) => string): Line[] {
  const all = list.map((x) => {
    const midK = mid(x.salaryK);
    return { ...x, p: x.player, field: F.arrivalRange(s, x.player, midK), impact: F.arrivalImpact(s, x.player, midK, true), slot: F.slotFor(s, x.player) };
  });
  return [
    { label: t("solo.funcao"), cells: all.map((x) => td(ROLE[x.p.role])) },
    { label: t("mkt.col.level"), cells: all.map((x) => F.formatScoutedRange(x.view.overall)), worth: all.map((x) => mid(x.view.overall)) },
    { label: "Rating", cells: all.map((x) => decimal(x.p.stats.rating, 2)), worth: all.map((x) => x.p.stats.rating) },
    { label: t("mesa.close.field"), cells: all.map((x) => ppRange(...x.field)), worth: all.map((x) => mid(x.field)) },
    { label: t("career.quimica"), cells: all.map((x) => signed(x.impact.chemistry)), worth: all.map((x) => x.impact.chemistry) },
    { label: t("mkt.age"), cells: all.map((x) => ageText(x.p)) },
    { label: t("mkt.col.fee"), cells: all.map((x) => (x.priceK ? moneyRange(x.priceK) : t("mesa.noFee"))), worth: all.map((x) => -mid(x.priceK)) },
    { label: t("mkt.col.salary"), cells: all.map((x) => moneyRange(x.salaryK)), worth: all.map((x) => -mid(x.salaryK)) },
    { label: t("roster.contrato"), cells: all.map((x) => (x.p.contractMonths > 0 ? monthsText(x.p.contractMonths) : "—")) },
    { label: t("mkt.col.will"), cells: all.map((x) => x.will.score), worth: all.map((x) => x.will.score) },
    { label: t("cmp.out"), cells: all.map((x) => x.slot?.nick ?? t("mesa.will.VAGA_LIVRE")) },
  ];
}
