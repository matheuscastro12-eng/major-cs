// A fala da mesa. O motor guarda códigos e números; aqui eles viram frase, na voz de quem está do outro lado.
import { formatDate, t, td } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { BenchReason } from "../../../data/marketNow";
import { marketBuyoutK, worthK } from "../../../data/realTeams";
import type { RealPlayer } from "../../../data/realTeams";
import { decimal, weekOf } from "../fmWeek";
import { nickOf, opensText, untilText } from "../fmText";
import { ROLE } from "../roles";
import { cash as moneyK } from "../spotText";

export type Terms = F.ClubTerms | F.PlayerTerms;
export const isClubSide = (x: Terms): x is F.ClubTerms => "cashK" in x;

export type Voice = "clube" | "jogador" | "comprador";
export const voiceOf = (table: Pick<F.NegotiationTable, "kind">, stage: F.TableStage): Voice =>
  table.kind === "VENDA" ? "comprador" : stage === "CLUBE" ? "clube" : "jogador";
type LineCode = F.TableCode | "ABRE" | "EMPRESTA" | "EMPRESTOU" | "FICA" | "BALANCA" | "RIVAL_E_TROCA" | BenchReason | "BANCO_JOGA";
/** O teste da mesa confere que toda fala que o motor produz tem chave. */
export const lineKey = (voice: Voice, code: LineCode) => `mesa.${voice}.${code}` as TranslationKey;

/** O dia do anúncio por extenso: "9 de dezembro". */
const sinceText = (since: string | number | undefined) => (since ? formatDate(String(since), { day: "numeric", month: "long", timeZone: "UTC" }) : "");
const SHELF = { BANCO: "mesa.shelf.BANCO", A_VENDA: "mesa.shelf.A_VENDA", SAINDO: "mesa.shelf.SAINDO" } as const satisfies Record<BenchReason, TranslationKey>;
/** Por que o clube dele já não conta com ele, e desde quando. */
export const shelfText = (data: F.WillReason["data"] = {}) => t(SHELF[data.reason as BenchReason], { since: sinceText(data.since) });
/** Já foi embora do nosso time: até quando joga e o que ele deixa. */
export const goneText = (s: F.FmCareerState, p: RealPlayer) => t("chegada.saiuNota", { week: weekOf(F.monthEnd(s)), role: td(ROLE[p.role]) });

/** Como o outro lado abre a conversa. O clube conta o que já decidiu sobre ele; na renovação, quem está bem quer ficar e quem não está faz esperar. */
function opening(table: F.NegotiationTable, will: number, player: RealPlayer | undefined, shelf: F.ShelfNote | null): LineCode {
  if (table.kind === "EMPRESTIMO") return "EMPRESTA";
  if (table.kind === "RENOVACAO") return will >= 60 ? "FICA" : "BALANCA";
  if (!shelf || table.stage !== "CLUBE") return "ABRE";
  return shelf.reason === "BANCO" && player?.isStarter ? "BANCO_JOGA" : shelf.reason;
}

/** O que o outro lado disse nesta rodada, ou a primeira fala dele. */
export function theirLine(s: F.FmCareerState, table: F.NegotiationTable, will: number, turn?: F.TableTurn): string {
  const target = turn ? undefined : F.findPlayer(s, table.playerId)?.player,
    shelf = target ? F.shelfOf(s, target) : null,
    stage = turn?.stage ?? table.stage,
    data = turn?.data ?? {},
    club = turn?.club ?? table.club,
    player = turn?.player ?? table.player,
    code = !turn ? opening(table, will, target, shelf) : turn.code === "ACEITOU" && table.kind === "EMPRESTIMO" ? "EMPRESTOU" : turn.code === "RIVAL_NA_MESA" && data.nick ? "RIVAL_E_TROCA" : turn.code;
  return t(lineKey(voiceOf(table, stage), code), {
    since: sinceText(shelf?.since), nick: table.playerNick, club: data.club ?? table.clubName, swap: data.nick, price: moneyK(Number(data.priceK ?? 0)),
    cash: moneyK(club.cashK), pct: club.sellOnPct, salary: moneyK(player.salaryK), signing: moneyK(player.signingK), months: player.months,
  });
}

const PIECE = {
  cashK: "mesa.piece.cashK", laterK: "mesa.piece.laterK", swapId: "mesa.piece.swapId", goalBonusK: "mesa.piece.goalBonusK", sellOnPct: "mesa.piece.sellOnPct",
  salaryK: "mesa.piece.salaryK", signingK: "mesa.piece.signingK", months: "mesa.piece.months", releaseClauseK: "mesa.piece.releaseClauseK", promise: "mesa.piece.promise",
} as const satisfies Record<F.TableLever, TranslationKey>;
export const LEVER = {
  cashK: "mesa.lever.cashK", laterK: "mesa.lever.laterK", swapId: "mesa.lever.swapId", goalBonusK: "mesa.lever.goalBonusK", sellOnPct: "mesa.lever.sellOnPct",
  salaryK: "mesa.lever.salaryK", signingK: "mesa.lever.signingK", months: "mesa.lever.months", releaseClauseK: "mesa.lever.releaseClauseK", promise: "mesa.lever.promise",
} as const satisfies Record<F.TableLever, TranslationKey>;

export const promiseLabel = (kind: F.PlayerPromiseKind) => td(F.PROMISE_CATALOG[kind].label);

/** Uma parte da proposta por extenso: "US$ 120 mil à vista". */
export function pieceText(s: F.FmCareerState, lever: F.TableLever, value: string | number): string {
  const said = lever === "swapId" ? nickOf(s, String(value)) : lever === "promise" ? promiseLabel(value as F.PlayerPromiseKind)
    : lever === "sellOnPct" || lever === "months" ? value : moneyK(Number(value));
  return t(PIECE[lever], { value: said });
}
/** A proposta inteira, só com o que ela tem. */
export const offerText = (s: F.FmCareerState, terms: Terms): string =>
  Object.entries(terms).flatMap(([k, v]) => (v ? [pieceText(s, k as F.TableLever, v as string | number)] : [])).join(" · ");

const OURS = { ACEITE: "mesa.we.ACEITE", BLEFE: "mesa.we.BLEFE", PRESSAO: "mesa.we.PRESSAO", SAIDA: "mesa.we.SAIDA" } as const;
export function turnText(s: F.FmCareerState, table: F.NegotiationTable, turn: F.TableTurn): string {
  if (turn.by === "ELES") return theirLine(s, table, 0, turn);
  return turn.code in OURS ? t(OURS[turn.code as keyof typeof OURS]) : offerText(s, (turn.club ?? turn.player)!);
}

const HEAT = ["mesa.heat.0", "mesa.heat.1", "mesa.heat.2", "mesa.heat.3", "mesa.heat.4"] as const;
export const heatText = (heat: F.TableHeat) => t(HEAT[heat]);

const CAUSE: Partial<Record<F.TableCode, TranslationKey>> = {
  BLEFE_COLOU: "mesa.cause.BLEFE_COLOU", BLEFE_PEGO: "mesa.cause.BLEFE_PEGO", RIVAL_NA_MESA: "mesa.cause.RIVAL_NA_MESA", LIGOU_DE_VOLTA: "mesa.cause.LIGOU_DE_VOLTA",
  VAZOU: "mesa.cause.VAZOU",
};
/** Por que o interesse deles está onde está: a jogada, ou o que mudou na nossa última proposta. */
export function heatCause(s: F.FmCareerState, table: F.NegotiationTable): string {
  const mine = table.turns.filter((x) => x.stage === table.stage),
    last = mine.findLast((x) => x.by === "ELES");
  if (!last || last.code === "ACEITOU") return "";
  if (CAUSE[last.code]) return t(CAUSE[last.code]!);
  const offers = mine.filter((x) => x.by === "NOS" && x.code === "OFERTA").map((x) => (x.club ?? x.player)!),
    now = offers.at(-1),
    before = offers.at(-2);
  if (!now) return "";
  if (!before) return t("mesa.cause.first");
  const [lever] = F.changedLevers(before, now),
    value = lever && (now as unknown as Record<string, string | number | null>)[lever];
  return lever ? (value ? pieceText(s, lever, value) : t("mesa.cause.dropped", { lever: t(LEVER[lever]) })) : "";
}

/** Sair na imprensa: antes, a chance e o que acontece; depois, o que aconteceu e a matéria. null quando não é notícia. */
export function leakText(s: F.FmCareerState, table: F.NegotiationTable): { title: string; text: string; articleId?: string } | null {
  // Quem pede mais é o dono dele ou, com o clube já de acordo, o agente.
  const said = (effect: F.LeakEffect) => (effect === "PRECO" && voiceOf(table, table.stage) === "jogador" ? "AGENTE" : effect),
    who = { club: table.clubName, nick: table.playerNick, rise: Math.round(F.LEAK_RISE * 100) };
  if (table.leak) {
    const story = s.hltv.articles.find((a) => a.fact?.kind === "NEGOCIO" && a.fact.playerId === table.playerId && a.fact.to === s.userClubId);
    return { title: t("mesa.leaked"), text: t(`mesa.leaked.${said(table.leak.effect)}`, who), articleId: story?.id };
  }
  const risk = F.leakRisk(s, table);
  return risk && { title: t("mesa.leak.risk", { pct: Math.round(risk.chance * 100) }), text: t(`mesa.leak.${said(risk.effect)}`, { ...who, out: risk.out?.nick }) };
}

export const TEMPER = {
  DURO: "mesa.temper.DURO", APRESSADO: "mesa.temper.APRESSADO", LEAL: "mesa.temper.LEAL", AMBICIOSO: "mesa.temper.AMBICIOSO", GANANCIOSO: "mesa.temper.GANANCIOSO",
} as const satisfies Record<F.DealTemper, TranslationKey>;
export const temperHint = (voice: Voice, temper: F.DealTemper) => t(`mesa.hint.${voice}.${temper}` as TranslationKey);

export const PLAY = { BLEFE: "mesa.play.BLEFE", PRESSAO: "mesa.play.PRESSAO", SAIDA: "mesa.play.SAIDA" } as const;
export const ODDS = { BLEFE: "mesa.odds.BLEFE", PRESSAO: "mesa.odds.PRESSAO", SAIDA: "mesa.odds.SAIDA" } as const;
export type Play = keyof typeof PLAY;

const PROBLEM = {
  NUMERO: "mesa.problem.NUMERO", FORA_DO_TIPO: "mesa.problem.NUMERO", CAIXA: "mesa.problem.CAIXA", CREDITO: "mesa.problem.CREDITO", TROCA: "mesa.problem.TROCA",
  PROMESSA: "mesa.problem.PROMESSA", UMA_COISA: "mesa.problem.UMA_COISA", SEM_MUDANCA: "mesa.problem.SEM_MUDANCA",
} as const satisfies Record<F.TermsProblem, TranslationKey>;
export const problemText = (s: F.FmCareerState, problem: F.TermsProblem) =>
  t(PROBLEM[problem], { cash: moneyK(F.getUserClub(s).balanceK), credit: moneyK(F.creditLeftK(s)) });

const SIGN_PROBLEM = {
  SEM_ACORDO: "mesa.problem.SEM_MUDANCA", CAIXA: "mesa.problem.CAIXA", CREDITO: "mesa.problem.CREDITO", ELENCO_CHEIO: "mesa.block.ELENCO_CHEIO", JOGADOR_SAIU: "mesa.block.SEM_JOGADOR", PARTIDA: "mesa.block.PARTIDA",
  CAMPEONATO: "fm.reason.closed", TROCA_TRAVADA: "mesa.problem.TROCA_TRAVADA",
} as const satisfies Record<F.SignProblem, TranslationKey>;
export const signProblemText = (s: F.FmCareerState, problem: F.SignProblem) =>
  t(SIGN_PROBLEM[problem], { cash: moneyK(F.getUserClub(s).balanceK), credit: moneyK(F.creditLineK(s)) });

const BLOCK = {
  MESA_FECHADA: "mesa.block.MESA_FECHADA", CLUBE_EM_CAMPO: "mesa.block.CLUBE_EM_CAMPO",
  CONGELADO: "mesa.block.CONGELADO", PARTIDA: "mesa.block.PARTIDA", EMPRESTADO: "mesa.block.EMPRESTADO", ELENCO_CHEIO: "mesa.block.ELENCO_CHEIO", NAO_QUER: "mesa.block.NAO_QUER",
  TRAVA: "mesa.block.TRAVA", ESFRIOU: "mesa.block.ESFRIOU", RECEM_ASSINADO: "mesa.block.RECEM_ASSINADO", TITULAR: "mesa.block.TITULAR", JA_EMPRESTADO: "mesa.block.JA_EMPRESTADO",
  LIMITE_EMPRESTIMO: "mesa.block.LIMITE_EMPRESTIMO", MESAS_CHEIAS: "mesa.block.MESAS_CHEIAS", SEM_JOGADOR: "mesa.block.SEM_JOGADOR",
} as const satisfies Record<F.TableBlocker, TranslationKey>;
export function blockText(s: F.FmCareerState, blocker: F.TableBlocker, playerId: string): string {
  const { player, club } = F.findPlayer(s, playerId) ?? {},
    lock = blocker === "MESA_FECHADA" ? F.deskLock(s) : blocker === "CLUBE_EM_CAMPO" ? F.deskLock(s, club?.id) : blocker === "TRAVA" ? F.majorLock(s, player) : null;
  if (blocker === "NAO_QUER" && player && club?.id === s.userClubId) return goneText(s, player);
  return t(BLOCK[blocker], {
    days: F.tableCoolDays(s, playerId), week: weekOf(F.renewalWeek(s, playerId)), club: club?.name ?? "", event: td(lock?.name ?? ""), opens: lock ? opensText(s, lock) : "",
    until: player?.loan ? untilText(s, F.loanEnd(s, player.loan)) : "",
  });
}

const WILL = {
  RANKING_ACIMA: "mesa.will.RANKING_ACIMA", RANKING_ABAIXO: "mesa.will.RANKING_ABAIXO", VAGA_ABERTA: "mesa.will.VAGA_ABERTA", DISPUTA_VAGA: "mesa.will.DISPUTA_VAGA",
  MESMO_IDIOMA: "mesa.will.MESMO_IDIOMA", OUTRO_IDIOMA: "mesa.will.OUTRO_IDIOMA", PALAVRA: "mesa.will.PALAVRA", FASE_BOA: "mesa.will.FASE_BOA", FASE_RUIM: "mesa.will.FASE_RUIM",
  MAJOR: "mesa.will.MAJOR", RESERVA: "mesa.will.RESERVA", CRISE: "mesa.will.CRISE", FIM_CONTRATO: "mesa.will.FIM_CONTRATO", SEM_CLUBE: "mesa.will.SEM_CLUBE", APEGO: "mesa.will.APEGO",
  BEM_TRATADO: "mesa.will.BEM_TRATADO", MAL_TRATADO: "mesa.will.MAL_TRATADO", TESTE: "mesa.will.TESTE", MORAL_ALTA: "mesa.will.MORAL_ALTA", MORAL_BAIXA: "mesa.will.MORAL_BAIXA",
  TITULAR: "mesa.will.TITULAR", BANCO: "mesa.will.BANCO", CASA: "mesa.will.CASA", RELACAO_BOA: "mesa.will.RELACAO_BOA", RELACAO_RUIM: "mesa.will.RELACAO_RUIM",
  ZEBRA: "mesa.will.ZEBRA", SEDE_PERTO: "mesa.will.SEDE_PERTO", SEDE_LONGE: "mesa.will.SEDE_LONGE",
  JOGOU_BEM: "mesa.will.JOGOU_BEM", JOGOU_MAL: "mesa.will.JOGOU_MAL", SEM_TIME: "mesa.will.SEM_TIME", HISTORIA: "mesa.will.HISTORIA", COMPATRIOTA: "mesa.will.COMPATRIOTA",
  EX_COLEGA: "mesa.will.EX_COLEGA", NOME_GRANDE: "mesa.will.NOME_GRANDE", CAPITAO: "mesa.will.CAPITAO",
} as const satisfies Record<Exclude<F.WillCode, "FORA_DOS_PLANOS">, TranslationKey>;
export const willText = ({ code, data }: F.WillReason) => (code === "FORA_DOS_PLANOS" ? shelfText(data)
  : t(code === "VAGA_ABERTA" && !data?.nick ? "mesa.will.VAGA_LIVRE" : code === "FIM_CONTRATO" && data?.months === 1 ? "mesa.will.contractOne"
    : data?.gap === 1 && code === "RANKING_ACIMA" ? "mesa.will.aboveOne" : data?.gap === 1 && code === "RANKING_ABAIXO" ? "mesa.will.belowOne" : WILL[code], data));

const MEMORY = {
  FECHOU: "mesa.memory.FECHOU", PAGOU_PEDIDO: "mesa.memory.PAGOU_PEDIDO", OFENDEU: "mesa.memory.OFENDEU", BLEFOU: "mesa.memory.BLEFOU", SAIU: "mesa.memory.SAIU",
  ULTIMATO: "mesa.memory.ULTIMATO", DESISTIU: "mesa.memory.DESISTIU", PROMESSA: "mesa.memory.PROMESSA",
} as const satisfies Record<F.MemoryCode, TranslationKey>;
export const memoryText = (memory: F.DealMemory) => t(MEMORY[memory.code], { nick: memory.playerNick });

const WISH = { QUER_IR: "mesa.wish.QUER_IR", TANTO_FAZ: "mesa.wish.TANTO_FAZ", QUER_FICAR: "mesa.wish.QUER_FICAR" } as const satisfies Record<F.SaleWish, TranslationKey>;
const WISH_WHY = {
  RANKING: "mesa.wish.why.RANKING", BANCO: "mesa.wish.why.BANCO", MORAL: "mesa.wish.why.MORAL", VITRINE: "mesa.wish.why.VITRINE", CASA: "mesa.wish.why.CASA", NADA: "mesa.wish.why.NADA",
} as const satisfies Record<F.SaleMood["reason"], TranslationKey>;
export const wishText = (nick: string, mood: F.SaleMood) => `${t(WISH[mood.wish], { nick })} ${t(WISH_WHY[mood.reason])}`;

const signedPoints = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${decimal(Math.abs(n), 1)}`;
/** Número e unidade na mesma linha, sem quebrar entre os dois. */
export const withUnit = (value: string | number) => `${value}\u00a0${t("solo.pts.unit")}`;
/** Pontos de chance por round com sinal: "+1,6 pts". */
export const ppText = (n: number) => withUnit(signedPoints(n));
/** A mesma conta em faixa, com a unidade só no fim: "+0,4 a +1,2 pts". */
export const ppRange = (low: number, high: number, key: "mesa.fromTo" | "mesa.signed.scoutSaid" = "mesa.fromTo") =>
  low === high ? ppText(low) : t(key, { low: signedPoints(low), high: ppText(high) });

export const toneOf = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : undefined);

/** Passo dos botões de mais e menos: anda o que faz diferença no tamanho do número. */
export const stepOf = (k: number) => (k < 20 ? 0.5 : k < 100 ? 1 : k < 400 ? 5 : k < 1200 ? 10 : 25);
export const snap = (k: number, step: number) => Math.round(Math.round(k / step) * step * 10) / 10;

/** Valor com que cada alavanca entra na mesa quando é aberta. */
export function leverDefault(s: F.FmCareerState, table: F.NegotiationTable, player: RealPlayer, draft: Terms, lever: F.TableLever): string | number {
  const user = F.getUserClub(s);
  switch (lever) {
    case "laterK":
      return Math.max(3, Math.min(snap(worthK(player) * 0.25, 5), table.kind === "VENDA" ? Infinity : F.creditLeftK(s)));
    case "goalBonusK":
      return Math.max(10, Math.min(500, snap(worthK(player) * 0.2, 10)));
    case "sellOnPct":
      return 10;
    case "swapId":
      return (F.swapCandidate(s, player) ?? user.players.find((p) => !p.loan && p.contractMonths > 0 && !F.heldByMajor(s, p)))?.id ?? "";
    case "signingK":
      return Math.max(1, Math.min(snap((draft as F.PlayerTerms).salaryK * 2, 1), Math.max(1, user.balanceK)));
    case "releaseClauseK": {
      // Quem está livre ainda não tem valor de mercado: vale o do contrato que está na mesa.
      const { salaryK, months } = draft as F.PlayerTerms;
      return Math.max(5, snap((worthK(player) || marketBuyoutK(player.overall, player.overall, months, salaryK)) * 1.5, 5));
    }
    case "promise":
      return F.promiseOptions(s, player)[0] ?? "";
    default:
      return 0;
  }
}
