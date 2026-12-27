// O que a tela de escolher o clube procura, filtra e ordena.
import { DORMANT_ORGS, wakeOrg } from "../../../data/dormantOrgs";
import type { ComebackTemper, DormantOrg, FeatPlace } from "../../../data/dormantOrgs";
import type { RealClub, RegionId } from "../../../data/realTeams";
import type { BasePlace, ClubOffer, CustomClubInput, Difficulty } from "../../../engine/career/fmCareer";
import { t } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";

export const REGION = {
  EU: "ut.region.eu", CIS: "ut.region.cis", "BR/SA": "pick.sa", ASIA: "ut.region.asia", NA: "ut.region.na",
} as const satisfies Record<RegionId, TranslationKey>;
export const REGIONS = Object.keys(REGION) as RegionId[];
/** A região de quem joga: em português, os clubes daqui vêm antes e já filtrados. */
export const homeRegion = (locale: string): RegionId | "" => (locale.startsWith("pt") ? "BR/SA" : "");

export const DIFFICULTY = {
  FACIL: "pick.FACIL", MEDIA: "pick.MEDIA", DIFICIL: "pick.DIFICIL", MUITO_DIFICIL: "pick.MUITO_DIFICIL",
} as const satisfies Record<Difficulty, TranslationKey>;

/** Quantas posições separam o clube do que a diretoria pede. */
export const awayLine = (count: number): string => (count <= 0 ? t("pick.in") : count === 1 ? t("pick.awayOne") : t("pick.away", { count }));

// ─── Orgs que voltam ─────────────────────────────────────────────────────────

export const TEMPER = {
  GIGANTE: ["volta.GIGANTE", "volta.GIGANTE.note"], SAUDADE: ["volta.SAUDADE", "volta.SAUDADE.note"], DIVIDA: ["volta.DIVIDA", "volta.DIVIDA.note"], PROJETO: ["volta.PROJETO", "volta.PROJETO.note"],
} as const satisfies Record<ComebackTemper, [TranslationKey, TranslationKey]>;
export const FEAT = { 1: "volta.feat.1", 2: "volta.feat.2", 4: "volta.feat.4", 8: "volta.feat.8", 0: "volta.feat.0" } as const satisfies Record<FeatPlace, TranslationKey>;
export interface Comeback { org: DormantOrg; club: RealClub }
/** As que já tiveram time. Na Jornada Brasil, só as daqui. */
export const comebacksOf = (brazil: boolean): Comeback[] => DORMANT_ORGS.filter((org) => !brazil || org.region === "BR/SA").map((org) => ({ org, club: wakeOrg(org) }));
export const findComebacks = (list: readonly Comeback[], query: string): Comeback[] => {
  const text = fold(query);
  return text ? list.filter(({ org }) => [org.name, org.tag].map(fold).some((x) => x.includes(text))) : [...list];
};

export const SORT = {
  rank: (x) => x.club.vrsRank,
  room: (x) => -x.room,
  cash: (x) => -x.club.balanceK,
} as const satisfies Record<string, (x: ClubOffer) => number>;
export type SortKey = keyof typeof SORT;

export interface Start { label: TranslationKey; offer: ClubOffer }
/** Para quem chega sem um clube em mente: o mais forte da lista e, entre os outros, o que tem mais folga para a meta. */
export function startsOf(offers: readonly ClubOffer[]): Start[] {
  const [strongest, ...others] = offers;
  if (!strongest) return [];
  const learn = others.length ? others.reduce((a, b) => (b.room > a.room ? b : a)) : null;
  return [{ label: "pick.win", offer: strongest }, ...(learn ? [{ label: "pick.learn", offer: learn } as const] : [])];
}

const LEET: Record<string, string> = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" };
/** Nick troca letra por número: quem digita "simple" quer o s1mple, e "virtus pro" é a Virtus.pro. */
export const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[013457]/g, (d) => LEET[d]).replace(/[^\p{L}\p{N}]/gu, "");

export interface Hit { offer: ClubOffer; /** O jogador que a busca achou neste clube. */ nick?: string }
/** Clubes pelo nome, pela sigla ou por quem joga neles. Primeiro o nome inteiro, depois o que começa com o texto; e o clube antes do jogador. */
export function findClubs(offers: readonly ClubOffer[], query: string): Hit[] {
  const text = fold(query);
  if (!text) return offers.map((offer) => ({ offer }));
  return offers
    .flatMap((offer) => {
      const { club } = offer,
        names = [club.name, club.tag].map(fold),
        name = names.find((x) => x.includes(text)),
        nick = name ? undefined : club.players.map((p) => p.nick).find((x) => fold(x).includes(text)),
        hit = name ?? (nick && fold(nick));
      return hit ? [{ offer, nick, at: names[0] === text ? 0 : (hit.startsWith(text) ? 1 : 3) + (nick ? 1 : 0) }] : [];
    })
    .sort((a, b) => a.at - b.at)
    .map(({ offer, nick }) => ({ offer, nick }));
}

// ─── A organização da pessoa ─────────────────────────────────────────────────

export const ORG_COLORS: [hex: string, name: TranslationKey][] = [
  ["#ff7a1a", "career.org.orange"], ["#f2c230", "career.org.yellow"], ["#35b06f", "career.org.green"], ["#2aa7c4", "career.org.cyan"],
  ["#3b7ddd", "career.org.blue"], ["#e04848", "career.org.red"], ["#e8ebf0", "career.org.white"], ["#5b6675", "career.org.gray"],
];
/** Parte de baixo do escudo. */
const SHADE = "#12151c";

export interface Org { name: string; tag: string; color: string; /** Onde ela começa morando. */ base: BasePlace; /** Sem ninguém: a pessoa monta os cinco. */ empty: boolean }
export const blankOrg: Org = { name: "", tag: "", color: ORG_COLORS[0][0], base: "HOME", empty: false };

/** Sigla pelas iniciais. Nome de uma palavra só usa as três primeiras letras. */
export function tagFrom(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).map((w) => [...w]);
  return (words.length > 1 ? words.map(([first]) => first) : (words[0] ?? []).slice(0, 3)).join("").toUpperCase().slice(0, 5);
}
/** O que a pessoa preencheu, do jeito que a carreira recebe. `ghost` é o nome mostrado enquanto falta um. */
export const orgInput = ({ name, tag, color, base, empty }: Org, ghost: string): CustomClubInput =>
  ({ name: name.trim() || ghost, tag: tag.trim() || tagFrom(name) || "?", region: "BR/SA", primaryColor: color, secondaryColor: SHADE, ...(base !== "HOME" && { base }), ...(empty && { empty }) });
