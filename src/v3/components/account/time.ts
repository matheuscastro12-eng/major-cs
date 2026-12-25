// Hora e prazo do jeito que se fala, no idioma da tela.
import { useEffect, useState } from "react";
import { formatDate, getLocale, localeMeta } from "../../i18n";

/** "há 3 minutos", "ontem". */
export function ago(at: number, now: number): string {
  const s = Math.max(0, (now - at) / 1000),
    [n, unit]: [number, Intl.RelativeTimeFormatUnit] = s < 60 ? [0, "second"] : s < 3_600 ? [s / 60, "minute"] : s < 86_400 ? [s / 3_600, "hour"] : [s / 86_400, "day"];
  return new Intl.RelativeTimeFormat(localeMeta(getLocale()).bcp47, { numeric: "auto" }).format(-Math.floor(n), unit);
}
export const stamp = (at: number) => formatDate(at, { dateStyle: "medium", timeStyle: "short" });

export const clock = (): number => Date.now();
/** A hora de agora, que anda sozinha a cada tanto. */
export function useNow(every: number): number {
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}
