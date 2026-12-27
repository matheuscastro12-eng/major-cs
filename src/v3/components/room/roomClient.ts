// A sala vista do navegador: guarda o token do assento, manda ordens e pergunta se há novidade. Quem decide é o servidor.
import { useCallback, useEffect, useRef, useState } from "react";
import type { MarketRow, SeatPanel } from "../../engine/career/room/panel";

export interface SeatInfo { seat: number; nick: string; clubId: string; ready: boolean; seenAgo: number }
export interface RoomSnapshot { code: string; version: number; status: "LOBBY" | "ATIVA"; seat: number; deadline: string | null; seats: SeatInfo[]; panel?: SeatPanel }
export interface Failure { error: string; reason?: string }
type Answer<T> = { ok: T } | { fail: Failure };

const keyOf = (code: string) => `rtm-sala-${code}`;
/** Navegação privada pode recusar o armazenamento: a sala abre, mas só até fechar a aba. */
export const tokenOf = (code: string): string | null => { try { return localStorage.getItem(keyOf(code)); } catch { return null; } };
export const keepToken = (code: string, token: string): void => { try { localStorage.setItem(keyOf(code), token); } catch { /* fica só nesta aba */ } };

export async function call<T>(body: Record<string, unknown>): Promise<Answer<T>> {
  try {
    const res = await fetch("/api/room", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = (await res.json().catch(() => ({}))) as T & Failure;
    return res.ok ? { ok: out } : { fail: { error: res.status === 429 ? "CALMA" : (out.error ?? "ERRO"), reason: out.reason } };
  } catch {
    return { fail: { error: "REDE" } };
  }
}

/** Quanto esperar até a próxima pergunta: 5 s com a conversa quente, 15 s depois de um minuto, 30 s depois de cinco. */
export const pollDelay = (quietMs: number): number => (quietMs < 60_000 ? 5_000 : quietMs < 300_000 ? 15_000 : 30_000);

export type Act = (action: string, more?: Record<string, unknown>) => Promise<Failure | null>;

/** A sala aberta, sempre em dia. Com a aba escondida ninguém pergunta nada. */
export function useRoom(code: string, token: string) {
  const [room, setRoom] = useState<RoomSnapshot | null>(null),
    [failure, setFailure] = useState<Failure | null>(null),
    [busy, setBusy] = useState(false),
    version = useRef<number | undefined>(undefined),
    news = useRef(0),
    working = useRef(false);

  const take = useCallback((next: RoomSnapshot) => {
    // Resposta atrasada não desfaz a que já chegou.
    if (version.current !== undefined && next.version < version.current) return;
    if (next.version !== version.current) news.current = Date.now();
    version.current = next.version;
    setRoom(next);
  }, []);

  useEffect(() => {
    let timer = 0, stopped = false;
    news.current = Date.now();
    const ask = async () => {
      window.clearTimeout(timer);
      if (document.hidden || stopped) return;
      const out = await call<RoomSnapshot & { unchanged?: true; seen?: number[] }>({ action: "ver", code, token, since: version.current });
      if (stopped) return;
      if ("fail" in out) {
        setFailure(out.fail);
        if (["ASSENTO", "SALA_NAO_EXISTE", "ATUALIZE"].includes(out.fail.error)) return;
      } else {
        setFailure(null);
        const { ok } = out;
        if (!ok.unchanged) take(ok);
        else if (ok.seen) setRoom((r) => r && { ...r, seats: r.seats.map((s) => ({ ...s, seenAgo: ok.seen![s.seat] ?? s.seenAgo })) });
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(ask, pollDelay(Date.now() - news.current));
    };
    const wake = () => { if (document.hidden) window.clearTimeout(timer); else { news.current = Date.now(); void ask(); } };
    void ask();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => { stopped = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); };
  }, [code, token, take]);

  const act: Act = useCallback(async (action, more = {}) => {
    if (working.current) return null;
    working.current = true;
    setBusy(true);
    const out = await call<RoomSnapshot>({ action, code, token, ...more });
    working.current = false;
    setBusy(false);
    if ("fail" in out) return out.fail;
    news.current = Date.now();
    take(out.ok);
    return null;
  }, [code, token, take]);

  return { room, failure, busy, act };
}

/** Quem está à venda nesta versão da sala. Só é pedido com a aba do mercado aberta. */
export function useMarket(code: string, token: string, version: number) {
  const [got, set] = useState<{ version: number; rows: MarketRow[] } | null>(null);
  useEffect(() => {
    let stopped = false;
    void call<{ version: number; market: MarketRow[] }>({ action: "mercado", code, token }).then((out) => { if (!stopped && "ok" in out) set({ version: out.ok.version, rows: out.ok.market }); });
    return () => { stopped = true; };
  }, [code, token, version]);
  return got?.rows ?? null;
}
