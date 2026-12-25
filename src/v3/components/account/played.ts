// Quando a pessoa mexeu em cada save pela última vez neste aparelho. É o que ela lê ao escolher entre dois saves.
import type { SlotId } from "../../../state/cloudSync";

const KEY = "rtm-v3-jogado";
const all = (): Partial<Record<SlotId, number>> => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<SlotId, number>> | null) ?? {};
  } catch {
    return {};
  }
};
export const playedAt = (slot: SlotId): number | null => all()[slot] ?? null;
export function notePlayed(slot: SlotId): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all(), [slot]: Date.now() }));
  } catch {
    // Sem espaço: a escolha aparece sem a data.
  }
}
