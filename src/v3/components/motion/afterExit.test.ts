import type { SyntheticEvent } from "react";
import { expect, it, vi } from "vitest";
import { afterExit } from "./afterExit";

/** Um diálogo que acabou de fechar, com a saída ainda correndo. */
function closing() {
  let end = () => {};
  const finished = new Promise<void>((ok) => (end = ok)),
    sheet = { open: false, getAnimations: () => [{ finished }] },
    done = vi.fn();
  afterExit(done)({ currentTarget: sheet } as unknown as SyntheticEvent<HTMLDialogElement>);
  return { sheet, done, end: async () => (end(), await new Promise((ok) => setTimeout(ok))) };
}

it("a tela só esquece do diálogo quando a saída termina", async () => {
  const { done, end } = closing();
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  await end();
  expect(done).toHaveBeenCalledOnce();
});

it("diálogo reaberto no meio da saída fica", async () => {
  const { sheet, done, end } = closing();
  sheet.open = true;
  await end();
  expect(done).not.toHaveBeenCalled();
});
