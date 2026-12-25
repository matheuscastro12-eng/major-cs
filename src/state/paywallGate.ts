// Chave da trava de pagamento. Quem liga é o servidor (GET /api/liveops, campo flags.paywallGate). Padrão desligada: sem
// resposta, sem rede ou com erro, nada trava. Para testar: ?pwgate=1 liga e ?pwgate=0 desliga nesta aba, sem tocar no servidor.
import { useSyncExternalStore } from "react";

const OVERRIDE_KEY = "rtm-pwgate";
let serverOn = false,
  asked = false;
const subs = new Set<() => void>();

function override(): boolean | null {
  try {
    const q = new URLSearchParams(location.search).get("pwgate");
    if (q === "1" || q === "0") sessionStorage.setItem(OVERRIDE_KEY, q);
    const v = sessionStorage.getItem(OVERRIDE_KEY);
    return v === "1" ? true : v === "0" ? false : null;
  } catch {
    return null;
  }
}
export const paywallGateOn = (): boolean => override() ?? serverOn;

async function ask(): Promise<void> {
  if (asked) return;
  asked = true;
  try {
    const r = await fetch("/api/liveops", { signal: AbortSignal.timeout(8_000) }),
      on = r.ok && ((await r.json()) as { flags?: { paywallGate?: unknown } } | null)?.flags?.paywallGate === true;
    if (on === serverOn) return;
    serverOn = on;
    for (const f of subs) f();
  } catch {
    // Sem resposta: segue desligada.
  }
}

const never = () => () => {},
  watch = (f: () => void) => {
    subs.add(f);
    void ask();
    return () => void subs.delete(f);
  };
/** needed false: não há lugar escolhido para travar, e o servidor nem é consultado. */
export const usePaywallGate = (needed: boolean): boolean => useSyncExternalStore(needed ? watch : never, () => needed && paywallGateOn(), () => false);
