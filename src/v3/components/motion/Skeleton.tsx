import type { CSSProperties } from "react";
import "../../styles/motion.css";
import "./pieces.css";

const WIDTHS = [100, 82, 92, 70];

/** Contorno do que está vindo, no lugar em que vai ficar. Só aparece se a espera passar de 150 ms, e não pisca. */
export default function Skeleton({ label, rows = 4, height = 20, className }: {
  /** O que está carregando, para o leitor de tela. */
  label: string;
  rows?: number;
  /** Altura de cada linha, em px: a do conteúdo que vem, para nada pular quando ele chegar. */
  height?: number;
  className?: string;
}) {
  return (
    <div className={className ? `m-skel ${className}` : "m-skel"} role="status" aria-label={label} style={{ "--m-row": `${height}px` } as CSSProperties}>
      {Array.from({ length: rows }, (_, i) => <span key={i} style={{ width: `${WIDTHS[i % WIDTHS.length]}%` }} />)}
    </div>
  );
}
