import { useEffect, useRef, useState } from 'react';
import {
  Users,
  ChartNoAxesCombined,
  ShieldCheck,
  Inbox,
  LayoutDashboard,
  Moon,
  Sun,
  ArrowLeft,
  RefreshCw,
  ReceiptText,
  TrendingUp,
} from 'lucide-react';
import { Api, live } from './crm/api';
import { CrmBrand } from './crm/CrmBrand';
import { readTheme } from './crm/theme';
import { CrmAccounts } from './crm/CrmAccounts';
import { CrmBeta } from './BetaAccessCRM';
import { CrmIntegrity } from './crm/CrmIntegrity';
import { CrmOrders } from './crm/CrmOrders';
import { CrmRevenue } from './crm/CrmRevenue';
import { CrmSales } from './crm/CrmSales';
const tabs = [
  ['visao', 'Visão Geral', LayoutDashboard],
  ['contas', 'Contas & Usuários', Users],
  ['beta', 'Fila Beta', Inbox],
  ['integridade', 'Integridade & PvP', ShieldCheck],
  ['receita', 'Receita & Funil', ChartNoAxesCombined],
  ['vendas', 'Vendas & Previsão', TrendingUp],
  ['pedidos', 'Pedidos', ReceiptText],
] as const;
/** Cada aba tem endereço: voltar, recarregar e mandar o link abrem a mesma. Acessos e financeiro são os nomes antigos. */
const renamed: Record<string, string> = { acessos: 'contas', financeiro: 'receita' };
function tabInAddress() {
  const name = location.pathname.split('/')[2];
  return tabs.find((t) => t[0] === (renamed[name] ?? name))?.[0] ?? 'visao';
}
export function RevenueCRM({ onExit }: { onExit: () => void }) {
  const demo =
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).get('demo') === '1';
  const params = new URLSearchParams(demo ? location.search : '');
  const [api, setApi] = useState(demo ? null : live);
  useEffect(() => {
    if (import.meta.env.DEV && demo)
      void import('./crm/crmDemoData').then((m) => setApi(m.demoApi));
  }, [demo]);
  const [theme, setTheme] = useState(
    params.get('theme') === 'dark'
      ? 'dark'
      : params.get('theme') === 'light'
        ? 'light'
        : readTheme(),
  );
  const [tab, show] = useState<string>(tabInAddress);
  useEffect(() => {
    const back = () => show(tabInAddress());
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  // No celular a faixa de abas rola: quem abre pelo endereço vê em qual está.
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tab]);
  const go = (id: string) => {
    if (id === tab) return;
    history.pushState(
      null,
      '',
      '/admin' + (id === 'visao' ? '' : '/' + id) + location.search,
    );
    show(id);
  };
  const [version, refresh] = useState(0);
  const [drawer, open] = useState(params.get('drawer') === '1');
  return (
    <div className="rtm-crm-shell crm-screen" data-theme={theme}>
      <div className="rtm-crm-shell crm-links" data-theme={theme}>
        <CrmBrand />
      </div>
      <div className="crm-layout">
        <aside>
          <strong>Operações {demo ? '· Demo' : ''}</strong>
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              ref={tab === id ? current : undefined}
              aria-current={tab === id ? 'page' : undefined}
              className={tab === id ? 'on' : ''}
              onClick={() => go(id)}
            >
              <Icon />
              {label}
            </button>
          ))}
          <button
            onClick={() => {
              const next = theme === 'dark' ? 'light' : 'dark';
              setTheme(next);
              try {
                localStorage.setItem('rtm_crm_theme', next);
              } catch {
                /* storage bloqueado */
              }
            }}
          >
            {theme === 'light' ? <Moon /> : <Sun />}
            {theme === 'light' ? 'Escuro' : 'Claro'}
          </button>
          <button onClick={onExit}>
            <ArrowLeft />
            Voltar ao jogo
          </button>
        </aside>
        <div className="crm-content" key={tab + version}>
          <div className="crm-row">
            <h1>{tabs.find((t) => t[0] === tab)?.[1]}</h1>
            <button onClick={() => refresh(version + 1)}>
              <RefreshCw />
              Atualizar
            </button>
          </div>
          {api ? (
            <Api.Provider value={api}>
              {tab === 'beta' ? (
                <CrmBeta />
              ) : tab === 'receita' ? (
                <CrmRevenue orders={() => go('pedidos')} />
              ) : tab === 'vendas' ? (
                <CrmSales />
              ) : tab === 'pedidos' ? (
                <CrmOrders />
              ) : tab === 'integridade' ? (
                <CrmIntegrity />
              ) : (
                <CrmAccounts
                  overview={tab === 'visao'}
                  diagnose={() => go('integridade')}
                  drawer={drawer}
                  close={() => open(false)}
                />
              )}
            </Api.Provider>
          ) : (
            'Carregando…'
          )}
        </div>
      </div>
    </div>
  );
}
