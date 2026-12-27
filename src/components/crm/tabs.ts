import {
  ChartNoAxesCombined,
  Filter,
  Inbox,
  LayoutDashboard,
  ReceiptText,
  ShieldCheck,
  Users,
} from 'lucide-react';
/** As abas pelo que se quer saber: o dia, o dinheiro, as pessoas e os consertos. */
export const GROUPS = [
  ['', [['visao', 'Hoje', LayoutDashboard]]],
  [
    'Dinheiro',
    [
      ['vendas', 'Vendas', ChartNoAxesCombined],
      ['funil', 'Funil', Filter],
      ['pedidos', 'Pedidos', ReceiptText],
    ],
  ],
  [
    'Pessoas',
    [
      ['contas', 'Contas', Users],
      ['beta', 'Fila Beta', Inbox],
    ],
  ],
  ['Consertos', [['integridade', 'Integridade', ShieldCheck]]],
] as const;
export const TABS = GROUPS.flatMap((g) => [...g[1]]);
export type Tab = (typeof TABS)[number][0];
/** Abre uma aba, já no filtro pedido. */
export type Go = (tab: Tab, filter?: string) => void;
/** Os endereços de antes continuam abrindo a aba que ficou com o assunto. */
const RENAMED: Record<string, Tab> = {
  acessos: 'contas',
  financeiro: 'vendas',
  receita: 'vendas',
};
export function tabInAddress(): Tab {
  const name = location.pathname.split('/')[2];
  return TABS.find((t) => t[0] === (RENAMED[name] ?? name))?.[0] ?? 'visao';
}
