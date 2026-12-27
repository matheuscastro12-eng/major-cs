// O desenho de quem foi comprar a conta: ele espera neste navegador, e está na tela quando a pessoa volta.
import type { ClubDress } from "../../../engine/career/fmCareer";

const KEY = "rtm-v3-escudo";
export function keepDraft(clubId: string, dress: ClubDress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ clubId, dress }));
  } catch {
    // Sem armazenamento, ela desenha de novo.
  }
}
export function dropDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nada guardado.
  }
}
const HEX = /^#[0-9a-f]{6}$/i;
export function readDraft(clubId: string): ClubDress | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as { clubId: string; dress: ClubDress } | null,
      d = kept?.clubId === clubId ? kept.dress : null;
    return d?.crest && [d.primaryColor, d.secondaryColor, d.accentColor].every((c) => HEX.test(c)) ? d : null;
  } catch {
    return null;
  }
}
