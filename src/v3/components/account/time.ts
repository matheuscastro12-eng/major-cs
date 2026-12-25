// Hora e prazo do jeito que se fala, no idioma da tela.
import { useEffect, useState } from "react";
import { formatDate, getLocale, localeMeta } from "../../i18n";

type Unit = "second" | "minute" | "hour" | "day";
const KK = { minute: "минут", hour: "сағат", day: "күн" };
/** O Chrome não traz o cazaque: diria "now" no meio da frase, e "2026 M12 24" no lugar da data. */
export const agoInKazakh = (n: number, unit: Unit): string => (unit === "second" ? "қазір" : unit === "day" && n === 1 ? "кеше" : `${n} ${KK[unit]} бұрын`);

/** "há 3 minutos", "ontem". */
export function ago(at: number, now: number): string {
  const s = Math.max(0, (now - at) / 1000),
    [much, unit]: [number, Unit] = s < 60 ? [0, "second"] : s < 3_600 ? [s / 60, "minute"] : s < 86_400 ? [s / 3_600, "hour"] : [s / 86_400, "day"],
    n = Math.floor(much);
  return getLocale() === "kk" ? agoInKazakh(n, unit) : new Intl.RelativeTimeFormat(localeMeta(getLocale()).bcp47, { numeric: "auto" }).format(-n, unit);
}
/** Em cazaque a data vai em números, na ordem que se usa lá: 24.12.2026. */
export const day = (at: number | string, dateStyle: "long" | "medium", timeStyle?: "short"): string =>
  getLocale() === "kk" ? new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle }).format(new Date(at)) : formatDate(at, { dateStyle, timeStyle });
export const stamp = (at: number) => day(at, "medium", "short");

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
