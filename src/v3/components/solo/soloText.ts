// Nome, número e lado bom de cada medidor da carreira solo, e a frase de cada recibo.
import { formatCurrency, formatDecimal, formatMoneyK, formatNumber, formatPercent, t, td } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { SoloAsk } from "../../engine/solo/asks";
import * as S from "../../engine/solo/soloCareer";
import { ROLE as ROLE_NAME } from "../career/roles";
import { styleWhy } from "../coachText";
import { closedText, pactText, sayKey, signedNumber, whoName } from "./life/lifeText";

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

/** A habilidade que vira ponto primeiro se a sessão se repetir: o valor que vem aí, quantas faltam e a barra, de 0 a 1, antes e depois desta. */
export function nextPoint(rows: S.SoloReceiptRow[]): { at: number; value: number; from: number; to: number; left: number } | undefined {
  return rows.flatMap(({ gauge, at = 0, from, to }) => {
    if (gauge !== "ATRIBUTO" || from === undefined || to <= from) return [];
    // O ponto fecha com folga de arredondamento: 71,9999 já é 72.
    const now = Math.floor(from + 1e-6);
    return [{ at, value: now + 1, from: Math.max(0, from - now), to: Math.min(1, to - now), left: Math.max(1, Math.ceil((now + 1 - from) / (to - from) - 1e-6)) }];
  }).sort((a, b) => a.left - b.left)[0];
}

/** A chance com uma casa, como os pontos: o que o botão promete é o que o número anda. */
export const chanceText = (n: number): string => formatPercent(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Pontos de chance, com sinal e uma casa: "+3,3". */
export const signedPoints = (n: number): string => (n < 0 ? "−" : "+") + formatDecimal(Math.abs(n), 1);
/** "Chance +3,3 pts", na mesma etiqueta dos outros efeitos. */
export const pointsText = (n: number): string => t("solo.g.chance", { value: signedPoints(n) });
/** Efeito numa etiqueta, com o lado bom em verde. */
export interface EffectTag { text: string; tone?: "up" | "down" }
/** Cada medidor que mexe. Na frente, o que entra na chance do próximo jogo. */
export const effectTags = (rows: S.SoloReceiptRow[], points = 0): EffectTag[] => [
  ...(points ? [{ text: pointsText(points), tone: points > 0 ? "up" as const : "down" as const }] : []),
  ...rows.map((r) => ({ text: `${gaugeName(r)} ${byText(r)}`, tone: toneOf(r) })),
];
/** Efeitos numa frase: "Hype +8 · XP +40". */
export const rowsText = (rows: S.SoloReceiptRow[]): string => effectTags(rows).map((tag) => tag.text).join(" · ");

/** As parcelas da chance no próximo jogo. Treino e compra levam o nome do botão. */
export function partName(key: S.SoloChanceKey): string {
  switch (key) {
    case "TIMES": case "DELES": return t(`solo.f.${key}`);
    case "MAPA": return t("chance.MAP");
    case "QUIMICA": return t("career.quimica");
    case "MORAL": return t("career.moral");
    case "FADIGA": return t("roster.fadiga");
    case "CELULAR": return t("solo.form.phone");
    case "MIRA": return td(S.SOLO_ACTIONS.DM_AIM.label);
    case "ESTUDO": return td(S.SOLO_ACTIONS.ESTUDO_DEMO.label);
    case "TATICO": return td(S.SOLO_ACTIONS.TREINO_TATICO.label);
    case "EQUIPAMENTO": return td(S.SOLO_BUYS.EQUIPAMENTO.label);
  }
}

/** Arena cheia pesa em cada momento da partida: a do país dele soma, a dos outros tira. Sem arena cheia, nada a dizer. */
export function arenaText(player: Pick<S.SoloPlayer, "nationality" | "perks">, { venue, pressure }: Pick<S.SoloFixture, "venue" | "pressure">): string | null {
  if (S.STAGE_PRESSURE[pressure] < S.STAGE_PRESSURE.ALTA) return null;
  const points = S.stagePoints(player, { venueId: venue, pressure });
  return t(points < 0 ? "solo.wk.away" : S.isHomeVenue(player.nationality, venue) ? "solo.wk.home" : "solo.wk.stage", { n: formatNumber(Math.abs(points)) });
}

/** De quem é a pergunta. O dilema é da vida dele: não tem remetente. */
export function askFrom(ask: SoloAsk): string {
  switch (ask.kind) {
    case "OFERTA": return ask.offer.clubName;
    case "DILEMA": return "";
    case "CENA": return whoName(ask.scene);
    case "ENTREVISTA": return `${td(ask.interview.outlet)} · ${ask.interview.reporter}`;
    case "CELULAR": return td(ask.message.senderName);
  }
}
export function askTitle(ask: SoloAsk): string {
  switch (ask.kind) {
    case "OFERTA": return td(S.soloOfferPitch(ask.offer));
    case "DILEMA": return td(ask.event.title);
    case "CENA": return t(sayKey(ask.scene.script, "title"));
    case "ENTREVISTA": return td(ask.interview.question);
    case "CELULAR": return td(ask.message.body);
  }
}

/** O que o próximo jogo cobra de quem banca o resultado em público. */
export function boldText(s: S.SoloCareerState): string {
  const { win, lose } = S.previewSoloStake(s, "PALAVRA");
  return t("solo.stake.before", { win: rowsText(win), lose: rowsText(lose) });
}

/** Salário vem em mil dólares. Abaixo de mil, por extenso: "US$ 300". */
export const salaryText = (k: number) => (k < 1 ? formatCurrency(Math.round(k * 1000)) : formatMoneyK(k));

/** "Proposta / Tier 3 / BR/SA / responde em até 3 sem." */
export function offerLine(s: S.SoloCareerState, { kind, tier, region, expiresAbsWeek }: S.SoloOffer): string {
  const left = expiresAbsWeek - S.soloAbsWeek(s);
  return t(left > 0 ? "solo.tierRespondeEmAteSem" : "solo.tierUltimaSemana", { value: t(kind === "RENOVACAO" ? "solo.renovacao" : "solo.proposta"), tier, region, value2: left });
}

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

/** A partida que gerou o recibo. */
export const matchOf = (s: S.SoloCareerState, r?: S.SoloReceipt) => s.history.find((h) => h.id === r?.matchId);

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
    case "COMPRA": return { title: name };
    case "PARTIDA": return { title: t("solo.rc.match", params) };
    case "SEMANA": return { title: t("solo.rc.weekClosed", params) };
    // Da vida fora do servidor o recibo guarda o roteiro e a resposta: a frase sai do catálogo.
    case "CENA": return { title: t(sayKey(r.name!, "title")), why: t(sayKey(r.name!, `${r.note}.out`)) };
    case "CONVERSA": return { title: t("rp.life.talked", params), why: t(`rp.room.tone.${r.note as S.SoloTone}`) };
    case "COMBINADO": return { title: t(r.note === "CUMPRIU" ? "rp.life.done" : "rp.life.broke", { name: t(sayKey(r.name!, "title")) }) };
    case "FUNCAO": return { title: t("rp.life.newRole", { name: td(ROLE_NAME[r.name as S.SoloPlayer["role"]]) }) };
  }
}

export function noteText({ code, name, value = 0, read, rating = 0 }: S.SoloReceiptNote): string {
  if (code === "RELACAO") return t("rp.life.bond", { name: name ?? "", value: signedNumber(value) });
  if (code === "COMBINADO") return pactText({ maps: value, rating });
  if (code === "MEDIA") return closedText({ maps: value, rating });
  if (code === "POR_QUE") return read ? styleWhy(read) : "";
  const params = { name: td(name ?? ""), value: code === "DEGRAU" ? formatNumber(value) : code === "BANCO" ? formatPercent(value / 100) : formatCurrency(value) };
  return code === "FUNCAO" ? t("solo.n.FUNCAO", { name: roleText(name as S.SoloRolePromise) }) : t(`solo.n.${code}`, params);
}

/** Salário e patrocínio caem toda semana: ficam por último. */
const usual = ({ code }: S.SoloReceiptNote) => Number(code === "SALARIO" || code === "PATROCINIOS");
/** O que a virada trouxe, em até quatro linhas: a partida que ela simulou e depois as novidades. A jogada, a pessoa já viu acabar. */
export function turnLines(from: S.SoloCareerState, s: S.SoloCareerState): string[] {
  const game = S.hasPlayedSoloWeek(from) ? undefined : s.history.find((h) => h.season === from.season && h.week === from.week),
    notes = s.receipts?.find((r) => r.kind === "SEMANA")?.notes ?? [];
  return [
    ...(game ? [`${t(game.result === "V" ? "solo.rc.won" : "solo.rc.lost", { us: game.scoreUser, them: game.scoreOpponent, name: td(game.fixture.opponentName) })} · ${t("solo.rc.rating")} ${formatDecimal(game.rating, 2)}`] : []),
    ...[...notes].sort((a, b) => usual(a) - usual(b)).map(noteText),
  ].slice(0, 4);
}

export const causeName = ({ key, value = 0, of, name }: S.SoloReceiptCause): string =>
  t(`solo.c.${key}`, {
    value: key === "MOMENTOS" ? value : key === "APRENDIZADO" ? formatDecimal(value, value < 0.095 ? 2 : 1) : formatDecimal(value, 2), of, name: td(name ?? ""),
  });

/** Clutch, entrada, retake, eco, call, AWP, lurk, âncora, pistol, match point e prorrogação. */
const ALL_MOMENTS = 11;
/** O que a habilidade faz, em etiquetas: pontos no atributo, pontos na chance de cada momento e as regras próprias. */
export function perkEffects(perk: S.SoloPerk): string[] {
  const pts = (v: number) => `${v > 0 ? "+" : "−"}${formatNumber(Math.abs(v))}\u00a0${t("solo.pts.unit")}`,
    moments = Object.entries(perk.moments) as [S.SoloMomentKind, number][],
    everywhere = moments.length === ALL_MOMENTS && moments.every(([, v]) => v === moments[0][1]);
  return [
    ...perk.attributes.map(([at, bonus]) => `${skillName(at)} +${bonus}`),
    ...(everywhere ? [t("solo.perk.everyMoment", { value: pts(moments[0][1]) })] : moments.map(([kind, v]) => t("solo.perk.moment", { name: t(`solo.m.${kind}`), value: pts(v) }))),
    ...(perk.id === "PULSO_PALCO" ? [t("solo.perk.stage", { from: pts(-S.STAGE_PRESSURE.MAXIMA), to: pts(S.STAGE_PRESSURE.MAXIMA * S.STAGE_PUSH) })] : []),
    ...(perk.id === "ROTINA_CAMPEAO"
      ? [t("solo.perk.growth", { pct: formatPercent(S.ROUTINE_GROWTH - 1) }), t("solo.perk.fatigue", { pct: formatPercent(1 - S.ROUTINE_FATIGUE) })] : []),
  ];
}
