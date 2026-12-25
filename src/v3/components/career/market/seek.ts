// O que a pessoa pediu à lista do mercado: quem passa, em que ordem e de que países ainda dá para escolher.
import * as F from "../../../engine/career/fmCareer";
import { regionOfNation } from "../../../data/realTeams";
import type { RegionId } from "../../../data/realTeams";
import { getLocale, t } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { countryName } from "../../../i18n/country";
import { finds, REGION } from "../../portal/lists";

const mid = (r: readonly [number, number] | null) => (r ? (r[0] + r[1]) / 2 : 0);
/** `first`: o lado que interessa primeiro. 1 é do menor para o maior; -1, do maior para o menor. */
export const SORT = {
  score: { label: "mkt.sort.score", first: -1, by: (x) => x.score },
  level: { label: "mkt.col.level", first: -1, by: (x) => mid(x.view.overall) },
  price: { label: "mkt.col.fee", first: 1, by: (x) => mid(x.priceK) },
  salary: { label: "mkt.col.salary", first: 1, by: (x) => mid(x.salaryK) },
  age: { label: "mkt.age", first: 1, by: (x) => x.player.age },
  field: { label: "mesa.close.field", first: -1, by: (x, s) => mid(F.arrivalRange(s, x.player, mid(x.salaryK))) },
  will: { label: "mkt.col.will", first: -1, by: (x) => x.will.score },
} as const satisfies Record<string, { label: TranslationKey; first: 1 | -1; by: (x: F.MarketTarget, s: F.FmCareerState) => number }>;
export type SortKey = keyof typeof SORT;

export interface Look {
  query: string;
  role: string;
  /** Código do país. Vazio: todos. */
  nation: string;
  affordable: boolean;
  willing: boolean;
  loose: boolean;
  sort: SortKey;
  dir: 1 | -1;
}
export const OPEN: Look = { query: "", role: "", nation: "", affordable: true, willing: true, loose: false, sort: "score", dir: -1 };
/** Algum filtro ligado além dos que a tela já abre marcados. */
export const narrowed = (look: Look) => (Object.keys(OPEN) as (keyof Look)[]).some((k) => k !== "sort" && k !== "dir" && look[k] !== OPEN[k]);
/** Outra coluna começa pelo lado que interessa; a mesma vira de lado. */
export const sortBy = (look: Look, sort: SortKey): Look => ({ ...look, sort, dir: look.sort === sort ? (look.dir === 1 ? -1 : 1) : SORT[sort].first });

/** Travas da casa, iguais para todo mundo: a lista fica na tela e diz o que resolver antes. */
export const HOUSE: readonly (F.TableBlocker | null)[] = ["PARTIDA", "CONGELADO", "MESAS_CHEIAS"];
/** Quem procura pelo nome quer achar, mesmo que não caiba no caixa ou não queira vir. */
const passes = (s: F.FmCareerState, x: F.MarketTarget, look: Look) =>
  look.query.trim() ? finds(look.query, x.player.nick, x.club?.name ?? t("market.agenteLivre"))
    : (!look.affordable || x.fits) && (!look.willing || !x.blocker || F.opensLater(x.blocker) || HOUSE.includes(x.blocker)) && (!look.loose || !x.club || !!F.shelfOf(s, x.player));

export interface Nation { code: string; name: string; count: number }

export function seek(s: F.FmCareerState, look: Look): { list: F.MarketTarget[]; nations: { region: string; list: Nation[] }[] } {
  const open = F.marketTargets(s).filter((x) => (!look.role || x.player.role === look.role) && passes(s, x, look)),
    { by } = SORT[look.sort],
    // Empate fica na ordem do que mais serve ao time, que é a de chegada.
    list = open.filter((x) => !look.nation || x.player.nationality === look.nation).map((x) => ({ x, at: by(x, s) }))
      .sort((a, b) => (a.at - b.at) * look.dir).map(({ x }) => x);
  return { list, nations: nationsOf(open, look.nation, F.getUserClub(s).region) };
}

/** Os países de quem passa pelos outros filtros, com quantos nomes cada um traz. A região do clube vem primeiro. */
function nationsOf(open: F.MarketTarget[], chosen: string, home: RegionId) {
  const count = new Map<string, number>(chosen ? [[chosen, 0]] : []);
  for (const { player: { nationality: code } } of open) count.set(code, (count.get(code) ?? 0) + 1);
  const all = [...count].map(([code, n]) => ({ code, name: countryName(code), count: n })).sort((a, b) => a.name.localeCompare(b.name, getLocale()));
  return (Object.keys(REGION) as RegionId[]).sort((a, b) => Number(b === home) - Number(a === home))
    .map((id) => ({ region: REGION[id](), list: all.filter((n) => regionOfNation(n.code) === id) })).filter((r) => r.list.length > 0);
}
