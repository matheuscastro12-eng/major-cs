/**
 * Onde foi parar cada endereço do site de antes, pela primeira parte do caminho. Eles estão em link salvo, cartão compartilhado,
 * e-mail e no aplicativo instalado (`/diario`). O jogo de agora é um só, em `/`, e a tela vem depois do `#`.
 */
const MOVED = new Map([
  ['jogar', '/#hub'],
  ['diario', '/#hub'],
  ['jogo', '/#hub'],
  ['perfil', '/#perfil'],
  ['criar-manager', '/#perfil'],
  ['ranking', '/#hltv/ranking'],
  ['hall', '/#hltv/hall'],
  ['ultimate', '/#ut'],
  ['ultimateteam', '/#ut'],
  ['ultimate-team', '/#ut'],
  ['online', '/#ut'],
  ['road-to-pro', '/#solo'],
  ['carreira', '/#carreira'],
  ['editor', '/#carreira'],
  ['premium', '/#entrar/criar'],
  // Sem tela equivalente: a capa.
  ['major-singapore', '/'],
  ['banners', '/'],
  ['design', '/'],
  // Mais antigo ainda: a tela já era um `#`, com outro nome.
  ['#hall', '/#hltv/hall'],
  ['#banners', '/'],
  ['#admin', '/admin'],
  ['#carreira-crm', '/admin'],
  ['#carreira-acessos', '/admin/receita'],
])

/** Para onde vai um link antigo, ou nulo se o endereço já é daqui. O que vem depois do `?` fica: é por ali que o pagamento volta (`/jogar?conta=ok&cs=…`). */
export const movedTo = ({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>): string | null =>
  // A sala com um amigo mora em /online?sala=CODIGO. Sem o código, /online continua sendo o endereço antigo.
  pathname.split('/')[1] === 'online' && new URLSearchParams(search).has('sala') ? null : MOVED.get(pathname === '/' ? hash : pathname.split('/')[1])?.replace(/(?=#)|$/, () => search) ?? null
