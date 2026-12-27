// O que está aberto da conta por cima do jogo, e o último aviso.
import { create } from "zustand";
import type { SlotId } from "../../../state/cloudSync";

export type ModeSlot = Exclude<SlotId, "profile">;
export type CareerSlot = Exclude<ModeSlot, "solo" | "ut">;
/** Coisas que aconteceram e a pessoa precisa saber uma vez. */
export type Said = "ready" | "left" | "erased";

/** panel: quantas vezes pediram Sua conta desde que ela fechou. 0 é fechada. */
export const useUi = create<{ panel: number; choice: ModeSlot | null; said: Said | null }>(() => ({ panel: 0, choice: null, said: null }));

export const openAccount = () => useUi.setState(({ panel }) => ({ panel: panel + 1, said: null }));
export const closeAccount = () => useUi.setState({ panel: 0 });
export const choose = (choice: ModeSlot | null) => useUi.setState({ choice, panel: 0 });
export const say = (said: Said | null) => useUi.setState({ said });
