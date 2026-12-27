import { tk } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { MinigameKind } from "../engine/minigames/matchMinigames";
export type Grade = "S" | "A" | "B" | "C";
/** Nota de tela a partir da qualidade 0..1 do gesto. */
export const gradeOf = (quality: number): Grade =>
  quality >= 0.88 ? "S" : quality >= 0.65 ? "A" : quality >= 0.35 ? "B" : "C";

/** Nome, instrução e ícone de cada mini-game. */
export const GAME: Record<MinigameKind, { name: TranslationKey; how: TranslationKey; icon: string }> = {
  FLICK: { name: tk("minigame.flick"), how: tk("minigame.toqueNaCabecaQuandoOAnel"), icon: "AWP" },
  SPRAY: { name: tk("minigame.spray"), how: tk("minigame.segureESigaOPontoEle"), icon: "Tática" },
  POP_FLASH: { name: tk("minigame.popFlash"), how: tk("minigame.segureOBotaoSolteQuandoA"), icon: "flash" },
  DEFUSE_NINJA: { name: tk("minigame.defuseNinja"), how: tk("minigame.segureOKitNoRitmoDo"), icon: "kit" },
};
