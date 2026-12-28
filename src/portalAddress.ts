/**
 * O portal de notícias passou a ser a DRAFT5, e o endereço dele também: #draft5/noticias, #carreira/draft5/noticia/…,
 * #solo/draft5/…. O nome de antes, hltv, continua funcionando: quem chega por um link antigo é levado ao mesmo lugar
 * com draft5 na barra. Por dentro as telas seguem conhecendo o portal pelo nome antigo.
 */
const OLD = 'hltv'
const NEW = 'draft5'

/** Onde fica o nome do portal no endereço: a primeira parte (#hltv/…) ou a segunda, dentro de um modo (#carreira/hltv/…). */
const slotOf = (parts: string[]) => (parts[0] === 'carreira' || parts[0] === 'solo' ? 1 : 0)

const swap = (hash: string, from: string, to: string) => {
  const parts = hash.replace(/^#/, '').split('/')
  const at = slotOf(parts)
  if (parts[at] !== from) return hash
  parts[at] = to
  return (hash.startsWith('#') ? '#' : '') + parts.join('/')
}

/** O endereço como o jogo mostra: o portal com o nome antigo passa a ter o nome novo. */
export const draft5Hash = (hash: string) => swap(hash, OLD, NEW)

/** O endereço como as telas leem: o portal com o nome novo volta a ter o nome antigo por dentro. */
export const legacyHash = (hash: string) => swap(hash, NEW, OLD)

/** Troca na barra o nome antigo do portal pelo novo, sem criar passo no histórico e sem mexer no que o passo guarda. */
export function showDraft5Address() {
  const next = draft5Hash(location.hash)
  if (next !== location.hash) history.replaceState(history.state, '', location.pathname + location.search + next)
}

/** Os dois nomes do portal, para comparar endereços sem olhar qual deles está escrito. */
export const samePortalHash = (hash: string) => legacyHash(hash)
