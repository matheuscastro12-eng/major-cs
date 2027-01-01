import { SOLO_PAGES } from "../solo/shell/soloPages";
import type { ArrivalStep, CupStep, PageId } from "../career/fmRoutes";
import type { Over } from "./over";
import type { Order } from "./screen";

const PAGES: readonly PageId[] = ["hub", "inbox", "calendario", "elenco", "tatica", "treinos", "sala", "vestiario", "staff", "academy", "mercado", "olheiros", "diretoria", "hltv"];
const PORTAL = ["noticias", "partidas", "ranking", "jogadores", "eventos", "transferencias", "pickem", "hall"];

/** Telas vizinhas, na ordem em que cada menu mostra: é o que diz para que lado a troca anda. */
export const ORDER: Order = {
  // Dentro de uma página do Manager o endereço só aponta um item: a carta, o mapa, o jogador. A ficha e o leitor têm o próprio movimento.
  // No Mercado o item é a mesa de negociação, que toma a tela: entra pelo alto, e a volta acha a lista onde estava.
  ...Object.fromEntries(PAGES.filter((page) => page !== "mercado").map((page) => [`carreira/${page}`, []])),
  carreira: PAGES,
  "carreira/hltv": PORTAL,
  // A sede é tela de dentro de Diretoria: entra e sai como uma. Nela, a cidade marcada só troca o assunto no lugar.
  "carreira/diretoria": [""],
  "carreira/diretoria/sede": [],
  // Na escolha do clube, marcar outro troca a ficha no lugar.
  "carreira/novo": [],
  "carreira/brasil": [],
  "carreira/chegada": ["clube", "elenco", "decisao"] satisfies ArrivalStep[],
  // Na lista de propostas, marcar outro clube troca a ficha no lugar.
  "carreira/demissao": ["", "propostas"],
  "carreira/demissao/propostas": [],
  "carreira/balanco": ["campanha", "jogadores", "numeros"] satisfies CupStep[],
  solo: SOLO_PAGES,
  "solo/hltv": PORTAL,
  ut: ["hub", "totw", "passe", "elenco", "evolucoes", "jogar", "online", "battles", "major", "draft", "arena", "historico", "album", "lendas", "dmes", "packs", "capsulas", "cosmeticos", "mercado"],
  "ut/major": ["serie", "suico", "treino"],
  hltv: PORTAL,
  // Recuperar a senha é tela de dentro das duas.
  entrar: ["", "criar"],
};

/** Uma matéria, uma partida, um time ou um jogador do portal. */
const story = (id: string) => /^(noticia|partida|time|jogador)\/./.test(id);
/** Dentro do portal, abrir um item ou ir a outra seção é entrar, e a volta é a quem levou. Outra semana da mesma seção, não. */
const portal = (id: string, from: string | null) => (story(id) || (from !== null && from.split("/")[0] !== id.split("/")[0]) ? "inner" : null);

/** A sede pedida na própria Diretoria também tem volta. De uma cidade a outra, a volta segue a mesma. */
const board = (id: string, from: string | null) => (/^sede(\/|$)/.test(id) && !/^sede(\/|$)/.test(from ?? "") ? "inner" : null);

/** A química é página de dentro do Vestiário, pedida de onde for. Um jogador do elenco abre por cima. */
const room = (id: string, from: string | null) => (id !== "quimica" ? "away" : from !== "quimica" ? "inner" : null);

/**
 * O que abre por cima da página em que a pessoa está, em vez de tirá-la dela: ver um item, resolver e voltar.
 * O que falta aqui é página. Regras em `over.ts`; quem desenha cada endereço da carreira é `career/CareerView.tsx`.
 */
export const OVER: Over = {
  "carreira/elenco": "only",
  "carreira/torneio": "any",
  "carreira/resultado": "any",
  // Jogador de fora. A mesa de negociação toma a tela, e leilão e empréstimo moram na lista do Mercado.
  "carreira/mercado": (id) => (/^(mesa|disputa|cedido|teste)-/.test(id) ? null : "any"),
  "carreira/inbox": "away",
  "carreira/vestiario": room,
  // Uma jogada. O mapa, o veto e o treino são a própria página.
  "carreira/tatica": (id) => (/\/.+-/.test(id) ? "away" : null),
  // Um dia de treino. A semana inteira mora em Tática e treino, e as chamadas têm página.
  "carreira/staff": (id) => (/^(calls|funcoes)\b/.test(id) ? null : "any"),
  "carreira/sala": "away",
  "carreira/calendario": "away",
  "carreira/diretoria": board,
  // O celular não é seção do portal: abre na mão de quem pediu. O que o portal conta abre por cima do jogo e, dentro dele, é página.
  "carreira/draft5": (id, from) => (/^celular(\/|$)/.test(id) ? "only" : from === null && story(id) ? "any" : portal(id, from)),
  "carreira/hltv": (id, from) => (/^celular(\/|$)/.test(id) ? "only" : from === null && story(id) ? "any" : portal(id, from)),
  "solo/hltv": portal,
  "solo/draft5": portal,
  hltv: portal,
  draft5: portal,
};
