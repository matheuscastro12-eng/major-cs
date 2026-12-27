import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

/** Folga entre o botão e o painel, e entre o painel e a beirada da janela. */
const GAP = 6;
const EDGE = 8;

/** Do lado que tem mais espaço, preso à beirada do botão que abriu. */
function place(anchor: Element, panel: HTMLElement) {
  const at = anchor.getBoundingClientRect(),
    { innerHeight: tall } = window,
    { clientWidth: wide } = document.documentElement,
    [above, below] = [at.top - GAP - EDGE, tall - at.bottom - GAP - EDGE],
    up = panel.scrollHeight > below && above > below;
  Object.assign(panel.style, {
    left: `${Math.max(EDGE, Math.min(at.left, wide - EDGE - panel.offsetWidth))}px`,
    top: up ? "auto" : `${at.bottom + GAP}px`,
    bottom: up ? `${tall - at.top + GAP}px` : "auto",
    maxHeight: `${Math.max(up ? above : below, 200)}px`,
  });
}

/** Botão que abre as opções ali mesmo. Elas ficam abertas enquanto a pessoa experimenta, e fecham com Esc ou um toque fora. */
export default function Pop({ face, label, className, disabled, children }: {
  /** O que o botão mostra. */
  face: ReactNode;
  /** Nome do painel para quem não vê. */
  label: string;
  className?: string;
  disabled?: boolean;
  /** Só monta com o painel aberto: o que ele calcula não pesa na tela. */
  children: ReactNode;
}) {
  const id = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null),
    [open, show] = useState(false);
  useEffect(() => {
    if (!open) return;
    const follow = () => trigger.current && panel.current && place(trigger.current, panel.current);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    return () => {
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
    };
  }, [open]);
  return (
    <>
      <button type="button" ref={trigger} className={className} popoverTarget={id} aria-expanded={open} disabled={disabled}>{face}</button>
      <div
        id={id}
        ref={panel}
        className="pl-pop"
        popover="auto"
        role="group"
        aria-label={label}
        // Monta escondido e só aparece no lugar certo: nenhum quadro com o painel vazio ou fora do botão.
        onBeforeToggle={(e) => {
          if (e.target !== e.currentTarget || e.newState !== "open") return;
          e.currentTarget.style.visibility = "hidden";
          flushSync(() => show(true));
        }}
        onToggle={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.newState === "closed") return show(false);
          if (trigger.current) place(trigger.current, e.currentTarget);
          e.currentTarget.style.visibility = "";
          e.currentTarget.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
        }}
      >
        {open && children}
      </div>
    </>
  );
}
