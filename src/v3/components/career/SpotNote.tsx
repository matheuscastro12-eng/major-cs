import type { SpotLine } from "./spotText";
import "./spots.css";

/** A vaga em jogo e as que já são do clube. Cada linha leva ao evento. */
export default function SpotNote({ lines }: { lines: SpotLine[] }) {
  return lines.map((x) => (
    <p key={x.text} className="fm-spot">
      <a href={x.href}>{x.text}</a>
    </p>
  ));
}
