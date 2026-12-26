// O pedido de apoio no X: raro, voluntário e sem prêmio nenhum. Aqui mora só quando ele pode aparecer.
import { useSyncExternalStore } from "react";
import { track } from "./track";

const KEY = "rtm-apoio-v1",
  /** Nesta sessão já apareceu, ou esta é a primeira visita. */
  SESSION_KEY = "rtm-apoio-sessao";
export const SNOOZE_DAYS = 21;
export const MOST = 3;

export interface Asked {
  seen: number;
  /** Até quando não volta. */
  until: number;
  done: boolean;
}

/** Pura: a frequência deixa pedir agora? Quem é a pessoa e se há post é com a tela. */
export const mayAsk = (a: Asked | null, now: number, thisSession: boolean): boolean => !thisSession && !!a && !a.done && a.seen < MOST && now >= a.until;

export function asked(): Asked | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Asked> | null;
    return v ? { seen: Number(v.seen) || 0, until: Number(v.until) || 0, done: !!v.done } : null;
  } catch {
    return null;
  }
}
/** false: o navegador não guarda, e sem guardar não dá para cumprir o limite. */
function save(a: Asked): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
    return true;
  } catch {
    return false;
  }
}
function mark(): void {
  try {
    sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    // Sem armazenamento o pedido nem aparece: asked() é null.
  }
}
export const askedThisSession = (): boolean => {
  try {
    return sessionStorage.getItem(SESSION_KEY) === "1";
  } catch {
    return true;
  }
};

/** Na abertura. A primeira visita só anota que houve uma: o pedido fica para outra. */
export function noteVisit(): void {
  if (!asked() && save({ seen: 0, until: 0, done: false })) mark();
}
const change = (patch: Partial<Asked>) => save({ ...(asked() ?? { seen: 0, until: 0, done: false }), ...patch });
export function shown(moment: string): void {
  if (askedThisSession()) return;
  mark();
  change({ seen: (asked()?.seen ?? 0) + 1 });
  track("support_view", { moment });
}
/** "go" abre o post e "did" diz que já ajudou: os dois encerram o assunto. "later" some por três semanas. */
export function answer(what: "go" | "did" | "later", moment: string, now = Date.now()): void {
  change(what === "later" ? { until: now + SNOOZE_DAYS * 86_400_000 } : { done: true });
  track(what === "go" ? "support_click" : what === "did" ? "support_done" : "support_later", { moment });
}

// O número do post vem do servidor (GET /api/liveops, campo supportTweet) e só é buscado num momento em que o pedido caberia.
let tweet: string | null = null,
  wanted = false;
const subs = new Set<() => void>();
async function find(): Promise<void> {
  if (wanted) return;
  wanted = true;
  try {
    const r = await fetch("/api/liveops", { signal: AbortSignal.timeout(8_000) }),
      id = r.ok ? ((await r.json()) as { supportTweet?: unknown } | null)?.supportTweet : null;
    if (typeof id !== "string" || !/^\d{5,25}$/.test(id)) return;
    tweet = id;
    for (const f of subs) f();
  } catch {
    // Sem resposta, sem pedido.
  }
}
const never = () => () => {},
  watch = (f: () => void) => {
    subs.add(f);
    void find();
    return () => void subs.delete(f);
  };
export const useSupportTweet = (needed: boolean): string | null => useSyncExternalStore(needed ? watch : never, () => (needed ? tweet : null), () => null);
export const tweetHref = (id: string) => `https://x.com/i/status/${id}`;
