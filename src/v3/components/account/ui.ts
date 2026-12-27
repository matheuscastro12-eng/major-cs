// O que está aberto da conta por cima do jogo, e o último aviso.
import { create } from "zustand";
import type { SlotId } from "../../../state/cloudSync";

export type ModeSlot = Exclude<SlotId, "profile">;
export type CareerSlot = Exclude<ModeSlot, "solo" | "ut">;
/** Coisas que aconteceram e a pessoa precisa saber uma vez. */
export type Said = "ready" | "left" | "erased" | "slow";
/** De onde a pessoa abriu Sua conta para ver o apoio mensal. */
export type SupportFrom = "hub" | "saves" | "volta";

/** panel: quantas vezes pediram Sua conta desde que ela fechou. 0 é fechada. */
export const useUi = create<{ panel: number; choice: ModeSlot | null; said: Said | null; support: SupportFrom | null }>(() => ({ panel: 0, choice: null, said: null, support: null }));

export const openAccount = () => useUi.setState(({ panel }) => ({ panel: panel + 1, said: null, support: null }));
/** Sua conta, já na parte do apoio mensal. */
export const openSupport = (support: SupportFrom) => useUi.setState(({ panel }) => ({ panel: panel + 1, said: null, support }));
export const closeAccount = () => useUi.setState({ panel: 0 });
export const choose = (choice: ModeSlot | null) => useUi.setState({ choice, panel: 0 });
export const say = (said: Said | null) => useUi.setState({ said });
