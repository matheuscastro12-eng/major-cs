import type { SyntheticEvent } from "react";
import "../../styles/motion.css";

/**
 * O diálogo sai antes de a tela esquecer dele. Para quem só existe enquanto está aberto:
 *
 *   <dialog onClose={afterExit(() => show(false))}>
 */
export const afterExit = (done: () => void) => ({ currentTarget }: SyntheticEvent<HTMLDialogElement>): void => {
  void Promise.allSettled(currentTarget.getAnimations().map((a) => a.finished)).then(done);
};
