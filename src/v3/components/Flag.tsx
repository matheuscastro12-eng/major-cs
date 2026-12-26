import { FLAGS } from "./flags";
import "./flag.css";

/** A bandeira de um país pelo código de duas letras. País sem desenho mostra o código. Quem usa põe o nome ao lado: ela não fala. */
export default function Flag({ code }: { code: string }) {
  const layers = FLAGS[code];
  if (!layers) return <span className="flag" aria-hidden="true">{code}</span>;
  return (
    <svg className="flag" viewBox="0 0 30 20" aria-hidden="true" focusable="false">
      {layers.map(([d, color, line], i) => <path key={i} d={d} fill={line ? "none" : color} stroke={line ? color : undefined} strokeWidth={line} />)}
    </svg>
  );
}
