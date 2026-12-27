import type { CSSProperties } from "react";
import "../../styles/motion.css";
import "./pieces.css";

/**
 * Barra que preenche. Mudou o valor, ela anda até ele no tempo do número que muda (NumberShift).
 * A cor é `--fill`; sem isso, a de destaque.
 */
export default function Fill({ value, from, max = 100, label, delay = 0, className }: {
  value: number;
  /** Valor de antes, quando a mudança foi em outro lugar: a barra parte dele. */
  from?: number;
  max?: number;
  /** Sem rótulo ela é só desenho: o número ao lado já diz tudo. */
  label?: string;
  /** Espera antes de andar, em ms. A mesma do número ao lado. */
  delay?: number;
  className?: string;
}) {
  const at = (n: number) => `translateX(${(Math.max(0, Math.min(1, n / max)) - 1) * 100}%)`;
  return (
    <span
      className={className ? `m-fill ${className}` : "m-fill"}
      {...(label ? { role: "meter", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": max, "aria-valuenow": Math.round(value * 100) / 100 } : { "aria-hidden": true })}
    >
      <i
        data-run={from !== undefined || undefined}
        style={{ transform: at(value), ...(from !== undefined && { "--m-from": at(from), "--m-wait": `${delay}ms` }) } as CSSProperties}
      />
    </span>
  );
}
