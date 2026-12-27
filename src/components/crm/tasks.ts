import type { Pulse } from './live';
import type { Go } from './tabs';
/** O que espera uma decisão, com o caminho até ela. */
export function waiting({ accounts, finance, beta }: Pulse) {
  const k = accounts?.kpis,
    stuck = finance?.coins.attention?.length ?? 0,
    homeless = k?.pagosSemConta ?? 0,
    odd = Math.max(0, (k?.inconsistentes ?? 0) - homeless),
    asked = beta?.filter((b) => b.status === 'pending').length ?? 0;
  return [
    { n: stuck, name: 'Pagos que não liberaram nada', why: 'Conferir e devolver', tab: 'pedidos', filter: 'resolver' },
    { n: homeless, name: 'Pagaram e ainda não têm conta', why: 'Avisar a pessoa', tab: 'contas', filter: 'sem_conta' },
    { n: odd, name: 'Contas com dados que não batem', why: 'Simular o reparo', tab: 'integridade' },
    { n: asked, name: 'Pedidos na Fila Beta', why: 'Aprovar ou recusar', tab: 'beta' },
  ].filter((t) => t.n > 0) as { n: number; name: string; why: string; tab: Parameters<Go>[0]; filter?: string }[];
}
