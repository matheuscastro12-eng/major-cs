// Preço da conta vitalícia no FRONT. Fonte única é o servidor (server/payments.ts
// → accountPriceOut) e exposta em GET /api/account → { priceCents, promo }. Aqui:
// cache em memória + localStorage, busca 1x por sessão e avisa os componentes
// (usePrice) quando chega. Nenhum texto tem R$ fixo: preço cheio = PIX_PRICE_CENTS
// na Vercel; promoção = LAUNCH_PROMO em server/payments.ts.
import { useSyncExternalStore } from 'react';
import { careerLang } from './career-i18n';

export const DEFAULT_PRICE_CENTS = 2000;
const KEY = 'rtm_price_cents';
const PROMO_KEY = 'rtm_price_promo';
/** O desconto que o servidor anunciou: o preço cheio e quando ele volta. */
export interface Promo { fullCents: number; endsAt: string }
let cents = readCache();
let promo = readPromo();
let started = false;
const subs = new Set<() => void>();

function readCache(): number {
  try { const n = Number(localStorage.getItem(KEY)); if (Number.isFinite(n) && n >= 100) return Math.round(n); } catch { /* sem storage */ }
  return DEFAULT_PRICE_CENTS;
}

function asPromo(raw: unknown): Promo | null {
  const { fullCents, endsAt } = (raw ?? {}) as Partial<Promo>;
  return Number(fullCents) >= 100 && typeof endsAt === 'string' && Number.isFinite(Date.parse(endsAt)) ? { fullCents: Math.round(Number(fullCents)), endsAt } : null;
}
function readPromo(): Promo | null {
  try { return asPromo(JSON.parse(localStorage.getItem(PROMO_KEY) ?? 'null')); } catch { return null; }
}

/** Toda resposta do servidor com priceCents passa por aqui, sempre com o promo que veio junto dela. */
export function takePrice(d: { priceCents?: unknown; promo?: unknown }): void {
  const v = Math.round(Number(d.priceCents)), next = asPromo(d.promo);
  if (!Number.isFinite(v) || v < 100 || (v === cents && next?.fullCents === promo?.fullCents && next?.endsAt === promo?.endsAt)) return;
  cents = v;
  promo = next;
  try {
    localStorage.setItem(KEY, String(v));
    if (next) localStorage.setItem(PROMO_KEY, JSON.stringify(next)); else localStorage.removeItem(PROMO_KEY);
  } catch { /* ok */ }
  subs.forEach((f) => f());
}

// [paywall] GET ?price=1 não passa pelo banco (responde mesmo com o Neon frio).
// Falhou? libera nova tentativa no próximo subscribe — antes era 1x por sessão e
// a home ficava no padrão (R$ 20) enquanto o checkout cobrava o do servidor.
// O /me, o checkout e o Pix também devolvem priceCents (state/account.ts adota).
export function loadPrice(): void {
  if (started || typeof fetch !== 'function') return;
  started = true;
  void fetch('/api/account?price=1', { method: 'GET' })
    .then((r) => r.json())
    .then((d: { priceCents?: unknown; promo?: unknown }) => {
      if (Number(d?.priceCents) >= 100) takePrice(d);
      else started = false;
    })
    .catch(() => { started = false; /* fica no cache/padrão até a próxima tentativa */ });
}

/** O desconto que ainda vale. A resposta guardada pode ser velha: passou da hora, ele acabou. */
export function promoNow(now = Date.now()): Promo | null { return promo && now < Date.parse(promo.endsAt) && promo.fullCents > cents ? promo : null; }
/** Promoção vencida numa aba aberta ou num cache: vale o preço cheio que veio com ela. */
export function priceCents(now = Date.now()): number { return promo && now >= Date.parse(promo.endsAt) ? promo.fullCents : cents; }
const snapshot = () => priceCents();

const LOCALE = { pt: 'pt-BR', en: 'en-US', es: 'es-ES' } as const;
/** "R$ 35,00" (pt/es) · "R$35.00" (en). Idioma do ct() atual. */
export function priceLabel(c = priceCents()): string {
  const loc = LOCALE[careerLang() as keyof typeof LOCALE] ?? 'pt-BR';
  try { return new Intl.NumberFormat(loc, { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 }).format(c / 100); }
  catch { return `R$ ${(c / 100).toFixed(2).replace('.', ',')}`; }
}

/** Troca o marcador {preço} pelo preço formatado. */
export function withPrice(s: string): string { return s.split('{preço}').join(priceLabel()); }

function subscribe(f: () => void): () => void { subs.add(f); loadPrice(); return () => { subs.delete(f); }; }
/** Hook: re-renderiza quando o preço do servidor chega. Devolve o rótulo formatado. */
export function usePrice(): string {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  return priceLabel();
}
