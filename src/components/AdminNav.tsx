import { CrmBrand } from './crm/CrmBrand';
import { readTheme } from './crm/theme';
import '../styles/rtm-crm.css';
// Barra de navegação compartilhada entre as telas de admin. Cada link aponta pro
// caminho canônico; o roteador do App reage via popstate.

const LINKS: [string, string][] = [
  ['/admin', 'Times'],
  ['/admin/receita', 'Receita & Contas'],
  ['/admin/liveops', 'Live-ops'],
  ['/admin/carreira', 'Carreira'],
  ['/admin/lab', 'Laboratório'],
];

export function AdminNav({
  current,
  theme = readTheme(),
}: {
  current: string;
  theme?: string;
}) {
  const go = (path: string) => {
    if (path === current) return;
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  return (
    <div className="rtm-crm-shell crm-links" data-theme={theme}>
      <CrmBrand />
      {LINKS.map(([path, label]) => (
        <button
          key={path}
          aria-current={current === path ? 'page' : undefined}
          className={`crm-link${current === path ? ' on' : ''}`}
          onClick={() => go(path)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
