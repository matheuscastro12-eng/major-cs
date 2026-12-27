// O link de indicação neste aparelho: o do amigo que trouxe a pessoa, por 30 dias, e o da própria pessoa.
const FROM_KEY = "rtm-invite-from-v1",
  MINE_KEY = "rtm-invite-mine-v1",
  KEEP_MS = 30 * 86_400_000;
export const SITE = "roadtomajor.com.br";

/** Mesma forma de server/referrals.ts. Os outros ?ref= do jogo (de post e de card) não têm o prefixo. */
export const isInviteCode = (v: unknown): v is string => typeof v === "string" && /^a-[2-9a-hjkmnp-z]{6}$/.test(v);

export interface Mine {
  code: string;
  /** De quem é o link. */
  email: string;
  /** Quem não tem conta vê o progresso com esta chave. Quem tem, com a sessão. */
  secret?: string;
  paid: number;
  extraSeasons: number;
  lifetime: boolean;
  readyAt: string | null;
  gifts: { left: number; given: number; max: number };
}

function read(key: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown): void {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    // Sem armazenamento, o link vale só nesta visita.
  }
}

export const keepMine = (mine: Mine | null) => write(MINE_KEY, mine);
export function readMine(): Mine | null {
  const v = read(MINE_KEY) as unknown as Mine | null;
  return v && isInviteCode(v.code) && typeof v.email === "string" && typeof v.paid === "number" && v.gifts ? v : null;
}

/** De quando o navegador não deixa guardar nada. */
let visit: string | null = null;
/** Quem indicou, enquanto o link vale. */
export function invitedBy(now = Date.now()): string | null {
  const v = read(FROM_KEY),
    age = now - Number(v?.at);
  return v && isInviteCode(v.code) && age >= 0 && age < KEEP_MS ? v.code : visit;
}
/** Lê o endereço uma vez, na abertura. O primeiro link vale até vencer, e o próprio link não conta. */
export function noteInvite(search: string, now = Date.now()): void {
  const code = new URLSearchParams(search).get("ref")?.toLowerCase();
  if (!isInviteCode(code) || code === readMine()?.code || invitedBy(now)) return;
  visit = code;
  write(FROM_KEY, { code, at: now });
}
if (typeof location !== "undefined") noteInvite(location.search ?? "");
