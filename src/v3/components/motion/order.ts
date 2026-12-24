import type { PageId } from "../career/fmRoutes";
import type { Order } from "./screen";

const PAGES: readonly PageId[] = ["hub", "inbox", "calendario", "elenco", "tatica", "sala", "vestiario", "staff", "mercado", "olheiros", "diretoria", "hltv"];
const PORTAL = ["noticias", "partidas", "ranking", "jogadores", "eventos", "transferencias", "pickem", "hall"];

/** Telas vizinhas, na ordem em que cada menu mostra: é o que diz para que lado a troca anda. */
export const ORDER: Order = {
  // Dentro de uma página do Manager o endereço só aponta um item: a carta, o mapa, o jogador. A ficha e o leitor têm o próprio movimento.
  ...Object.fromEntries(PAGES.map((page) => [`carreira/${page}`, []])),
  carreira: PAGES,
  "carreira/hltv": PORTAL,
  solo: ["hub", "radar", "jornada", "evolucao", "hltv"],
  "solo/hltv": PORTAL,
  ut: ["elenco", "evolucoes", "totw", "online", "competitivo", "suico", "arena", "passe", "packs", "capsulas", "dmes", "mercado"],
  hltv: PORTAL,
};
