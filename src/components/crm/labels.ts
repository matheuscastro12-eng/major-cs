// O que o painel escreve no lugar dos códigos do banco.
import type { AdminAccount } from '../../state/adminAccounts';
export const num = (n: number) => n.toLocaleString('pt-BR');
export const count = (n: number, one: string, many: string) =>
  num(n) + ' ' + (n === 1 ? one : many);
export const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
export const share = (n: number, of: number) =>
  of > 0 ? num(Math.round((1000 * n) / of) / 10) + '%' : '—';
/** Com duas casas, para conversão: ali quase tudo fica abaixo de 1%. */
export const percent = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 2 });
const METHODS: Record<string, string> = {
  pix: 'Pix',
  stripe: 'Cartão (Stripe)',
  admin: 'Cortesia',
  legacy: 'Sem método',
  desconhecido: 'Sem método',
};
/** null = a pessoa nunca pagou nem ganhou acesso */
export const methodName = (m: string | null) =>
  m ? (METHODS[m] ?? m) : 'Nunca pagou';
export function status(a: AdminAccount) {
  return a.kind === 'pendente'
    ? 'Pendente'
    : a.kind === 'pago_sem_conta'
      ? 'Pago s/ conta'
      : a.paid
        ? 'Premium'
        : 'Gratuito';
}
const TIERS: Record<string, string> = {
  p10: 'Pacote Arsenal',
  p15: 'Pacote Elite',
  p30: 'Pacote Lendário',
};
export const tierName = (t: string) =>
  TIERS[t] ?? t.replace(/^pass-s(\d+)$/, 'Passe · temporada $1');
const ORDERS: Record<string, string> = {
  pending: 'Não pago',
  paid: 'Pago, falta resgatar',
  claimed: 'Entregue',
  duplicate: 'Pago em dobro',
  value_mismatch: 'Valor diferente do pedido',
};
export const orderStatus = (s: string) => ORDERS[s] ?? s;
/** Pedido de valor zero foi presente: não tem Pix nem cartão por trás. */
export const orderMethod = (o: { cents: number; method: string }) =>
  o.cents ? methodName(o.method) : 'Cortesia';
const ISSUES: Record<string, string> = {
  pago_sem_conta: 'Pagou e ainda não tem conta',
  premium_sem_registro: 'Premium sem registro de pagamento',
  registro_sem_premium: 'Pagamento registrado, mas a conta está grátis',
  pendente_convertido: 'Já é Premium e ainda tem cadastro pendente',
  fundador_sem_premium: 'Fundador em conta grátis',
  fundador_sem_numero: 'Fundador sem número',
  fundador_duplicado: 'Número de Fundador repetido',
  admin_sem_premium: 'Admin em conta grátis, que não consegue entrar',
  sem_metodo: 'Método de pagamento não gravado na conta',
  metodo_divergente: 'Método gravado diferente do pagamento',
};
export const issueName = (c: string) => ISSUES[c] ?? c;
const SAVES: Record<string, string> = {
  'v3-profile': 'Perfil',
  'v3-manager': 'Manager',
  'v3-solo': 'Jogador solo',
  'v3-ut': 'Ultimate',
  career: 'Carreira',
  rtp: 'Road to Pro',
  ultimate: 'Ultimate',
  online: 'Online',
};
/** Os saves sem "v3-" são do site anterior; o jogo novo não os abre. */
export function saveName(slot: string) {
  if (slot.startsWith('v3-')) return SAVES[slot] ?? slot;
  const [mode, n] = slot.split('-');
  return (SAVES[mode] ?? mode) + (n ? ' ' + n : '') + ' · site anterior';
}
/** Onde a pessoa estava quando viu a oferta. Os nomes sem "v3-" são do site anterior e somem 28 dias depois da troca. */
const SOURCES: Record<string, string> = {
  direto: 'Sem origem',
  'v3-hub': 'Início · convite para criar conta',
  'v3-campanha': 'Fim de campeonato · guardar a campanha',
  'v3-escudo': 'Editor de escudo e cores',
  'v3-historia': 'História da carreira',
  'v3-menu': 'Menu da carreira · placa',
  'v3-visao': 'Visão geral · card',
  'v3-resultado': 'Fim de partida · card',
  'v3-conta': 'Tela de compra',
  'v3-campeonatos': 'Trava · depois dos campeonatos grátis',
  'v3-entre-campeonatos': 'Fim de campeonato · janela com quantos grátis restam',
  'v3-topo': 'Topo · botão Comprar com o preço',
  'v3-aba': 'Tela Entrar · aba de compra',
  'v3-temporada-2': 'Trava · segunda temporada do clube',
  'v3-solo-semana-4': 'Trava · quarta semana do atleta',
  'v3-online': 'Trava · partidas online',
  landing: 'Página inicial',
  'landing-nav': 'Página inicial · topo',
  'landing-hero': 'Página inicial · abertura',
  'landing-pricing': 'Página inicial · planos',
  'landing-final': 'Página inicial · chamada final',
  'landing-ghost': 'Página inicial · desafio de fantasma',
  'home-rtp': 'Início · Road to Pro',
  'home-rtp-direto': 'Início · Road to Pro sem a demo',
  'home-ultimate': 'Início · Ultimate',
  'home-pill': 'Início · Vire Fundador',
  'acct-chip': 'Menu da conta',
  'acct-chip-guest': 'Menu da conta · convidado',
  'rtp-demo': 'Demo do Road to Pro',
  'rtp-demo-gate': 'Trava · demo do Road to Pro',
  'rtp-demo-cliff': 'Demo do Road to Pro · aviso antes da trava',
  'rtp-demo-match2': 'Trava · segunda partida da demo',
  'major-sg-gate': 'Trava · Major de Singapura',
  'major-pickem-gate': "Trava · pick'em do Major",
  'upsell-card': 'Cartão de oferta',
  'upsell-card-market': 'Cartão de oferta · depois do mercado',
  'upsell-nudge': 'Cartão de oferta · lembrete',
  'upsell-pix-cartao-cedo': 'Cartão de oferta · troca do Pix pelo cartão',
  'upsell-pix-wait-longo': 'Cartão de oferta · espera do Pix',
  'pix-cartao-cedo': 'Pix · troca pelo cartão',
  'pix-troca-cartao': 'Pix · troca pelo cartão (antiga)',
  'pix-wait-longo': 'Pix · espera longa',
  'pix-check-manual': 'Pix · verificar agora',
  'checkout-nudge': 'Pagamento · lembrete',
  'ultimate-guest': 'Ultimate · convidado',
  'mkt-lock': 'Trava · mercado do Ultimate',
  'hub-wl': 'Online · Major da Semana',
  'wl-lock': 'Trava · Major da Semana',
  'wl-free': 'Major da Semana · conta gratuita',
  'wl-guest': 'Major da Semana · convidado',
  'rail-online': 'Menu · online',
  'rail-ultimate': 'Menu · Ultimate',
  profile: 'Perfil',
  leaderboard: 'Ranking',
};
export const sourceName = (s: string) => SOURCES[s] ?? s;
export function relative(s: string | null) {
  if (!s) return 'Sem atividade';
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 60000));
  return m < 1
    ? 'Agora'
    : m < 60
      ? 'Há ' + m + ' min'
      : m < 1440
        ? 'Há ' + Math.floor(m / 60) + ' h'
        : 'Há ' + Math.floor(m / 1440) + ' d';
}
