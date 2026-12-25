// A semana vira: os sete dias passam, o número troca e o que a semana trouxe entra em cena. Um toque ou uma tecla pula.
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";
import type * as S from "../../engine/solo/soloCareer";
import NumberShift from "../motion/NumberShift";
import { ms } from "../motion/tokens";
import { SoloEffects } from "./SoloReceipts";
import { turnLines } from "./soloText";
import "./solo.css";

const DAYS = ["staff.seg", "staff.ter", "staff.qua", "staff.qui", "staff.sex", "fm.day.sat", "fm.day.sun"] as const;
/** Os dias passam em menos de 1 s. Cada linha a mais ganha tempo de leitura. */
const DAYS_MS = 1400,
  LINE_MS = 300;
const nth = (n: number) => ({ "--n": n }) as CSSProperties;

export default function SoloTurn({ s, from, onDone }: {
  s: S.SoloCareerState;
  /** O save de antes da virada. */
  from: S.SoloCareerState;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const moved = s.receipts?.find((r) => r.kind === "SEMANA")?.rows ?? [],
    lines = turnLines(from, s),
    hold = DAYS_MS + LINE_MS * lines.length;
  const scene = useRef<HTMLDivElement>(null),
    leave = useRef(onDone);
  useEffect(() => {
    leave.current = onDone;
  });
  // O foco sai do botão que virou a semana: um Enter pula a cena e não vira outra.
  useEffect(() => scene.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const end = setTimeout(() => leave.current(), hold + ms("--m-move"));
    return () => clearTimeout(end);
  }, [hold]);
  return createPortal(
    <div ref={scene} className="solo-turn" role="status" tabIndex={-1} style={{ "--turn": `${hold}ms` } as CSSProperties} onClick={onDone}
      onKeyDown={(e) => {
        // O espaço também rolaria a página.
        if (e.key === " ") e.preventDefault();
        onDone();
      }}
    >
      <p>{t("app.temporada")} {s.season}</p>
      <h2>{t("solo.semana")} <NumberShift value={s.week} from={from.week} bare /></h2>
      <ol aria-hidden="true">
        {DAYS.map((day, i) => <li key={day} style={nth(i)}>{t(day)}</li>)}
      </ol>
      <ul>
        {lines.map((line, i) => <li key={line} style={nth(i)}>{line}</li>)}
        {moved.length > 0 && <li style={nth(lines.length)}><SoloEffects rows={moved} /></li>}
      </ul>
    </div>,
    document.querySelector(".rtm") ?? document.body,
  );
}
