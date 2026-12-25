// Lista comprida do portal: o recorte escolhido, a busca pelo nome e quantas linhas estão à vista.
import { useState } from "react";
import type { RegionId } from "../../data/realTeams";
import { TOP_CLUBS } from "../../engine/hltv/hltvEngine";
import { t } from "../../i18n";

/** Quantas linhas uma lista mostra por vez. */
export const PAGE = 50;

/** O que a pessoa escolheu continua lá quando ela volta da página que abriu. */
const kept = new Map<string, unknown>();
export function useKept<T>(key: string, first: T) {
  const [value, set] = useState(() => (kept.has(key) ? (kept.get(key) as T) : first));
  return [value, (next: T) => { kept.set(key, next); set(next); }] as const;
}

/** De página em página. Outra lista começa do começo. */
export function useMore(key: string, list: string) {
  const [{ at, pages }, keep] = useKept(key, { at: list, pages: 1 }),
    now = at === list ? pages : 1;
  return [now, () => keep({ at: list, pages: now + 1 })] as const;
}

export const REGION: Record<RegionId, () => string> = {
  EU: () => t("ut.region.eu"), "BR/SA": () => t("hltv.southAmerica"), CIS: () => t("ut.region.cis"), NA: () => t("ut.region.na"), ASIA: () => t("ut.region.asia"),
};
/** O recorte dos maiores clubes. */
export const TOP = () => t("hltv.top", { n: TOP_CLUBS });
/** As regiões que a lista tem, sempre na mesma ordem. */
export const regionsOf = (rows: { region: RegionId | null }[]) =>
  (Object.keys(REGION) as RegionId[]).filter((r) => rows.some((x) => x.region === r)).map((id) => ({ id, label: REGION[id]() }));

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Procura sem ligar para acento nem caixa. */
export const finds = (query: string, ...names: string[]) => names.some((n) => plain(n).includes(plain(query.trim())));

export const chunks = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
