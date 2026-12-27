// Quando o convite para a conta aparece no meio da carreira. A pessoa veio jogar: ele nunca vem em dois momentos seguidos, espera
// uns minutos entre um e outro, e "Depois" o cala até a outra semana. Vitória que marca passa na frente, uma vez por sessão.
import { useEffect, useSyncExternalStore } from "react";

export interface Moment {
  /** O mesmo momento, visto de novo, recebe a mesma resposta. */
  key: string;
  /** Primeira vitória ou fase vencida. */
  big?: boolean;
  /** O fim do campeonato sempre fala: é onde a carreira acabou de render uma história. O momento seguinte fica quieto. */
  always?: boolean;
}
export interface Log {
  /** O que cada momento desta sessão recebeu, do mais velho ao mais novo. */
  told: [key: string, shown: boolean][];
  /** Quando o último convite apareceu. */
  at: number;
  /** A vitória que marca já falou nesta sessão. */
  big: boolean;
  /** A semana em que a pessoa disse "Depois". */
  off: string | null;
}
export const CALM: Log = { told: [], at: 0, big: false, off: null };
export const REST = 4 * 60_000;

export function speaks(log: Log, { key, big, always }: Moment, week: string, now: number): boolean {
  const was = log.told.find(([k]) => k === key);
  if (log.off === week && !always) return false;
  if (was) return was[1];
  if (always) return true;
  if (log.told.at(-1)?.[1]) return false;
  return big ? !log.big : now - log.at >= REST;
}
export const note = (log: Log, { key, big }: Moment, shown: boolean, now: number): Log =>
  log.told.some(([k]) => k === key) ? log : { ...log, told: [...log.told.slice(-39), [key, shown]], at: shown ? now : log.at, big: log.big || (!!big && shown) };

const KEY = "rtm-v3-convites", LATER = "rtm-v3-oferta-depois";
function read(): Log {
  let log = CALM;
  try {
    log = { ...CALM, ...(JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Partial<Log>) };
  } catch {
    // Sem armazenamento, a conta vale só enquanto a aba está aberta.
  }
  try {
    log = { ...log, off: localStorage.getItem(LATER) };
  } catch {
    // Idem.
  }
  return log;
}
let log = read();
const subs = new Set<() => void>();
function write(next: Log) {
  if (next === log) return;
  log = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
    if (next.off) localStorage.setItem(LATER, next.off);
  } catch {
    // Idem.
  }
  subs.forEach((f) => f());
}
const watch = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const putOff = (week: string) => write({ ...log, off: week });

/**
 * Este momento mostra o convite? ready false: ainda não se sabe se há o que vender, e o momento não é gasto. seen false: o convite
 * está na página, mas ninguém rolou até ele, e o momento também não é gasto.
 */
export function useMoment(moment: Moment | null, week: string, ready: boolean, seen = true): boolean {
  const { key, big, always } = moment ?? {},
    on = useSyncExternalStore(watch, () => !!key && ready && speaks(log, { key, big, always }, week, Date.now()), () => !!key && ready);
  useEffect(() => {
    if (key && ready && (seen || !on)) write(note(log, { key, big }, on, Date.now()));
  }, [key, big, ready, on, seen]);
  return on;
}
