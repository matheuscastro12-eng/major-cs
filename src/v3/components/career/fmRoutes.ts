// Endereços do Manager. Lê o hash uma vez, com segurança, e diz para onde cada parada leva.
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import { MAP_IDS } from "../../data/maps";
import { SEASON_CALENDAR } from "../../data/tournaments";
import { legacyHash } from "../../../portalAddress";
import { go } from "../motion/screen";

export const PAGE_IDS = [
  "hub", "inbox", "elenco", "tatica", "treinos", "calendario", "hltv", "olheiros",
  "vestiario", "staff", "mercado", "sala", "diretoria", "academy", "clube", "historia",
] as const;
export type PageId = (typeof PAGE_IDS)[number];
/** Telas internas: têm endereço, mas não linha no menu. */
export type InnerView = "torneio" | "resultado" | "pre-jogo";

export interface FmRoute {
  /** Item aceso no menu. */
  page: PageId;
  view: InnerView | null;
  /** Terceiro segmento: id, mapa, semana ou seção do portal. */
  sub: string;
  /** Quarto segmento: item dentro da seção do portal. */
  item: string;
  /** Página desconhecida ou percent-encoding quebrado. */
  broken: boolean;
}

// "partida" só chega aqui sem partida aberta: a raiz mostra a arena quando há uma.
const ALIAS: Record<string, PageId> = { "": "hub", partida: "hub", "visao-geral": "hub", demo: "sala" };
const PARENT: Record<InnerView, PageId> = {
  torneio: "calendario",
  resultado: "calendario",
  "pre-jogo": "hub",
};

/** null quando o texto não é um percent-encoding válido. */
function decode(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/** Separa antes de decodificar: uma barra codificada continua dentro do id. */
export function parseFmHash(hash: string): FmRoute {
  // O portal atende por draft5 e, em link antigo, por hltv: por dentro ele continua sendo a página hltv.
  const [, tab = "", rawSub = "", rawItem = ""] = legacyHash(hash).replace(/^#/, "").split("/"),
    sub = decode(rawSub),
    item = decode(rawItem),
    view = tab in PARENT ? (tab as InnerView) : null,
    page = view ? PARENT[view] : (ALIAS[tab] ?? PAGE_IDS.find((p) => p === tab));
  return {
    page: page ?? "hub",
    view: sub === null || (view && !sub) ? null : view,
    sub: sub ?? "",
    item: item ?? "",
    broken: !page || sub === null || item === null || (!!view && !sub),
  };
}

/** A escolha do clube: a lista e, com o clube no endereço, a ficha dele. */
export const OWN_CLUB = "propria";
export const pickHref = (brazil: boolean, clubId = "") => `#carreira/${brazil ? "brasil" : "novo"}${clubId && `/${encodeURIComponent(clubId)}`}`;
/** O clube pedido no endereço. Vazio: só a lista. */
export const pickedClub = (hash: string) => decode(hash.split("/")[2] ?? "") ?? "";

/** Todas as carreiras do aparelho. */
export const SAVES = "#carreira/saves";

/** As etapas da análise do elenco. Ela abre a carreira nova, toma a tela inteira e não é página do menu. */
export const ARRIVAL_STEPS = ["clube", "elenco", "decisao"] as const;
export type ArrivalStep = (typeof ARRIVAL_STEPS)[number];
export const arrivalHref = (step: ArrivalStep) => "#carreira/chegada" + (step === "clube" ? "" : "/" + step);
/** null quando o endereço é de outra tela. */
export function arrivalStep(hash: string): ArrivalStep | null {
  const [, tab, step] = hash.split("/");
  return tab === "chegada" ? (ARRIVAL_STEPS.find((x) => x === step) ?? "clube") : null;
}

/** Depois da demissão: o que acabou, e os clubes que ligaram. Toma a tela inteira até ele assinar com um. */
export const JOB_STEPS = ["fim", "propostas"] as const;
export type JobStep = (typeof JOB_STEPS)[number];
export const jobHref = (step: JobStep, clubId = "") => (step === "fim" ? "#carreira/demissao" : fmHref("demissao", ...[step, clubId].filter(Boolean)));
export function jobStepOf(hash: string): { step: JobStep; clubId: string } {
  const [, tab, step, raw = ""] = hash.split("/");
  return { step: (tab === "demissao" && JOB_STEPS.find((x) => x === step)) || "fim", clubId: decode(raw) ?? "" };
}

/** As etapas do balanço de um campeonato. Também toma a tela inteira. */
export const CUP_STEPS = ["campanha", "jogadores", "numeros"] as const;
export type CupStep = (typeof CUP_STEPS)[number];
export const cupStepHref = (id: string, step: CupStep = "campanha") => fmHref("balanco", step, id);
/** null quando o endereço é de outra tela. */
export function cupStepOf(hash: string): { id: string; step: CupStep } | null {
  const [, tab, step, raw = ""] = hash.replace(/^#/, "").split("/"),
    id = tab === "balanco" ? decode(raw) : null;
  return id ? { id, step: CUP_STEPS.find((x) => x === step) ?? "campanha" } : null;
}

/** Estudo do próximo adversário: a sala de demo só com ele. */
export const RIVAL = "rival";
/** A agenda, no dia em que a folga prometida ainda não coube. */
export const REST = "folga";
/** O treino das chamadas do meio do round, com a chave de uma delas depois. Mora em Tática e treino. */
export const CALLS_SUB = "calls";
/** O treino de função, na mesma página de Tática e treino. */
export const ROLES_SUB = "funcoes";
/** A sede do clube, e o país para onde ele pode ir. Mora em Diretoria. */
export const BASE_SUB = "sede";
/** A química do time. Mora no Vestiário. */
export const CHEM_SUB = "quimica";
export const BASE = "#carreira/diretoria/sede";
/** O celular de bastidor abre por cima de qualquer página. */
export const PHONE = "#carreira/draft5/celular";
export const goTo = (href: string) => go(href);
// O portal sai no endereço como draft5.
export const fmHref = (...parts: string[]) =>
  "#carreira/" + parts.map((part, i) => encodeURIComponent(i === 0 && part === "hltv" ? "draft5" : part)).join("/");

/** Tela e item onde a parada se resolve. */
export function stopHref(s: F.FmCareerState, stop: Pick<FmStop, "kind" | "ref">): string {
  const { ref } = stop;
  if (s.fired) return jobHref("fim");
  if (!ref)
    return stop.kind === "LIVE"
      ? fmHref("partida")
      : stop.kind === "LINEUP"
        ? fmHref("elenco")
        : fmHref("pre-jogo", F.getDayContext(s).fixture?.key ?? "");
  switch (ref.kind) {
    case "SALE":
      return fmHref("inbox", ref.messageId);
    case "MAIL":
      return fmHref("inbox", ref.sourceId);
    case "MORALE":
      return fmHref("vestiario", ref.playerId);
    case "DRAW":
      return fmHref("torneio", F.currentCompetitionId(s) ?? "");
    case "TRAINING":
      return ref.cause === "DATE" ? fmHref("treinos") : fmHref("staff", String(ref.block));
    case "REST":
      return fmHref("staff", REST);
    case "CONTRACT":
      return fmHref("elenco", ref.playerId);
    case "WAR":
    case "TRIAL":
    case "TABLE":
    case "LINE":
      return fmHref("mercado", ref.sourceId);
    case "MARKET":
      return fmHref("inbox", ref.sourceId);
    case "COMMS":
      return fmHref("sala", ref.sourceId);
    case "PHONE":
      return fmHref("hltv", "celular", ref.sourceId);
    case "INTERVIEW":
      return fmHref("hltv", "entrevistas", ref.sourceId);
    case "WEEK":
    case "REVIEW":
      return fmHref("resultado", ref.sourceId);
    case "CUT":
      return fmHref("torneio", ref.sourceId);
    case "SEASON":
      return fmHref("diretoria", "temporada");
    case "BOARD":
      return fmHref("diretoria", "ultimato");
  }
}

/** Mesmo destino, ainda que o endereço tenha outra codificação ou apelido. */
export function sameRoute(a: string, b: string): boolean {
  const x = parseFmHash(a),
    y = parseFmHash(b);
  return x.page === y.page && x.view === y.view && x.sub === y.sub && x.item === y.item;
}

/** A tela aberta já é a da parada? O quinteto incompleto se resolve na tabela, e a folga, na semana inteira. */
export function atStop(s: F.FmCareerState, stop: FmStop, hash: string): boolean {
  const { page, sub } = parseFmHash(hash);
  if (stop.kind === "LINEUP") return page === "elenco" && !sub;
  // No grupo ou já assistindo: o treino combinado se resolve ali.
  if (stop.ref?.kind === "TRAINING" && stop.ref.cause === "DATE") return page === "treinos" && !sub;
  if (stop.ref?.kind === "REST" && page === "tatica") return true;
  return sameRoute(hash, stopHref(s, stop));
}

/** A mesa que nasceu desta proposta, se for ela que está aberta. Ela responde à mesma parada da carta: quem já negocia não precisa voltar. */
export const saleTableAt = (s: F.FmCareerState, stop: FmStop, open: string[]): string | undefined =>
  stop.ref?.kind !== "SALE" ? undefined : open.find((hash) => {
    const { page, sub } = parseFmHash(hash);
    return page === "mercado" && F.openTables(s).some((x) => x.id === sub && x.decisionId === stop.id);
  });

/** O endereço aponta para um item que este save não tem. Torneio, resultado e pré-jogo avisam na própria tela. */
export function itemMissing(s: F.FmCareerState, r: FmRoute): boolean {
  if (r.broken) return true;
  const { sub, item } = r;
  if (r.view || !sub) return false;
  const depth = F.getDepth(s),
    has = (list: { id: string }[], id = sub) => list.some((x) => x.id === id);
  switch (r.page) {
    case "inbox":
      return !has(s.inbox);
    case "vestiario":
      return sub !== CHEM_SUB && !has(F.getUserClub(s).players);
    case "staff":
      return sub !== REST && sub !== CALLS_SUB && sub !== ROLES_SUB && !/^[0-4]$/.test(sub);
    case "treinos":
      return sub !== "hoje" && !depth.scrims.some((r) => r.id === sub && r.report);
    case "mercado":
      return !has(depth.tables) && !F.findPlayer(s, sub) && !has(depth.biddingWars) && !has(depth.trials) && !has(F.lineDeals(s)) && (sub === s.userClubId || !has(s.clubs));
    case "sala":
      return sub !== RIVAL && !has(s.comms);
    case "tatica":
      return !(MAP_IDS as string[]).includes(sub) || (item.includes("-") && F.playOf(s, item)?.mapId !== sub);
    case "calendario":
      return !(Number(sub) >= 1 && Number(sub) <= SEASON_CALENDAR.length);
    case "hltv":
      if (!item) return false;
      return sub === "entrevistas"
        ? !has(s.hltv.interviews, item)
        : sub === "celular"
          ? !has(s.immersion.phone.messages, item) && !has(s.immersion.phone.posts, item) && !F.storyOf(s).calls.some((c) => `c${c.id}` === item)
          // Estas têm o próprio aviso: o portal só guarda as últimas semanas.
          : !["noticia", "partida", "time", "jogador", "arquivo", "partidas", "jogadores"].includes(sub);
    // O elenco já tem o próprio aviso de jogador ausente.
    default:
      return false;
  }
}
