// O que abre por cima da página. A de baixo continua montada: rolagem, filtro e foco esperam lá.
import { useSyncExternalStore } from "react";

/**
 * Onde abre o item de uma lista, quando é pedido de outra tela do mesmo modo:
 *   "any"   por cima, de qualquer lugar. Quem chega por link abre a página inteira.
 *   "only"  só existe por cima. Quem chega por link encontra a lista embaixo.
 *   "away"  por cima, menos da própria lista, que já mostra o item nela mesma.
 *   null    página, sempre.
 */
export type Reach = "any" | "only" | "away" | null;
/** Por endereço da lista: { "carreira/torneio": "any" } vale para `#carreira/torneio/<id>`. */
export type Over = Record<string, Reach | ((id: string) => Reach)>;

/** O que a pessoa vê: a página e o que está aberto por cima. */
export interface Spot {
  page: string;
  over: string;
  /** O que estava por cima antes deste: é para onde o Voltar leva. Vazio, a própria página. */
  from: string;
  /** Passos do histórico entre a página e o que está por cima. */
  depth: number;
}
/** Cada passo do histórico guarda como foi aberto. Sem isso, voltar a uma página cheia abriria uma gaveta. */
type Mark = Omit<Spot, "over">;

/** Uma página, sem nada por cima. */
export const flat = (page: string): Spot => ({ page, over: "", from: "", depth: 0 });
const pathOf = (hash: string) => hash.replace(/^#/, "");
const modeOf = (hash: string) => pathOf(hash).split("/")[0];

/** A lista a que o endereço pertence e onde o item dela abre. A mais comprida vence. */
function listOf(rules: Over, hash: string): { list: string; reach: Reach } | null {
  const steps = pathOf(hash).split("/");
  for (let i = steps.length - 1; i > 0; i--) {
    const list = steps.slice(0, i).join("/"),
      rule = rules[list],
      id = steps.slice(i).join("/");
    if (rule && id) return { list, reach: typeof rule === "function" ? rule(id) : rule };
  }
  return null;
}

/** O que só existe por cima não tem página para abrir inteira. */
export const paged = (rules: Over, hash: string) => listOf(rules, hash)?.reach !== "only";

/** Aonde leva um pedido novo, feito de onde a pessoa está. */
export function ask(rules: Over, now: Spot, to: string): Spot {
  const found = listOf(rules, to),
    near = !!now.page && modeOf(now.page) === modeOf(to),
    // A própria lista está na página: o item se mostra nela.
    home = !!found && `${pathOf(now.page)}/`.startsWith(`${found.list}/`);
  if (found?.reach && near && (found.reach !== "away" || !home)) return { page: now.page, over: to, from: now.over, depth: now.depth + 1 };
  return found?.reach === "only" ? { page: `#${found.list}`, over: to, from: "", depth: 1 } : flat(to);
}

const markOf = ({ page, from, depth }: Spot): { rtm: Mark } => ({ rtm: { page, from, depth } });
const markIn = (state: unknown) => (state as { rtm?: Mark } | null)?.rtm;
/** O passo do histórico em que a pessoa está. Sem marca, é um pedido novo. */
export function read(rules: Over, now: Spot, hash: string, state: unknown): Spot {
  const mark = markIn(state);
  if (!mark) return ask(rules, now, hash);
  return mark.depth > 0 ? { ...mark, over: hash } : flat(hash);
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
  // Fechou e já foi a outro lugar no mesmo gesto: o passo da gaveta que saiu fica para ele.
  const to = leaving && next.over && next.page === now.page ? { ...next, depth: leaving } : next,
    push = fresh && !leaving;
  leaving = 0;
  if (to.over && to.depth === 1 && to.page !== now.page) {
    // A gaveta chegou antes da página dela: a página entra primeiro, para o Voltar fechar em vez de sair.
    put(flat(to.page), push);
    put(to, true);
  } else put(to, push);
  return to;
}
/** Volta no histórico ao passo da página. Espera o gesto terminar: até lá, `record` pode aproveitar o passo. */
export function leave(depth: number) {
  leaving = depth;
  setTimeout(() => {
    // Outro endereço já entrou por fora: o passo da gaveta ficou para trás e não há o que desfazer.
    if (leaving && markIn(history.state)?.depth === leaving) history.go(-leaving);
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
