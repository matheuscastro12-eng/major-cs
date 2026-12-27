// O momento depois do jogo: o placar entra, o escudo corre pela linha até a próxima casa e a rodada se completa.
// Passa uma vez por partida, cabe em 900 ms, e qualquer toque ou tecla leva ao fim. Nada espera por ele.
import { useEffect, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";
import type { FmCareerState, FmCompetitionView } from "../../engine/career/fmCareer";
import type { FmNode } from "../../engine/career/types";
import { calm, ms, token } from "../motion/tokens";
import type { Board, BoardStage } from "./cupLayout";

/** Uma peça que a partida trouxe: o placar de um jogo, um dos lados dele ou o dono de uma vaga. */
export interface Beat {
  /** Jogo ou, em "seat", clube. */
  id: string;
  part: "score" | "side0" | "side1" | "seat";
  /** Quando entra, em ms. */
  at: number;
}

/** O placar do clube, a corrida do escudo, os outros da rodada e o que veio depois dela. */
const SCORE_AT = 60,
  RUN_AT = 240,
  RUN_FOR = 420,
  LAND = RUN_AT + RUN_FOR - 40,
  ROUND_AT = 320,
  AFTER_AT = 540,
  LAST_AT = 700,
  FADE = 160;
/** Tudo o que se move termina até aqui. */
export const MOMENT_MS = 900;

const when = (n: FmNode) => (n.stage ?? 0) * 10 + (n.step ?? 0);
const cardsOf = (b: Board) => b.rounds.flatMap((r) => [...r.cards, ...r.pools.flatMap((p) => p.cards)]);

/** O que a partida `last` do clube mudou em outro jogo da chave. */
export function freshIn(n: FmNode, last: FmNode, nodes: Map<string, FmNode>): Beat["part"][] {
  const opened = (n.stage ?? 0) > (last.stage ?? 0),
    side = (i: 0 | 1) => {
      if (!n.slots[i]) return false;
      if (opened || !n.from) return when(n) > when(last);
      // Na chave, cada lado chega quando acaba o jogo que o alimenta.
      const feed = n.from[i] && nodes.get(n.from[i]);
      return !!feed && when(feed) >= when(last);
    };
  return [...(side(0) ? (["side0"] as const) : []), ...(side(1) ? (["side1"] as const) : []), ...(n.winnerId && when(n) >= when(last) ? (["score"] as const) : [])];
}

/** Tudo o que entra nas fases à vista, na ordem: primeiro a rodada do clube, depois as seguintes, coluna por coluna. */
export function beatsOf(stages: BoardStage[], last: FmNode, me: string): Beat[] {
  const boards = stages.flatMap((st) => st.boards),
    inOrder = (b: Board[]) => b.flatMap(cardsOf).map((c) => c.node).sort((a, b) => when(a) - when(b)),
    nodes = inOrder(boards),
    byId = new Map(nodes.map((n) => [n.id, n])),
    fresh = nodes.flatMap((n) => freshIn(n, last, byId).map((part) => ({ id: n.id, part, step: when(n), mine: n.slots.includes(me), side: part === "side0" ? n.slots[0] : part === "side1" ? n.slots[1] : null }))),
    // Vaga e queda são de quem jogou agora a última partida dele naquela chave.
    seats = boards.flatMap((b) => {
      const closed = new Map(inOrder([b]).flatMap((n) => (n.winnerId ? n.slots.map((id) => [id, n] as const) : [])));
      return [...b.spots, ...b.ends.flatMap((e) => e.seats)].flatMap((id) => {
        const n = id && closed.get(id);
        return n && when(n) >= when(last) ? [{ id: id!, part: "seat" as const, step: when(n), mine: id === me, side: id }] : [];
      });
    }),
    list = [...fresh, ...seats].sort((a, b) => a.step - b.step),
    round = list.filter((x) => x.step === when(last) && !x.mine),
    after = list.filter((x) => x.step > when(last) && !x.mine),
    spread = (group: typeof list, from: number, to: number): Beat[] => group.map(({ id, part }, i) => ({ id, part, at: Math.round(from + ((to - from) * i) / Math.max(1, group.length - 1)) }));
  return [
    ...list.filter((x) => x.mine).map(({ id, part, side }) => ({ id, part, at: id === last.id ? SCORE_AT : side === me ? LAND : LAND + 40 })),
    ...spread(round, ROUND_AT, AFTER_AT),
    ...spread(after, round.length ? AFTER_AT : ROUND_AT, LAST_AT),
  ];
}

/** Última partida do clube que a Visão Geral já mostrou, por carreira. Vale até fechar o jogo. */
const seen = new Map<string, string>();

interface Moment { last: FmNode; stages: BoardStage[]; me: string }

/** Cola o momento na raiz do evento. `stages` são as fases que a tela abre mostrando. */
export function useCupMoment(root: RefObject<HTMLElement | null>, s: FmCareerState, v: FmCompetitionView, stages: BoardStage[]) {
  const save = `${s.matchSalt ?? ""}:${s.userClubId}`,
    latest = s.matchHistory[0]?.id ?? "",
    [moment] = useState((): Moment | null => {
      const was = seen.get(save),
        last = was === undefined || was === latest ? undefined : v.stages.flatMap((st) => st.nodes).find((n) => n.matchId === latest);
      return last ? { last, stages, me: s.userClubId } : null;
    });
  useEffect(() => void seen.set(save, latest), [save, latest]);
  useLayoutEffect(() => (moment && root.current && !calm() ? play(root.current, moment) : undefined), [root, moment]);
}

type Point = [x: number, y: number];
/** Vértices de uma linha da chave ("M12 40H14V80H16"), em px. */
function corners(path: string, wide: number): Point[] {
  let x = 0,
    y = 0;
  return [...path.matchAll(/([MHV])([\d.]+)(?: ([\d.]+))?/g)].map(([, to, a, b]) => {
    if (to !== "V") x = (+a * wide) / 100;
    if (to !== "H") y = +(b ?? a);
    return [x, y];
  });
}

function play(root: HTMLElement, { last, stages, me }: Moment): () => void {
  const all: Animation[] = [],
    undo: (() => void)[] = [],
    [out, both] = [token("--m-out"), token("--m-both")],
    find = (q: string) => root.querySelector<HTMLElement>(q),
    run = (el: Element | null, frames: Keyframe[], delay: number, duration = FADE, easing = out, fill: FillMode = "backwards") => {
      if (el) all.push(el.animate(frames, { id: "cup-moment", delay, duration, easing, fill }));
    },
    fade = (el: Element | null, delay: number, from = "none", duration = FADE) => run(el, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], delay, duration),
    card = find(`[data-node="${last.id}"]`),
    next = find("[data-next]") ?? find(".cup-end [data-me]"),
    home = (card ?? next)?.closest<HTMLElement>(".cup-grid");
  for (const { id, part, at } of beatsOf(stages, last, me)) {
    const el = find(part === "seat" ? `[data-seat="${id}"]` : `[data-node="${id}"]`);
    if (part === "seat") for (const piece of el?.querySelectorAll(":scope > :not(small)") ?? []) fade(piece, at, "translateX(-6px)");
    else if (part !== "score") fade(el?.children[part === "side0" ? 0 : 1] ?? null, at, "translateX(-6px)");
    else for (const em of el?.querySelectorAll("em") ?? []) fade(em, at, id === last.id ? "scale(2)" : "translateY(4px)", id === last.id ? ms("--m-move") : FADE);
  }
  fade(find(".cup-next .fm-duel-score"), SCORE_AT, "scale(1.6)", ms("--m-move"));
  fade(find(`#cup-stage-${last.stage ?? 0} small`), SCORE_AT + 100, "scale(1.6)", ms("--m-move"));
  for (const line of root.querySelectorAll<SVGPathElement>(".cup-grid > svg path")) {
    const { tone, from } = line.dataset;
    if (tone === "mine" ? from === last.id : tone === "win" || tone === "lose") fade(line, tone === "mine" ? RUN_AT : LAND, "none", 200);
  }
  // A taça ganha dono: a do clube, quando o escudo chega nela; a dos outros, por último.
  const crown = find(".cup-crown:not([data-open])"),
    crowned = crown?.dataset.mine ? LAND : LAST_AT;
  run(crown?.querySelector("svg") ?? null, [{ transform: "none" }, { transform: "scale(1.2)" }, { transform: "none" }], crowned, 200, "ease");
  fade(crown?.querySelector("b") ?? null, crowned, "translateX(-6px)", 200);

  const rail = card?.closest("ol"),
    column = card?.closest("li");
  if (rail && column && rail.scrollWidth > rail.clientWidth) {
    // Tela estreita: a coluna do jogo sai pela esquerda e a da próxima rodada entra.
    const was = Math.min(rail.scrollWidth - rail.clientWidth, column.offsetLeft - parseFloat(getComputedStyle(rail).paddingLeft)),
      shift = rail.scrollLeft - was;
    rail.style.scrollSnapType = "none";
    undo.push(() => (rail.style.scrollSnapType = ""));
    if (Math.abs(shift) > 1) for (const li of rail.children) run(li, [{ transform: `translateX(${shift}px)` }, { transform: "none" }], RUN_AT, RUN_FOR, both);
  } else if (home) {
    const base = home.getBoundingClientRect(),
      mid = (el: Element): Point => {
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2 - base.left, r.top + r.height / 2 - base.top];
      },
      line = home.querySelector(`path[data-from="${last.id}"][data-tone="mine"]`)?.getAttribute("d"),
      start = card?.querySelector("[data-me] .crest") ?? null,
      goal = next?.querySelector(next.dataset.seat ? ".crest" : "[data-me] .crest") ?? (line ? home.querySelector(".cup-crown svg") : null),
      crest = start ?? goal,
      origin = start ?? find(`#cup-stage-${last.stage ?? 0}`);
    if (crest && origin) {
      const { width, height } = crest.getBoundingClientRect(),
        ghost = crest.cloneNode(true) as HTMLElement,
        from = mid(origin),
        // Sem linha até lá (do grupo ao mata-mata, de uma fase a outra), vai direto. Sem casa nenhuma, cai.
        stops = goal ? [from, ...(line ? corners(line, base.width) : []), mid(goal)] : [from, [from[0], from[1] + height * 2] as Point],
        gone = stops.map((p, i) => (i ? Math.hypot(p[0] - stops[i - 1][0], p[1] - stops[i - 1][1]) : 0)).map(((sum) => (d: number) => (sum += d))(0)),
        falls = !goal;
      ghost.classList.add("cup-mover");
      Object.assign(ghost.style, { width: `${width}px`, height: `${height}px` });
      home.append(ghost);
      undo.push(() => ghost.remove());
      run(ghost, stops.map(([x, y], i) => ({ offset: gone[i] / gone.at(-1)!, transform: `translate(${x - width / 2}px, ${y - height / 2}px)${falls && i ? " rotate(10deg)" : ""}` })), RUN_AT, falls ? ms("--m-move") : RUN_FOR, falls ? "ease-in" : both, "both");
      // Chegou: o escudo da próxima casa assume. Caiu: some no caminho.
      run(ghost, [{ opacity: 1 }, { opacity: 0 }], falls ? RUN_AT : LAND, falls ? ms("--m-move") : FADE, "ease", "both");
    }
  }
  const skip = () => all.forEach((a) => a.finish()),
    end = () => {
      window.removeEventListener("pointerdown", skip, true);
      window.removeEventListener("keydown", skip, true);
      undo.splice(0).forEach((f) => f());
    };
  window.addEventListener("pointerdown", skip, true);
  window.addEventListener("keydown", skip, true);
  void Promise.all(all.map((a) => a.finished)).then(end, end);
  return () => {
    all.forEach((a) => a.cancel());
    end();
  };
}
