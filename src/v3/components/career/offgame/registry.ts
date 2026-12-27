// Os minigames das atividades. Pôr games/<id>.tsx e i18n/offgame/<id>.ts no lugar já liga o jogo; sem eles, a atividade fica com a comissão.
import { lazy } from "react";
import type { ComponentType } from "react";
import type { OutingId } from "../../../engine/career/offgame/types";
import type { GameProps } from "../../../engine/career/offgame/games/types";
import { addTexts } from "../../../i18n/core";
import type { TextPack } from "../../../i18n/core";

const GAMES = import.meta.glob<{ default: ComponentType<GameProps> }>("./games/*.tsx");
const TEXTS = import.meta.glob<{ default: TextPack }>("../../../i18n/offgame/*.ts");

const ready = new Map<string, Promise<void>>();
/** Os textos de um jogo, uma vez. Falhou: a próxima tenta de novo. */
export function loadGameTexts(id: string): Promise<void> {
  const file = TEXTS[`../../../i18n/offgame/${id}.ts`];
  if (!file) return Promise.resolve();
  if (!ready.has(id)) ready.set(id, file().then((m) => addTexts(m.default)).catch((e) => { ready.delete(id); throw e; }));
  return ready.get(id)!;
}
export const hasGame = (id: string): boolean => `./games/${id}.tsx` in GAMES;

const made = new Map<OutingId, ComponentType<GameProps>>();
export function gameOf(id: OutingId): ComponentType<GameProps> | null {
  const file = GAMES[`./games/${id}.tsx`];
  if (!file) return null;
  if (!made.has(id)) made.set(id, lazy(async () => (await Promise.all([file(), loadGameTexts(id), loadGameTexts("kit")]))[0]));
  return made.get(id)!;
}
/** Rede caiu no meio: esquece o que falhou, para "tentar de novo" buscar outra vez. */
export const forgetGame = (id: OutingId): void => void made.delete(id);
