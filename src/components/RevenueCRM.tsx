import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Moon, RefreshCw, Sun } from 'lucide-react';
import { Api, live, money } from './crm/api';
import { CrmBrand } from './crm/CrmBrand';
import { readTheme } from './crm/theme';
import { CrmAccounts } from './crm/CrmAccounts';
import { CrmBeta } from './BetaAccessCRM';
import { CrmFunnel } from './crm/CrmFunnel';
import { CrmIntegrity } from './crm/CrmIntegrity';
import { CrmOrders } from './crm/CrmOrders';
import { CrmSales } from './crm/CrmSales';
import { CrmToday } from './crm/CrmToday';
import { count, num } from './crm/labels';
import { usePulse, type Pulse } from './crm/live';
import { Waiting } from './crm/motion';
import { waiting } from './crm/tasks';
import { GROUPS, TABS, tabInAddress, type Go, type Tab } from './crm/tabs';
/** Se o que está na tela é de agora, e o botão que busca de novo. */
function Status({ pulse }: { pulse: Pulse }) {
  const time = pulse.at?.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className={'crm-status' + (pulse.failed ? ' failed' : '')}>
      <span role="status">
        {pulse.failed
          ? time
            ? `Não atualizou. Estes números são das ${time}.`
            : 'Sem conexão com o painel'
          : time
            ? `Ao vivo · ${time}`
            : 'Carregando…'}
      </span>
      <button aria-busy={pulse.busy} disabled={pulse.busy} onClick={pulse.refresh}>
        <RefreshCw />
        Atualizar
      </button>
    </div>
  );
}
/** Aviso de venda que entrou com o painel aberto. Sai sozinho. */
function Sold({ sold }: { sold: NonNullable<Pulse['sold']> }) {
  const [shown, show] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => show(false), 8000);
    return () => clearTimeout(t);
  }, []);
  return (
    shown && (
      <div className="crm-sold" role="status">
        <strong>{money(sold.cents)}</strong>
        {count(sold.count, 'venda nova', 'vendas novas')}
      </div>
    )
  );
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
  const [{ tab, filter }, show] = useState<{ tab: Tab; filter?: string }>(() => ({
    tab: tabInAddress(),
  }));
  useEffect(() => {
    const back = () => show({ tab: tabInAddress() });
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  const pulse = usePulse(api);
  const current = useRef<HTMLButtonElement>(null),
    marker = useRef<HTMLSpanElement>(null),
    screen = useRef<HTMLDivElement>(null);
  // O fundo da aba marcada desliza até ela. No celular a faixa rola: quem abre pelo endereço vê em qual está.
  useLayoutEffect(() => {
    const place = () => {
      const to = current.current,
        m = marker.current;
      if (!to || !m) return;
      m.style.width = to.offsetWidth + 'px';
      m.style.height = to.offsetHeight + 'px';
      m.style.transform = `translate(${to.offsetLeft}px, ${to.offsetTop}px)`;
    };
    place();
    current.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
    screen.current?.scrollTo(0, 0);
    // fonte, contadores e giro de tela mudam a faixa de lugar
    const watch = new ResizeObserver(place);
    if (current.current) watch.observe(current.current);
    if (marker.current?.nextElementSibling) watch.observe(marker.current.nextElementSibling);
    return () => watch.disconnect();
  }, [tab]);
  const go: Go = (id, start) => {
    if (id === tab && !start) return;
    if (id !== tab)
      history.pushState(
        null,
        '',
        '/admin' + (id === 'visao' ? '' : '/' + id) + location.search,
      );
    show({ tab: id, filter: start });
  };
  const [drawer, open] = useState(params.get('drawer') === '1');
  const tasks = waiting(pulse),
    owed = (id: Tab) => tasks.filter((t) => t.tab === id).reduce((n, t) => n + t.n, 0);
  const { revenue, version } = pulse,
    pending = pulse.failed ? (
      <section className="crm-row notice">
        <span>
          <b>Os números não chegaram</b>
          <br />
          Sua sessão pode ter vencido, ou a internet caiu. Se tentar de novo não resolver, entre outra vez pelo jogo.
        </span>
        <button onClick={pulse.refresh}>Tentar de novo</button>
      </section>
    ) : (
      <>
        <Waiting rows={3} />
        <Waiting rows={6} />
      </>
    );
  return (
    <div className="rtm-crm-shell crm-screen" data-theme={theme} ref={screen}>
      <div className="rtm-crm-shell crm-links" data-theme={theme}>
        <CrmBrand />
        {demo && <small>Demonstração</small>}
        <Status pulse={pulse} />
      </div>
      <div className="crm-layout">
        <aside>
          <span className="crm-marker" ref={marker} aria-hidden />
          <nav aria-label="Painel">
            {GROUPS.map(([group, tabs]) => (
              <div key={group} role="group" aria-label={group || undefined}>
                {group && <strong>{group}</strong>}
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
                    {owed(id) > 0 && (
                      <span className="crm-owed">
                        {num(owed(id))}
                        <span className="crm-sr"> para resolver</span>
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="crm-foot">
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
          </div>
        </aside>
        <div className="crm-content" key={tab + (filter ?? '')}>
          <h1>{TABS.find((t) => t[0] === tab)?.[1]}</h1>
          {api ? (
            <Api.Provider value={api}>
              {tab === 'visao' && !(pulse.accounts && revenue) ? (
                pending
              ) : tab === 'visao' ? (
                <CrmToday pulse={pulse} go={go} />
              ) : tab === 'vendas' ? (
                revenue ? <CrmSales data={revenue} /> : pending
              ) : tab === 'funil' ? (
                revenue ? <CrmFunnel data={revenue} /> : pending
              ) : tab === 'pedidos' ? (
                <CrmOrders start={filter} finance={pulse.finance} version={version} changed={pulse.refresh} />
              ) : tab === 'beta' ? (
                <CrmBeta key={version} />
              ) : tab === 'integridade' ? (
                <CrmIntegrity key={version} />
              ) : (
                <CrmAccounts start={filter} version={version} drawer={drawer} close={() => open(false)} />
              )}
            </Api.Provider>
          ) : (
            pending
          )}
        </div>
      </div>
      {pulse.sold && <Sold key={pulse.sold.id} sold={pulse.sold} />}
    </div>
  );
}
