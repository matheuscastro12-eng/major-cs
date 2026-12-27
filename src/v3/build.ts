declare const __RTM_BUILD__: { sha: string; alpha: boolean } | undefined;

/** A versão no ar. `alpha` liga o aviso de jogo em construção e o relato de problema. Quem preenche é o vite.config.ts. */
export const BUILD = typeof __RTM_BUILD__ === "undefined" ? { sha: "local", alpha: false } : __RTM_BUILD__;
