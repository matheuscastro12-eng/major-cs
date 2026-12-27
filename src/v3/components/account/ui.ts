// O que está aberto da conta por cima do jogo, e o último aviso.
import { create } from "zustand";
import type { SlotId } from "../../../state/cloudSync";

export type ModeSlot = Exclude<SlotId, "profile">;
export type CareerSlot = Exclude<ModeSlot, "solo" | "ut">;
/** Coisas que aconteceram e a pessoa precisa saber uma vez. */
export type Said = "ready" | "left" | "erased";

/** panel: quantas vezes pediram Sua conta desde que ela fechou. 0 é fechada. */
export const useUi = create<{ panel: number; choice: ModeSlot | null; said: Said | null }>(() => ({ panel: 0, choice: null, said: null }));

/** Quem tocou em comprar na trava já leu tudo: na tela seguinte o cursor vai direto para o e-mail, também no celular. */
let hurry = false;
export const hurryToPay = () => void (hurry = true);
export function inHurry(): boolean {
  const was = hurry;
  hurry = false;
  return was;
}

export const openAccount = () => useUi.setState(({ panel }) => ({ panel: panel + 1, said: null }));
export const closeAccount = () => useUi.setState({ panel: 0 });
export const choose = (choice: ModeSlot | null) => useUi.setState({ choice, panel: 0 });
export const say = (said: Said | null) => useUi.setState({ said });
