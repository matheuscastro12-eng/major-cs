import { useEffect, useState } from 'react';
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
} from 'lucide-react';
import { AdminNav } from './AdminNav';
import { Api, live } from './crm/api';
import { readTheme } from './crm/theme';
import { CrmAccounts } from './crm/CrmAccounts';
import { CrmBeta } from './BetaAccessCRM';
import { CrmIntegrity } from './crm/CrmIntegrity';
import { CrmRevenue } from './crm/CrmRevenue';
const tabs = [
  ['visao', 'Visão Geral', LayoutDashboard],
  ['contas', 'Contas & Usuários', Users],
  ['beta', 'Fila Beta', Inbox],
  ['integridade', 'Integridade & PvP', ShieldCheck],
  ['receita', 'Receita & Funil', ChartNoAxesCombined],
] as const;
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
  const [tab, go] = useState<string>(
    tabs.find((t) => t[0] === params.get('tab'))?.[0] ??
      (location.pathname.includes('financeiro')
        ? 'receita'
        : location.pathname.includes('acessos') || params.get('drawer') === '1'
          ? 'contas'
          : 'visao'),
  );
  const [version, refresh] = useState(0);
  const [drawer, open] = useState(params.get('drawer') === '1');
  return (
    <div className="rtm-crm-shell crm-screen" data-theme={theme}>
      <AdminNav current="/admin/receita" theme={theme} />
      <div className="crm-layout">
        <aside>
          <strong>Operações {demo ? '· Demo' : ''}</strong>
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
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
                <CrmRevenue />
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
