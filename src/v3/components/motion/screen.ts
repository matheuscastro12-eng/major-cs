// Troca de tela: de onde para onde a pessoa foi, e o movimento que conta isso.
import { draft5Hash, legacyHash } from "../../../portalAddress";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { ask, begin, flat, land, leave, paged, place, record, spot } from "./over";
import type { Over, Spot } from "./over";
import { titleOf } from "./title";
import { calm, ms, token } from "./tokens";

/** Do lado (abas vizinhas), para dentro (detalhe), para fora (voltar), entrando ou saindo da partida, ou sem movimento. */
export type Move = "next" | "prev" | "in" | "out" | "scene" | "cut";
const BACK: Record<Move, Move> = { next: "prev", prev: "next", in: "out", out: "in", scene: "scene", cut: "cut" };

/**
 * Ordem das telas irmãs, por endereço do pai: { carreira: ["hub", "inbox"], "carreira/hltv": [...] }. O que falta na lista é tela
 * de dentro. Lista vazia: o que vem depois do endereço é um item da mesma tela (a carta aberta, o mapa), e nada se move.
 */
export type Order = Record<string, readonly string[]>;

/** Do cartaz do site à central, e dela a um modo. */
const FLOOR: Record<string, number> = { "": 0, hub: 1 };
const floor = (mode: string) => FLOOR[mode] ?? 2;
const steps = (hash: string) => hash.replace(/^#/, "").split("/").filter(Boolean);
const modeOf = (hash: string) => steps(hash)[0] ?? "";

/** O palco da partida. No HLTV solto, "partida" é a página de um jogo, como outra qualquer. */
const onStage = ([mode, page]: string[]) => page === "partida" && mode !== "hltv";
/** Movimento de um endereço a outro, sem saber do histórico. */
export function moveOf(order: Order, from: string, to: string): Move {
  // A ordem das telas conhece o portal pelo nome de dentro, hltv: com draft5 ele deixaria de ser vizinho das outras abas.
  const a = steps(legacyHash(from)), b = steps(legacyHash(to));
  if (onStage(a) || onStage(b)) return "scene";
  if (modeOf(from) !== modeOf(to)) return floor(modeOf(to)) >= floor(modeOf(from)) ? "in" : "out";
  for (let i = 1; i < 4; i++) {
    const list = order[a.slice(0, i).join("/")];
    if (list && !list.length) return "cut";
    // "hub" e vazio são a primeira aba, com o nome que ela tiver.
    const at = (s?: string) => (!list ? -1 : !s || (i === 1 && s === "hub") ? 0 : list.indexOf(s)),
      [p, q] = [at(a[i]), at(b[i])];
    if (p >= 0 && q >= 0) {
      if (p === q) continue;
      return q > p ? "next" : "prev";
    }
    if (a[i] === b[i]) continue;
    return q >= 0 || !b[i] ? "out" : "in";
  }
  return "cut";
}

/** Rolagem da página e do painel, e o link que tirou a pessoa dali. */
type Top = [page: number, pane: number, link?: string | null];
/**
 * Guarda o caminho feito. Voltar para a tela anterior, por link ou pelo navegador, faz o movimento ao contrário e
 * devolve a rolagem de quando se saiu dela e o que foi apertado. Da partida, não: a tela abre no alto, onde está o resultado.
 */
export function trail(order: Order, start: string) {
  const past: { hash: string; move: Move; top: Top }[] = [{ hash: start, move: "cut", top: [0, 0] }];
  return (to: string, top: Top, { instead, history, deeper }: {
    /** A tela nova toma o lugar da atual no caminho, e a volta passa direto por ela. */
    instead?: boolean;
    /** Quem mandou foi o navegador, que pode voltar vários passos de uma vez. */
    history?: boolean;
    /** Um link do miolo levou a outra página: a pessoa entrou nela, ainda que as duas sejam irmãs no menu. */
    deeper?: boolean;
  } = {}): { from: string; move: Move; top: Top | null } => {
    const here = past[past.length - 1],
      before = past[past.length - 2],
      from = here.hash;
    if (from === to) return { from, move: "cut", top: null };
    let at = past.length - 2;
    if (history) while (at > 0 && past[at].hash !== to) at--;
    if (past[at]?.hash === to) {
      const [next] = past.splice(at + 1);
      return { from, move: BACK[next.move], top: here.move === "scene" ? null : past[at].top };
    }
    here.top = top;
    const way = (a: string) => {
        const move = moveOf(order, a, to);
        return deeper && (move === "next" || move === "prev" || move === "out") && steps(a)[1] !== steps(to)[1] ? "in" : move;
      },
      move = way(from);
    if (instead && before) past.pop();
    past.push({ hash: to, move: instead && before ? way(before.hash) : move, top: [0, 0] });
    if (past.length > 60) past.shift();
    return { from, move, top: null };
  };
}

const inView = (el: Element) => {
  const r = el.getBoundingClientRect();
  // Texto só para leitor de tela ocupa um ponto.
  return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
};
/** As partes da tela à vista, na ordem em que se lê: o título, o assunto e o resto. */
function parts(screen: Element): Element[] {
  const seen = (el: Element) => [...el.children].filter(inView);
  let list = seen(screen);
  while (list.length === 1 && seen(list[0]).length) list = seen(list[0]);
  // Cabeçalho e um miolo só: o miolo entra por partes.
  if (list.length === 2 && list[1].childElementCount > 1) list = [list[0], ...seen(list[1])];
  return list.length ? list.slice(0, 12) : [screen];
}
/** Do lado, entre irmãs do menu; de baixo, ao entrar; de cima, ao voltar. */
const FROM: Record<Exclude<Move, "scene" | "cut">, string> = {
  next: "var(--m-side) 0",
  prev: "calc(var(--m-side) * -1) 0",
  in: "0 var(--m-near)",
  out: "0 calc(var(--m-near) * -1)",
};
/** A tela nova chega no sentido do caminho e em ordem. A velha já saiu: nada espera, e o que chegou já aceita clique. */
export function arrive(screen: Element | null, move: Move) {
  if (!screen || move === "scene" || move === "cut") return;
  for (const old of screen.getAnimations({ subtree: true })) if (old.id === "m-screen") old.cancel();
  // Parte de 0,4: de zero, o primeiro quadro sai vazio e a troca pisca.
  parts(screen).forEach((el, i) =>
    el.animate([{ opacity: 0.4, translate: FROM[move] }, { opacity: 1, translate: "0 0" }], {
      id: "m-screen", duration: ms("--m-quick"), delay: Math.min(i, 2) * ms("--m-step"), easing: token("--m-out"), fill: "backwards",
    }),
  );
  // O navegador segura a rolagem pela peça à vista. Com ela ainda andando, ele descontava o caminho e a volta parava uns pontos fora.
  screen.animate({ overflowAnchor: ["none", "none"] }, { id: "m-screen", duration: ms("--m-quick") + 2 * ms("--m-step") });
}

/** Quantas peças viajam de uma vez: mais que isto vira confusão. */
const MOST = 3;
function travellers(root: Element, only?: string[]): Map<string, HTMLElement> {
  const found = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-travel]")) {
    const key = el.dataset.travel;
    if (key && (!only || only.includes(key)) && !found.has(key) && found.size < MOST && inView(el)) found.set(key, el);
  }
  return found;
}
/**
 * Escudo, foto ou cartão que está nas duas telas vai de uma à outra: marque os dois com o mesmo `data-travel`.
 * `from` é onde procurar na tela velha, `into` na nova. Sem par, sem suporte do navegador ou com movimento reduzido, só troca.
 * `page`: a página velha inteira se desfaz por cima da nova, que já está viva embaixo.
 */
export function travel(from: Element | null, into: () => Element | null, change: () => void, page?: HTMLElement | null) {
  const able = "startViewTransition" in document,
    old = able && from && !calm() ? travellers(from) : null;
  if (!able || (!old?.size && !page)) return change();
  const keys = [...(old?.keys() ?? [])],
    named: HTMLElement[] = [],
    name = (el: HTMLElement | null | undefined, as: string) => {
      if (!el) return;
      el.style.viewTransitionName = as;
      named.push(el);
    },
    free = () => {
      for (const el of named.splice(0)) el.style.viewTransitionName = "";
    },
    root = document.documentElement;
  name(page, "m-page");
  keys.forEach((key, i) => name(old?.get(key), `m-${i}`));
  // A peça sem par some junto com a página velha, e não antes dela.
  if (page) root.dataset.scene = "";
  const show = document.startViewTransition(() => {
    free();
    change();
    const screen = keys.length ? into() : null,
      now = screen && travellers(screen, keys);
    keys.forEach((key, i) => name(now?.get(key), `m-${i}`));
  });
  // Outra troca no meio do caminho encerra esta: a tela certa já está no lugar.
  show.ready.catch(() => {});
  void show.finished.finally(() => {
    free();
    if (page) delete root.dataset.scene;
  });
}

/** Quem sai de cena com o próximo palco já montado marca isso com `data-screen-keep`: a troca é seca, porque nada mudou. */
export const kept = () => typeof document !== "undefined" && !!document.querySelector("[data-screen-keep]");
/** O jogo em qualquer tela por onde ele passa: a faixa de hoje, o cartaz, o veto, o carregamento e o placar final. */
const MATCH = '[data-travel-from="jogo"]',
  match = () => document.querySelector(MATCH);
/** O palco do jogo abre por cima da tela em que ele está: os escudos sobem com ele. `stage` é o que abriu. */
export const raise = (stage: string, change: () => void) => travel(match(), () => document.querySelector(stage), () => flushSync(change));

/** De onde as peças partem: o cartão do que foi tocado ou, no comando da barra, o cartão de que ele fala (`data-travels`). */
function cardOf(el: Element): Element | null {
  const far = el.closest<HTMLElement>("[data-travels]")?.dataset.travels;
  return (far && document.querySelector(`[data-travel-from=${JSON.stringify(far)}]`)) || (el.closest("[data-travel-from]") ?? el.closest("a, button, tr, li, article"));
}

/** Faixa de semanas, cabeçalho que ordena, grupo de filtros: o que troca o recorte da tela em que está. */
const SWITCH = "nav, thead, [role=group]";
/** O painel que troca de conteúdo (há um dentro do outro quando a tela tem abas próprias), e a tela inteira do modo. */
const PANE = "[data-screen-in]", WHOLE = "[data-shell-in], [data-screen-in]";
type Turn = (next: Spot, also?: () => void, how?: "instead" | "history") => void;
/** A raiz da página, que sabe trocar de tela. */
let turn: Turn | null = null;
/** O que abre por cima, em vez de trocar de página. */
let rules: Over = {};
/**
 * Muda de tela e de estado no mesmo desenho: `go("#carreira/partida", () => set(next))`. Com `location.hash = …` a tela
 * velha aparece por um quadro com o dado novo. Só em resposta a um toque ou a uma tecla, nunca dentro de um efeito.
 * O endereço que abre por cima da página abre por cima. `instead`: entra no lugar do que está aberto, e o Voltar pula por ele.
 * `menu`: troca de página como o menu, sem deixar caminho de volta no alto. `whole`: abre como página, ainda que coubesse por cima.
 */
export function go(to: string, also?: () => void, { instead = false, menu = false, whole = false } = {}) {
  // Link antigo do portal vale pelo novo já aqui: as comparações abaixo são com o endereço que está na barra.
  to = draft5Hash(to);
  if (!turn) {
    also?.();
    location.hash = to;
    return;
  }
  const here = spot(),
    kept = instead && !!here.over;
  if (to === (here.over || here.page)) return turn(here, also);
  // Pediu a própria página: ela está embaixo, é só tirar o que está por cima.
  if (to === here.page) return shut(also);
  // Pedir a página de onde se veio é voltar a ela, como ela ficou.
  if (here.up?.to === to && !here.over && !also && !instead) return history.go(-here.up.steps);
  const next = whole ? flat(to) : ask(rules, kept ? { ...here, over: here.from, depth: here.depth - 1 } : here, to, menu),
    swap = instead && !kept && !next.over;
  turn(record(swap ? { ...next, up: here.up?.to === to ? null : here.up } : next, !kept && !swap), also, swap ? "instead" : undefined);
}
/** Fecha o que está por cima. A página volta a valer, com a rolagem e o foco de antes. */
export function shut(also?: () => void) {
  const { page, depth, up } = spot();
  if (!depth) return also?.();
  turn?.(flat(page, up), also);
  leave(depth);
}
/** Volta um passo dentro do que está por cima; no primeiro, fecha. */
export function back() {
  if (spot().depth > 1) history.back();
  else shut();
}
/** O endereço também abre como página? */
export const hasPage = (hash: string) => paged(rules, hash);
/** O que está por cima vira a página inteira do mesmo endereço. */
export function expand() {
  const { page, over, from } = spot();
  if (over) turn?.(record(flat(over, { to: from || page, steps: 1 }), false));
}

/** O que a pessoa apertou: o próprio botão, ou o link da linha em que clicou. */
const pressed = (el: Element | null) =>
  el?.closest<HTMLElement>("a, button, summary") ?? el?.closest("tr, li")?.querySelector<HTMLElement>("a[href], button") ?? null;

/** Endereço da página, com o movimento da troca junto. Um por jogo, na raiz. O que abre por cima dela está em `useOver`. */
export function useScreen(order: Order, over: Over = {}): string {
  const [page, route] = useState(() => begin(over).page);
  useEffect(() => {
    const walk = trail(order, spot().page);
    rules = over;
    // Quem chegou por tecla quer a tela, não o caminho até ela.
    let hand = true,
      touched: Element | null = null;
    const key = () => void (hand = false),
      down = (e: PointerEvent) => {
        const at = e.target as Element;
        hand = true;
        // O botão, e não o ícone dele: o desenho pode trocar entre o toque e a troca de tela.
        touched = at.closest("a, button, summary") ?? at;
      };
    turn = (next, also, how) => {
      const by = { hand, opener: pressed(hand && touched?.isConnected ? touched : document.activeElement) };
      // Só muda o que está por cima: a página fica onde está, viva.
      if (next.page === spot().page) {
        const shell = document.querySelector(WHOLE);
        flushSync(() => {
          also?.();
          place(next, by);
        });
        const now = document.querySelector<HTMLElement>(WHOLE);
        // O balanço fecha no endereço em que abriu: a tela é outra, e chega como tal.
        if (now && now !== shell) {
          window.scrollTo(0, 0);
          if (document.activeElement === document.body) titleOf(now)?.focus({ preventScroll: true });
          if (hand) arrive(now, "out");
        }
        return;
      }
      const pane = document.querySelector(PANE),
        { from, move, top } = walk(next.page, [window.scrollY, pane?.scrollTop ?? 0, by.opener?.getAttribute("href")], { instead: how === "instead", history: how === "history", deeper: !!next.up }),
        whole = modeOf(from) !== modeOf(next.page),
        // Aba de dentro da mesma página: o título e as abas ficam, só o miolo troca.
        inside = !whole && steps(from)[1] === steps(next.page)[1],
        into = () => (inside ? [...document.querySelectorAll(PANE)].pop() : document.querySelector(whole ? WHOLE : PANE)) ?? null,
        // Trocou a semana, a ordem ou o filtro: a tela é a mesma e não sai de baixo do dedo.
        still = inside && !!by.opener?.closest(SWITCH) && !!into()?.contains(by.opener);
      const change = () => {
        flushSync(() => {
          also?.();
          place(next, by);
          route(next.page);
        });
        const screen = document.querySelector<HTMLElement>(PANE),
          link = (to: string) => screen?.querySelector<HTMLElement>(`a[href=${JSON.stringify(to)}]`);
        // Assunto novo começa no alto. Quem volta acha a tela como deixou, e outro item da mesma tela não a tira do lugar.
        if (top || (move !== "cut" && !still)) {
          window.scrollTo(0, top?.[0] ?? 0);
          screen?.scrollTo(0, top?.[1] ?? 0);
        }
        // O foco vai ao título de onde se chegou; na volta, ao link que tinha tirado a pessoa dali; no mesmo lugar, ao que foi apertado.
        // O botão da gaveta que acabou de fechar ainda consta com o foco, e some junto com ela.
        const at = document.activeElement;
        if (at === document.body || at?.closest("dialog:not([open])"))
          ((top && (link(top[2] ?? "") ?? link(from))) || (still && link(next.page)) || (inside && titleOf(into())) || titleOf(screen))?.focus({ preventScroll: true });
        if (hand && !still) arrive(into(), move);
      };
      // Da página para a partida e de volta: escudos, mapa e placar atravessam por cima da página que se desfaz.
      if (move === "scene") {
        if (kept()) change();
        else travel(hand ? match() : null, match, change, document.querySelector<HTMLElement>(".rtm"));
      }
      // Entrando, viaja o que está no que foi tocado; na volta, o que está no detalhe.
      else if (hand && move === "in" && touched?.isConnected) travel(cardOf(touched), into, change);
      else if (hand && move === "out") travel(into(), into, change);
      else change();
    };
    const on = () => turn?.(land(over), undefined, "history");
    // Esc sai da página como sai da gaveta: pelo caminho de volta que está à vista.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open], :popover-open, :fullscreen") || (e.target as Element).closest?.("input, select, textarea")) return;
      document.querySelector<HTMLElement>(".way-back")?.click();
    };
    // Link do jogo responde no próprio clique. Pelo navegador, a troca só vinha depois do quadro seguinte.
    const click = (e: MouseEvent) => {
      const link = (e.target as Element).closest("a"),
        to = link?.getAttribute("href");
      if (!to?.startsWith("#") || link!.target || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      go(to, undefined, { menu: !!link!.closest("nav, [data-menu]") });
    };
    window.addEventListener("hashchange", on);
    window.addEventListener("keydown", escape);
    window.addEventListener("click", click);
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    return () => {
      turn = null;
      window.removeEventListener("hashchange", on);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("click", click);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", down, true);
    };
  }, [order, over]);
  return page;
}
