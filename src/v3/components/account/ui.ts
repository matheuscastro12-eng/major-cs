// O que está aberto da conta por cima do jogo, e o último aviso.
import { create } from "zustand";
import type { SlotId } from "../../../state/cloudSync";

export type ModeSlot = Exclude<SlotId, "profile">;
/** Coisas que aconteceram e a pessoa precisa saber uma vez. */
export type Said = "ready" | "left" | "erased";

export const useUi = create<{ panel: boolean; choice: ModeSlot | null; said: Said | null }>(() => ({ panel: false, choice: null, said: null }));

export const openAccount = () => useUi.setState({ panel: true, said: null });
export const closeAccount = () => useUi.setState({ panel: false });
export const choose = (choice: ModeSlot | null) => useUi.setState({ choice, panel: false });
export const say = (said: Said | null) => useUi.setState({ said });
