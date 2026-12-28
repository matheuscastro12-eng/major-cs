// O que abre por cima da página. A de baixo continua montada: rolagem, filtro e foco esperam lá.
import { useSyncExternalStore } from "react";
import { draft5Hash, samePortalHash } from "../../../portalAddress";

/**
 * Onde abre o item de uma lista, quando é pedido de outra tela do mesmo modo:
 *   "any"   por cima, de qualquer lugar. Quem chega por link abre a página inteira.
 *   "only"  só existe por cima. Quem chega por link encontra a lista embaixo.
 *   "away"  por cima, menos da própria lista, que já mostra o item nela mesma.
 *   "inner" página de dentro da lista. A volta leva a quem a pediu, ainda que seja a própria lista.
 *   null    página, sempre.
 */
export type Reach = "any" | "only" | "away" | "inner" | null;
/**
 * Por endereço da lista: { "carreira/torneio": "any" } vale para `#carreira/torneio/<id>`. `from` é o que a página mostra
 * dessa lista ("" na lista inteira), e null quando o pedido vem de outro lugar.
 */
export type Over = Record<string, Reach | ((id: string, from: string | null) => Reach)>;

/** O que a pessoa vê: a página e o que está aberto por cima. */
export interface Spot {
  page: string;
  over: string;
  /** O que estava por cima antes deste: é para onde o Voltar leva. Vazio, a própria página. */
  from: string;
  /** Passos do histórico entre a página e o que está por cima. */
  depth: number;
  /** De onde se entrou nesta página por um link do miolo, e quantos passos do histórico até lá. Vindo do menu, nada. */
  up: { to: string; steps: number } | null;
}
/** Cada passo do histórico guarda como foi aberto. Sem isso, voltar a uma página cheia abriria uma gaveta. */
type Mark = Omit<Spot, "over"> & { n: number };

/** Uma página, sem nada por cima. */
export const flat = (page: string, up: Spot["up"] = null): Spot => ({ page, over: "", from: "", depth: 0, up });
const pathOf = (hash: string) => hash.replace(/^#/, "");
const modeOf = (hash: string) => pathOf(hash).split("/")[0];
const pageOf = (hash: string) => pathOf(hash).split("/")[1] || "hub";
/** Por onde só se passa: a partida e a escolha de clube não são lugar para onde voltar. No HLTV solto, "partida" é a página de um jogo. */
const PASSING = new Set(["partida", "novo", "brasil"]);
const passing = (hash: string) => modeOf(hash) !== "hltv" && modeOf(hash) !== "draft5" && PASSING.has(pageOf(hash));

/** A lista a que o endereço pertence, onde o item dela abre e se ela já está na tela. A mais comprida vence. */
function listOf(rules: Over, hash: string, page = ""): { list: string; reach: Reach; home: boolean } | null {
  const steps = pathOf(hash).split("/");
  for (let i = steps.length - 1; i > 0; i--) {
    const list = steps.slice(0, i).join("/"),
      rule = rules[list],
      id = steps.slice(i).join("/"),
      home = `${pathOf(samePortalHash(page))}/`.startsWith(`${samePortalHash(list)}/`);
    if (rule && id) return { list, reach: typeof rule === "function" ? rule(id, home ? pathOf(page).slice(list.length + 1) : null) : rule, home };
  }
  return null;
}

/** O que só existe por cima não tem página para abrir inteira. */
export const paged = (rules: Over, hash: string) => listOf(rules, hash)?.reach !== "only";

/** O caminho de volta de uma página nova. Trocar de mapa ou de semana dentro dela não muda de onde se veio, nem por uma faixa que é menu. */
function upFrom(now: Spot, to: string, menu: boolean): Spot["up"] {
  if (pageOf(to) === "hub" || passing(to) || passing(now.page)) return null;
  if (!now.over && pageOf(now.page) === pageOf(to)) return now.up && { ...now.up, steps: now.up.steps + 1 };
  return menu ? null : { to: now.over || now.page, steps: 1 };
}

/** Aonde leva um pedido novo, feito de onde a pessoa está. `menu`: veio do menu, que troca de página sem deixar volta. */
export function ask(rules: Over, now: Spot, to: string, menu = false): Spot {
  // Link antigo do portal, com hltv, conta como o mesmo endereço com draft5.
  to = draft5Hash(to);
  now = shown(now);
  const found = listOf(rules, to, now.page),
    near = !!now.page && modeOf(now.page) === modeOf(to),
    page = !found?.reach || found.reach === "inner" || (found.reach === "away" && found.home);
  if (!page && near) return shown({ page: now.page, over: to, from: now.over, depth: now.depth + 1, up: now.up });
  // O HLTV aberto da Central fala da carreira: o que ele manda ver nela tem volta até ele.
  const inner = found?.reach === "inner",
    up = !(near || modeOf(now.page) === "hltv" || modeOf(now.page) === "draft5") || (inner && menu) ? null : inner ? { to: now.over || now.page, steps: 1 } : upFrom(now, to, menu);
  const spot = found?.reach === "only" ? { page: `#${found.list}`, over: to, from: "", depth: 1, up } : flat(to, up);
  return shown(spot);
}

/** O portal aparece na barra como draft5, também quando o pedido veio por um link antigo com hltv. */
function shown(s: Spot): Spot {
  const up = s.up && { ...s.up, to: draft5Hash(s.up.to) };
  return { ...s, page: draft5Hash(s.page), over: draft5Hash(s.over), from: draft5Hash(s.from), up };
}

/** Número de cada passo do histórico, para saber se ainda se está nele. Recarregar não repete número. */
let steps = Date.now();
const markOf = ({ page, from, depth, up }: Spot): { rtm: Mark } => ({ rtm: { page, from, depth, up, n: ++steps } });
const markIn = (state: unknown) => (state as { rtm?: Mark } | null)?.rtm;
/** O passo do histórico em que a pessoa está. Sem marca, é um pedido novo. */
export function read(rules: Over, now: Spot, hash: string, state: unknown): Spot {
  const mark = markIn(state);
  if (!mark) return ask(rules, now, hash);
  const { page, from, depth, up } = shown({ ...mark, over: "" });
  return depth > 0 ? { page, over: draft5Hash(hash), from, depth, up } : flat(draft5Hash(hash), up);
}

let now = flat("");
/** Quem abriu a gaveta: é para onde o foco volta, e o que ela não pode tampar. */
let opener: HTMLElement | null = null;
/** O último pedido veio do dedo ou do mouse. Tecla não anima, nem link aberto direto. */
let hand = false;
const listeners = new Set<() => void>();
/** Chama `fn` a cada mudança de lugar. Devolve quem desliga. */
export const watchSpot = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const spot = () => now;
export const useSpot = () => useSyncExternalStore(watchSpot, spot, spot);
/** Só o endereço aberto por cima da página, ou vazio. */
export const useOver = () => useSyncExternalStore(watchSpot, () => now.over, () => "");
/** O caminho de volta da página, ou nada. */
export const useUp = () => useSyncExternalStore(watchSpot, () => now.up?.to ?? "", () => "");
export const openedBy = () => ({ opener, hand });
/** Onde a pessoa está olhando: o que está aberto por cima ou, sem nada, a página. */
export const front = (): ParentNode => document.querySelector("dialog.peek[open]") ?? document;
/** Muda o que está na tela. Quem desenha a troca é `screen.ts`. */
export function place(next: Spot, by?: { opener: HTMLElement | null; hand: boolean }) {
  if (next.over && !now.over) opener = by?.opener ?? null;
  hand = by?.hand ?? false;
  now = next;
  for (const fn of listeners) fn();
}

/** Passos que o histórico ainda vai andar para trás porque a gaveta fechou. */
let leaving = 0;
/**
 * Escreve no histórico o lugar aonde se vai. `fresh`: em passo novo; senão, no lugar do atual.
 * Devolve o lugar com a distância certa até a página.
 */
export function record(next: Spot, fresh: boolean): Spot {
  const put = (s: Spot, push: boolean) => history[push ? "pushState" : "replaceState"](markOf(s), "", s.over || s.page);
  const push = fresh && !leaving,
    // Fechou e já foi a outro lugar no mesmo gesto: o passo da gaveta que saiu fica para ele.
    to = !leaving ? next : next.over && next.page === now.page ? { ...next, depth: leaving } : { ...next, up: next.up && { ...next.up, steps: next.up.steps - 1 + leaving } };
  leaving = 0;
  if (to.over && to.depth === 1 && to.page !== now.page) {
    // A gaveta chegou antes da página dela: a página entra primeiro, para o Voltar fechar em vez de sair.
    put(flat(to.page, to.up), push);
    put(to, true);
  } else put(to, push);
  return to;
}
/** Volta no histórico ao passo da página. Espera o gesto terminar: até lá, `record` pode aproveitar o passo. */
export function leave(depth: number) {
  const at = markIn(history.state)?.n;
  leaving = depth;
  setTimeout(() => {
    // Outro endereço já entrou por fora: o passo da gaveta ficou para trás e não há o que desfazer.
    if (leaving && markIn(history.state)?.n === at) history.go(-leaving);
    leaving = 0;
  });
}
/** Lê o endereço em que o navegador está e deixa a marca nele, se for novo. */
export function land(rules: Over): Spot {
  const next = read(rules, now, location.hash, history.state);
  return markIn(history.state) ? next : record(next, false);
}
/** Onde o jogo começa: pelo histórico, se foi recarregado, ou pelo link. */
export function begin(rules: Over): Spot {
  now = land(rules);
  return now;
}
