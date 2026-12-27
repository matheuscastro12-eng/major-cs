import { useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { moneyK } from "../fmWeek";
import { snap } from "./dealText";

type Props = {
  /** Onde o limite deles pode estar. */
  range: readonly [low: number, high: number];
  /** O que pedem, na mesma conta. */
  ask: number | null;
  askLabel: ReactNode;
  /** O que cada lado já pôs na mesa nas rodadas anteriores. */
  trail: readonly { k: number; theirs: boolean }[];
  /** Parte do pacote que não é o preço. */
  rest: number;
  /** O preço que se arrasta: taxa ou salário. */
  price: number;
  min: number;
  step: number;
  label: string;
  packLabel: ReactNode;
  onPrice?: (k: number) => void;
};

/**
 * A régua do dinheiro, na conta de quem está do outro lado. A faixa é o que se sabe do limite deles e encolhe a cada
 * resposta; a bandeira é o pedido; o marcador é o nosso pacote e se arrasta.
 */
export default function Ruler({ range: [low, high], ask, askLabel, trail, rest, price, min, step, label, packLabel, onPrice }: Props) {
  const pack = rest + price,
    [frame, widen] = useState(() => {
      const span = Math.max(high - low, high * 0.2);
      return { from: Math.max(0, low - span * 0.9), to: high + span * 0.7 };
    }),
    from = Math.min(frame.from, pack, low),
    to = Math.max(frame.to, pack, ask ?? 0, high);
  if (from < frame.from || to > frame.to) widen({ from, to });

  const at = (k: number) => Math.min(1, Math.max(0, (k - from) / (to - from))),
    css = (vars: Record<string, number>) => Object.fromEntries(Object.entries(vars).map(([k, v]) => [`--${k}`, v])) as CSSProperties,
    // O trilho do marcador começa onde o preço chega ao mínimo e anda só em passos inteiros.
    least = Math.max(min, Math.ceil((from - rest) / step) * step),
    most = Math.max(least + step, Math.floor((to - rest) / step) * step),
    move = (k: number) => onPrice?.(Math.min(most, Math.max(min, snap(k, step)))),
    onKeyDown = (e: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[e.key];
      if (!by) return;
      e.preventDefault();
      move(price + by * step);
    };
  return (
    <div className="deal-ruler" data-still={!onPrice || undefined}>
      <span className="deal-rail" />
      <span className="deal-band" style={css({ at: at(low), span: at(high) - at(low) })} />
      <span className="deal-edge" style={css({ at: at(low) })} />
      <span className="deal-edge" style={css({ at: at(high) })} />
      {trail.map(({ k, theirs }, i) => k > from && k < to && <span key={i} className="deal-tick" data-theirs={theirs || undefined} style={css({ at: at(k) })} />)}
      {ask !== null && (
        <span className="deal-flag" style={css({ at: at(ask) })}>
          <span>{askLabel}</span>
        </span>
      )}
      {onPrice && (
        <input
          type="range"
          aria-label={label}
          aria-valuetext={moneyK(price)}
          min={least}
          max={most}
          step="any"
          value={price}
          onChange={(e) => move(Number(e.target.value))}
          onKeyDown={onKeyDown}
          style={css({ from: at(rest + least), to: at(rest + most) })}
        />
      )}
      <span className="deal-pack" style={css({ at: at(pack) })}>
        <span>{packLabel}</span>
      </span>
    </div>
  );
}
