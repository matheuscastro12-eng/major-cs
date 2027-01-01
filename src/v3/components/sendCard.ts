// Um card pronto para sair do jogo. No celular vai pela folha de compartilhar, com a imagem; no computador o post abre escrito e a
// imagem é baixada, porque o X não recebe arquivo por link.
import { useState } from "react";
import type { CardKind } from "../../state/invite";
import { trackShare } from "../../state/track";
import { onPhone, postOnX } from "./invite/sendLink";
import { saveBlob } from "./shareCard";

export type CardState = "" | "BUSY" | "SAVED" | "FAILED";

export function useSendCard({ kind, name, text, draw }: { /** Para a medição. */ kind: CardKind; name: string; text: string; draw: () => Promise<Blob> }) {
  const [state, setState] = useState<CardState>("");
  const run = async (post: boolean) => {
    // A aba nova tem de nascer dentro do clique, senão o navegador bloqueia.
    const phone = post && onPhone() && !!navigator.canShare;
    if (post && !phone) postOnX(text);
    trackShare(kind, phone ? "native" : post ? "x" : "copy");
    setState("BUSY");
    try {
      const file = new File([await draw()], `road-to-major-${name.toLowerCase().replace(/[^a-z0-9-]+/g, "")}.png`, { type: "image/png" });
      if (phone && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return setState("");
      }
      saveBlob(file, file.name);
      setState("SAVED");
    } catch (error) {
      setState((error as Error).name === "AbortError" ? "" : "FAILED");
    }
  };
  return [state, run] as const;
}
