// O erro do aparelho chega a quem cuida do jogo sem a pessoa precisar relatar. Vai o erro, a tela e o navegador; nunca o save.
import { sessionId } from "../../../state/track";
import { BUILD } from "../../build";

const HOST = /(^|\.)roadtomajor\.com\.br$/;
/** Por visita. Quem quebra em série já contou o bastante. */
const MOST = 5;
/** Não é defeito do jogo: extensão do navegador, erro de outro site sem detalhe, pedido cancelado, aviso sem efeito e aba de antes da atualização. */
const NOISE = /^Script error|ResizeObserver loop|AbortError|-extension:\/\/|dynamically imported module|module script failed|preload CSS/i;
let sent = 0;

export const worthTelling = (text: string): boolean => !!text && !NOISE.test(text);

export function sendTrouble(text: string): void {
  if (sent >= MOST || !HOST.test(location.hostname) || !worthTelling(text)) return;
  sent++;
  const [message, ...stack] = text.split(" < ");
  try {
    void fetch("/api/error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        sid: sessionId(), kind: "v3", message, stack: [`versão ${BUILD.sha}`, `${innerWidth}×${innerHeight}`, ...stack].join("\n"),
        url: location.pathname + location.hash, ua: navigator.userAgent,
      }),
    }).catch(() => {});
  } catch {
    // Sem rede: o relato manual continua valendo.
  }
}
