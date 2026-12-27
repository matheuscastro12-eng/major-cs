// Mandar o link: no celular, a folha de compartilhar do aparelho; no computador, o post do X já escrito.
import { useState } from "react";
import { trackShare } from "../../../state/track";

export const postOnX = (text: string) => window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, "_blank", "noopener");
export const onPhone = () => window.matchMedia("(pointer: coarse)").matches;

export async function sendText(text: string, kind: string): Promise<void> {
  if (onPhone() && navigator.share) {
    trackShare(kind, "native");
    // Desistir de compartilhar não é erro.
    return navigator.share({ text }).catch(() => {});
  }
  trackShare(kind, "x");
  postOnX(text);
}

/** "done" some sozinho; "hand" fica, porque a pessoa precisa copiar o texto que está na tela. */
export function useCopy(kind: string) {
  const [state, set] = useState<"" | "done" | "hand">("");
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      trackShare(kind, "copy");
      set("done");
      setTimeout(() => set(""), 2_500);
    } catch {
      set("hand");
    }
  };
  return [state, copy] as const;
}
