// Onde a engine pode subir. A licença dela só permite uso gratuito, então o site que cobra fica de fora até a cobrança sair.

/**
 * `released` é VITE_GOTV_ENGINE, gravado na hora do build: '1' libera em qualquer endereço. Sem ele, só no computador de quem
 * desenvolve e nas prévias de branch da Vercel, que têm `-git-` no endereço.
 */
export function engineAllowed(hostname: string, released: string | undefined): boolean {
  if (released === '1') return true;
  return hostname === 'localhost' || hostname === '127.0.0.1' || (hostname.endsWith('.vercel.app') && hostname.includes('-git-'));
}
