// Nome, número e lado bom de cada medidor da carreira solo, e a frase de cada recibo.
import { formatCurrency, formatDecimal, formatMoneyK, formatNumber, formatPercent, t, td } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import * as S from "../../engine/solo/soloCareer";

const SKILL: TranslationKey[] = [
  "roster.mira", "roster.reflexo", "roster.posicionamento", "roster.utilitaria", "roster.clutch", "roster.comunicacao", "roster.lideranca", "roster.consistencia", "roster.mental",
];
export const skillName = (at: number) => t(SKILL[at]);

const GAUGE: Record<Exclude<S.SoloGauge, "ATRIBUTO" | "OVR" | "XP" | "ELO">, TranslationKey> = {
  DINHEIRO: "solo.g.money", SALARIO: "mkt.col.salary", MORAL: "career.moral", COACH: "hltv.coach", QUIMICA: "career.quimica", HYPE: "solo.hype",
  SEGUIDORES: "solo.g.followers", RANKING: "solo.g.rank", FADIGA: "roster.fadiga", PRESSAO: "solo.form.phone", OFERTA_SALARIO: "solo.g.offer", OFERTA_LUVAS: "mesa.lever.signingK",
};
export const gaugeName = ({ gauge, at }: S.SoloReceiptRow): string =>
  gauge === "ATRIBUTO" ? skillName(at ?? 0) : gauge === "OVR" || gauge === "XP" || gauge === "ELO" ? gauge : t(GAUGE[gauge]);

const MONEY: S.SoloGauge[] = ["DINHEIRO", "SALARIO", "OFERTA_SALARIO", "OFERTA_LUVAS"];
/** Medidor que melhora quando desce. */
export const fallsGood = (gauge: S.SoloGauge) => gauge === "FADIGA" || gauge === "RANKING" || gauge === "PRESSAO";
/** Ponto inteiro sai sem casa. O treino de quem está exausto anda menos de um décimo: aí a conta pede duas. */
export function digitsOf({ gauge, from, to }: S.SoloReceiptRow): number {
  const by = Math.abs(to - (from ?? to));
  if (gauge !== "ATRIBUTO" || (by > 0.5 && Math.abs(by - Math.round(by)) < 1e-6)) return 0;
  return by > 0 && by < 0.095 ? 2 : 1;
}
export function gaugeText(row: S.SoloReceiptRow, n: number): string {
  if (MONEY.includes(row.gauge)) return formatCurrency(n);
  if (row.gauge === "RANKING") return `#${n}`;
  const digits = digitsOf(row);
  // 69,6 na lista é 69: o ponto só vira quando completa.
  return formatDecimal(row.gauge === "ATRIBUTO" && !digits ? Math.floor(n + 1e-6) : n, digits);
}

const diffOf = ({ from, to }: S.SoloReceiptRow) => to - (from ?? to);
export const toneOf = (row: S.SoloReceiptRow): "up" | "down" | undefined => {
  const by = diffOf(row);
  return !by ? undefined : by > 0 !== fallsGood(row.gauge) ? "up" : "down";
};
/** "+8", "−US$ 400", "↑2". Sem valor de antes, o número de agora. */
export function byText(row: S.SoloReceiptRow): string {
  const by = diffOf(row);
  if (row.from === undefined) return gaugeText(row, row.to);
  if (row.gauge === "RANKING") return (by < 0 ? "↑" : "↓") + formatNumber(Math.abs(by));
  return (by > 0 ? "+" : "−") + gaugeText(row, Math.abs(by));
}

/** As parcelas da força no próximo jogo. */
export const formName = (key: S.SoloForm["parts"][number]["key"]): string =>
  key === "OVR" ? key : key === "MORAL" ? t("career.moral") : key === "FADIGA" ? t("roster.fadiga") : key === "ESTUDO" ? td(S.SOLO_ACTIONS.ESTUDO_DEMO.label) : t("solo.form.phone");

/** Salário vem em mil dólares. Abaixo de mil, por extenso: "US$ 300". */
export const salaryText = (k: number) => (k < 1 ? formatCurrency(Math.round(k * 1000)) : formatMoneyK(k));

const ROLE: Record<S.SoloRolePromise, TranslationKey> = {
  ACADEMIA: "roster.academia", RESERVA: "solo.reserva", ROTACAO: "solo.rotacao", TITULAR: "solo.titular", ESTRELA: "solo.estrela",
};
export const roleText = (role: S.SoloRolePromise) => t(ROLE[role]);
export const oddsText = (v: number) => formatPercent(v);

/** O que cortou a sessão, ou null quando ela rendeu inteira. */
export function sessionText({ yield: worth, tired, repeated }: S.SoloSession): string | null {
  const params = { pct: formatPercent(worth), limit: formatPercent(S.SOLO_TIRED_AT / 100) };
  return tired && repeated ? t("solo.rc.tiredAgain", params) : tired ? t("solo.rc.tired", params) : repeated ? t("solo.rc.again", params) : null;
}

export function receiptText(r: S.SoloReceipt): { title: string; why?: string | null } {
  const name = td(r.name ?? ""),
    params = { name, pct: r.odds === undefined ? "" : formatPercent(r.odds), week: r.week };
  switch (r.kind) {
    case "ROTINA": return { title: td(S.SOLO_ACTIONS[r.action!].label), why: r.session && r.rows.some((x) => x.gauge === "ATRIBUTO") ? sessionText(r.session) : null };
    case "DILEMA": return { title: name, why: td(r.note) };
    case "ENTREVISTA": return { title: t("solo.rc.interview", params), why: td(r.note) };
    case "CELULAR": return { title: t("solo.rc.phone", params) };
    case "NEGOCIOU_MELHOR": return { title: t("solo.rc.better", params), why: t("solo.rc.betterWhy", params) };
    case "NEGOCIOU_IGUAL": return { title: t("solo.rc.same", params), why: t("solo.rc.sameWhy", params) };
    case "NEGOCIOU_PERDEU": return { title: t("solo.rc.lostOffer", params), why: t("solo.rc.lostOfferWhy", params) };
    case "RECUSOU": return { title: t("solo.rc.refused", params), why: t("solo.rc.refusedWhy") };
    case "ASSINOU": return { title: t("solo.rc.signed", params) };
    case "RENOVOU": return { title: t("solo.rc.renewed", params) };
    case "PERK": return { title: t("solo.rc.perk", params) };
    case "PARTIDA": return { title: t("solo.rc.match", params) };
    case "SEMANA": return { title: t("solo.rc.weekClosed", params) };
  }
}

export function noteText({ code, name, value }: S.SoloReceiptNote): string {
  const params = { name: td(name ?? ""), value: value === undefined ? "" : code === "DEGRAU" ? formatNumber(value) : code === "BANCO" ? formatPercent(value / 100) : formatCurrency(value) };
  return code === "FUNCAO" ? t("solo.n.FUNCAO", { name: roleText(name as S.SoloRolePromise) }) : t(`solo.n.${code}`, params);
}

export const causeName = ({ key, value = 0, of }: S.SoloReceiptCause): string =>
  t(`solo.c.${key}`, { value: key === "RATING" ? formatDecimal(value, 2) : key === "APRENDIZADO" ? formatDecimal(value, value < 0.095 ? 2 : 1) : value, of });

/** Clutch, entrada, retake, eco, call, AWP, lurk e âncora. */
const ALL_MOMENTS = 8;
/** O que a habilidade faz, em etiquetas: pontos no atributo, pontos na chance de cada momento e as regras próprias. */
export function perkEffects(perk: S.SoloPerk): string[] {
  const pp = (v: number) => t("solo.pp", { value: `${v > 0 ? "+" : "−"}${formatNumber(Math.abs(v))}` }),
    moments = Object.entries(perk.moments) as [S.SoloMomentKind, number][],
    everywhere = moments.length === ALL_MOMENTS && moments.every(([, v]) => v === moments[0][1]);
  return [
    ...perk.attributes.map(([at, bonus]) => `${skillName(at)} +${bonus}`),
    ...(everywhere ? [t("solo.perk.everyMoment", { value: pp(moments[0][1]) })] : moments.map(([kind, v]) => t("solo.perk.moment", { name: t(`solo.m.${kind}`), value: pp(v) }))),
    ...(perk.id === "PULSO_PALCO" ? [t("solo.perk.stage", { from: pp(-S.STAGE_PRESSURE.MAXIMA), to: pp(S.STAGE_PRESSURE.MAXIMA * S.STAGE_PUSH) })] : []),
    ...(perk.id === "ROTINA_CAMPEAO"
      ? [t("solo.perk.growth", { pct: formatPercent(S.ROUTINE_GROWTH - 1) }), t("solo.perk.fatigue", { pct: formatPercent(1 - S.ROUTINE_FATIGUE) })] : []),
  ];
}
