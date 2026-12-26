// Chave da trava de pagamento. Quem liga é o servidor (GET /api/liveops, campo flags.paywallGate). Padrão desligada.
// Sem resposta, sem rede ou com erro, vale a última que este aparelho recebeu. Para testar nesta aba, sem tocar no servidor:
// ?pwgate=1 liga. ?pwgate=0 desliga, e só em desenvolvimento: no ar, um endereço não abre o que é pago.
import { useSyncExternalStore } from "react";

const OVERRIDE_KEY = "rtm-pwgate";
const LAST_KEY = "rtm-pwgate-servidor";
function lastAnswer(): boolean {
  try {
    return localStorage.getItem(LAST_KEY) === "1";
  } catch {
    return false;
  }
}
let serverOn = lastAnswer(),
  asked = false;
const subs = new Set<() => void>();

function override(): boolean | null {
  try {
    const q = new URLSearchParams(location.search).get("pwgate");
    if (q === "1" || q === "0") sessionStorage.setItem(OVERRIDE_KEY, q);
    const v = sessionStorage.getItem(OVERRIDE_KEY);
    return v === "1" ? true : v === "0" && import.meta.env.DEV ? false : null;
  } catch {
    return null;
  }
}
export const paywallGateOn = (): boolean => override() ?? serverOn;

export async function askGate(): Promise<void> {
  if (asked) return;
  asked = true;
  try {
    const r = await fetch("/api/liveops", { signal: AbortSignal.timeout(8_000) }),
      told = r.ok ? ((await r.json()) as { flags?: { paywallGate?: unknown } } | null)?.flags?.paywallGate : undefined;
    // Resposta sem a chave é servidor com problema, não uma decisão.
    if (typeof told !== "boolean") return;
    const on = told;
    localStorage.setItem(LAST_KEY, on ? "1" : "0");
    if (on === serverOn) return;
    serverOn = on;
    for (const f of subs) f();
  } catch {
    // Sem resposta: segue o que já se sabia.
  }
}

const never = () => () => {},
  watch = (f: () => void) => {
    subs.add(f);
    void askGate();
    return () => void subs.delete(f);
  };
/** needed false: não há lugar escolhido para travar, e o servidor nem é consultado. */
export const usePaywallGate = (needed: boolean): boolean => useSyncExternalStore(needed ? watch : never, () => needed && paywallGateOn(), () => false);
