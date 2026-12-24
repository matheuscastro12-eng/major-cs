// Gaveta: o assunto abre por cima da página, ao lado do que foi apertado, e devolve a pessoa ao mesmo ponto.
import { useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import { afterExit } from "./afterExit";
import { openedBy, spot, useSpot } from "./over";
import { arrive, back, expand, hasPage, shut } from "./screen";
import "./peek.css";

/** Folga acesa em volta do que foi apertado. */
const HALO = 4;
/** O pedaço da página que deu origem à gaveta: a linha inteira, quando o link mora em uma. */
const source = (opener: HTMLElement | null) => {
  const row = opener?.closest<HTMLElement>("tr, li");
  return row && row.offsetHeight < 160 ? row : opener;
};
const pageNow = () => document.querySelector<HTMLElement>("[data-screen-in]");
/** A gaveta abre ao lado do que foi apertado, sem tampar. Pedida na barra ou no menu, ela vem da direita. */
function sideOf(opener: HTMLElement | null): "left" | "right" {
  const page = pageNow();
  if (!opener || !page?.contains(opener)) return "right";
  const from = source(opener)!.getBoundingClientRect(),
    room = page.getBoundingClientRect(),
    // Linha que atravessa a tela é lida pelo começo.
    x = from.width > room.width / 2 ? from.left : from.left + from.width / 2;
  return x > room.left + room.width / 2 ? "left" : "right";
}
/** O título do assunto: dá nome ao diálogo e recebe o foco. */
function titleOf(pane: Element) {
  const title = pane.querySelector<HTMLElement>("[data-fm-focus]") ?? pane.querySelector<HTMLElement>("h1, h2");
  if (title && !title.hasAttribute("tabindex")) title.tabIndex = -1;
  return title;
}

/**
 * Uma por modo, no fim da casca. Quem abre é o endereço: um link comum, ou `go(endereço)`, para o que está em `OVER`.
 * Fecha com Esc, com o X, clicando fora ou voltando no navegador, sempre no mesmo ponto da página.
 */
export default function Peek({ children, name, lead }: {
  /** O assunto do endereço: o mesmo conteúdo da página dele. */
  children: (href: string) => ReactNode;
  /** Nome de um endereço, para o botão que volta a ele. */
  name: (href: string) => string;
  /** O comando da barra, que continua valendo com a gaveta aberta. */
  lead?: ReactNode;
}) {
  const { t } = useI18n();
  const now = useSpot(),
    // Fechada, ela ainda mostra o último assunto até terminar de sair.
    [held, hold] = useState(now),
    at = now.over ? now : held,
    box = useRef<HTMLDialogElement>(null),
    shade = useRef<HTMLDivElement>(null),
    pane = useRef<HTMLDivElement>(null),
    /** Rolagem de cada assunto da pilha. */
    tops = useRef(new Map<string, number>()),
    was = useRef(now),
    /** O toque começou fora: selecionar um texto e soltar o botão do lado de lá não fecha nada. */
    out = useRef(false);
  if (now.over && now !== held) hold(now);

  useLayoutEffect(() => {
    const dialog = box.current,
      body = pane.current,
      last = was.current;
    was.current = now;
    if (!dialog || !body) return;
    const { opener, hand } = openedBy();
    dialog.toggleAttribute("data-still", !hand);
    if (!now.over) {
      if (!dialog.open) return;
      dialog.close();
      // O navegador devolve o foco a quem abriu. Se ele saiu da tela, vale o link do mesmo assunto; sem link, o título.
      const at = document.activeElement,
        page = pageNow();
      if (last.page !== now.page || (at !== document.body && !dialog.contains(at))) return;
      (page?.querySelector<HTMLElement>(`a[href=${JSON.stringify(last.over)}]`) ?? (page && titleOf(page)))?.focus({ preventScroll: true });
      return;
    }
    const opening = !dialog.open;
    if (opening) {
      // Quem está com o foco ao abrir é quem o navegador procura na saída. O menu do celular já fechou: vale o botão dele.
      if (!opener?.closest("dialog:not([open])")) opener?.focus({ preventScroll: true });
      dialog.dataset.side = sideOf(opener);
      dialog.showModal();
    }
    const returning = !opening && now.depth < last.depth;
    body.scrollTop = returning ? (tops.current.get(now.over) ?? 0) : 0;
    if (!opening && hand) arrive(body.firstElementChild, returning ? "prev" : "next");
    const link = returning ? body.querySelector<HTMLElement>(`a[href=${JSON.stringify(last.over)}]`) : null;
    (link ?? titleOf(body) ?? body).focus({ preventScroll: true });
  }, [now]);

  // O conteúdo muda com a carreira: o nome do diálogo e o recorte aceso acompanham.
  useLayoutEffect(() => {
    const dialog = box.current;
    if (!dialog?.open) return;
    const title = titleOf(pane.current!);
    if (title) {
      title.id ||= "peek-title";
      dialog.setAttribute("aria-labelledby", title.id);
    } else dialog.removeAttribute("aria-labelledby");
    const { opener } = openedBy(),
      lit = opener?.isConnected ? source(opener)?.getBoundingClientRect() : undefined,
      page = shade.current!.getBoundingClientRect(),
      [x, y] = lit ? [lit.left - page.left - HALO, lit.top - page.top - HALO] : [0, 0],
      [w, h] = lit && y > -HALO * 2 && x > -HALO * 2 ? [lit.width + HALO * 2, lit.height + HALO * 2] : [0, 0];
    shade.current!.style.clipPath = w ? `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x}px ${y}px, ${x + w}px ${y}px, ${x + w}px ${y + h}px, ${x}px ${y + h}px, ${x}px ${y}px)` : "";
  });

  if (!at.over) return null;
  const beyond = (e: MouseEvent) => e.target === box.current || e.target === shade.current;
  const leave = (e: MouseEvent) => {
    if (!out.current || !beyond(e)) return;
    shut();
    // O menu e a barra seguem acesos: um clique neles já vale, sem precisar de outro.
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("a, button, summary");
    if (!el || pageNow()?.contains(el) || el === openedBy().opener) return;
    el.focus({ preventScroll: true });
    el.click();
  };
  const home = name(at.from || at.page);
  return (
    <dialog
      ref={box}
      className="peek"
      aria-label={name(at.over)}
      onPointerDown={(e) => void (out.current = beyond(e))}
      onClick={leave}
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
      // O navegador também fecha por conta própria (o Voltar do Android): o endereço acompanha.
      onClose={(e) => {
        if (spot().over) shut();
        afterExit(() => hold(spot()))(e);
      }}
    >
      <div className="peek-shade" ref={shade} />
      <div className="peek-panel">
        <div className="peek-head">
          <button className="peek-back" data-deep={at.depth > 1 || undefined} aria-label={t("app.voltarPara", { name: home })} onClick={back}>
            <Icon name="Voltar" size={18} />
            <span>{home}</span>
          </button>
          {hasPage(at.over) && (
            <button className="peek-whole" onClick={expand}>{t("app.paginaInteira")}</button>
          )}
          <button className="peek-close" aria-label={t("backstage.fechar")} onClick={() => shut()}>
            <Icon name="Fechar" size={18} />
          </button>
        </div>
        <div className="peek-body fm-work" ref={pane} tabIndex={-1} onScroll={(e) => void tops.current.set(at.over, e.currentTarget.scrollTop)}>
          <div className="peek-view" key={at.over}>{children(at.over)}</div>
        </div>
      </div>
      {lead && <div className="peek-lead">{lead}</div>}
    </dialog>
  );
}
