import type { SeatPanel } from "../../engine/career/room/panel";
import type { Act, RoomSnapshot, SeatInfo } from "./roomClient";
import type { RoomText } from "./roomText";

export const TABS = ["semana", "elenco", "mercado", "amigo", "classico"] as const;
export type Tab = (typeof TABS)[number];

/** Um tempo em uma unidade só: "3 horas", "12 minutos". */
export function span(t: RoomText, seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 60 ? t.ready.minutes(minutes) : minutes < 4320 ? t.ready.hours(Math.round(minutes / 60)) : t.ready.days(Math.round(minutes / 1440));
}

/** O que toda aba recebe. */
export interface View { panel: SeatPanel; room: RoomSnapshot; friend: SeatInfo; busy: boolean; act: Act; open: (tab: Tab) => void; t: RoomText }
