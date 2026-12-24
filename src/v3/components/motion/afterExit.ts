import type { SyntheticEvent } from "react";
import "../../styles/motion.css";

/**
 * O diálogo sai antes de a tela esquecer dele. Para quem só existe enquanto está aberto:
 *
 *   <dialog onClose={afterExit(() => show(false))}>
 *
 * Reaberto no meio da saída, ele fica.
 */
export const afterExit = (done: () => void) => ({ currentTarget: sheet }: SyntheticEvent<HTMLDialogElement>): void => {
  void Promise.allSettled(sheet.getAnimations().map((a) => a.finished)).then(() => {
    if (!sheet.open) done();
  });
};
