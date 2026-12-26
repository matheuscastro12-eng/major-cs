// Só nos testes: um aparelho de mentira, com o espaço contado como o navegador conta, e a mesa em cima dele.
import { saveSlot } from "../../engine/career/careerSlots";
import type { SlotDisk } from "../../engine/career/careerSlots";
import type { FmCareerState } from "../../engine/career/fmCareer";
import { CareerDesk } from "./careerDesk";

export class Shelf implements SlotDisk {
  readonly box = new Map<string, string>();
  room = Infinity;
  getItem = (key: string) => this.box.get(key) ?? null;
  removeItem = (key: string) => void this.box.delete(key);
  setItem = (key: string, value: string) => {
    const rest = [...this.box].reduce((sum, [k, v]) => sum + (k === key ? 0 : k.length + v.length), 0);
    if (rest + key.length + value.length > this.room) throw new Error("sem espaço");
    this.box.set(key, value);
  };
}
export function deskWith(s: FmCareerState | null): CareerDesk {
  const disk = new Shelf();
  if (s) saveSlot(1, s, disk);
  return new CareerDesk({ disk, tab: null });
}
