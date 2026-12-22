import '../styles/rtm-crm.css';
import { LockKeyhole } from 'lucide-react';
import { readTheme } from './crm/theme';
import { useEffect, useState, type ReactNode } from 'react';
import { fetchAdminKey, type Account } from '../state/account';
import { ADMIN_RENEW_MS, adminSessionAlive } from '../state/adminSession';

const KEY = 'major-admin-unlocked-v1';
const PASS_KEY = 'major-admin-key-v1';

export function isAdminUnlocked(): boolean {
  // sessão vencida não destrava: as telas disparavam chamadas com ela, tomavam
  // 401 em série e trancavam o IP do admin por 15 min
  try {
    return (
      localStorage.getItem(KEY) === '1' &&
      (import.meta.env.DEV || localStorage.getItem(PASS_KEY) !== 'dev') &&
      adminSessionAlive(localStorage.getItem(PASS_KEY))
    );
  } catch {
    return false;
  }
}

// Credencial do CRM usada pelos endpoints de admin (enviada como body.password).
// É a SESSÃO de admin da conta (12h, "adm.…"), renovada a cada abertura do CRM via
// fetchAdminKey — não mais a ADMIN_PASSWORD (O0-16). Um valor antigo guardado
// (a senha mestra, de antes desta versão) é descartado na leitura.
export function adminPassword(): string {
  try {
    const v = localStorage.getItem(PASS_KEY) ?? '';
    if (v && v !== 'dev' && !v.startsWith('adm.')) {
      localStorage.removeItem(PASS_KEY);
      return '';
    }
    return v;
  } catch {
    return '';
  }
}

export function lockAdmin(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(PASS_KEY);
  } catch {
    /* sem storage */
  }
}

// Acesso ao CRM é por CONTA (account.admin) — não mais por senha/rota secreta. Conta
// admin destrava sozinha (troca o token pela chave do CRM). Não-admin vê "acesso
// restrito". Em dev local (sem backend) libera pra poder testar a UI do CRM.
export function AdminGate({
  account,
  ready = true,
  onExit,
  children,
}: {
  account?: Account | null;
  ready?: boolean;
  onExit?: () => void;
  children: ReactNode;
}) {
  const demo =
    import.meta.env.DEV &&
    /^\/admin\/(receita|acessos|financeiro)\/?$/.test(location.pathname) &&
    new URLSearchParams(window.location.search).get('demo') === '1';
  const [state, setState] = useState<'checking' | 'ok' | 'denied'>(() =>
    isAdminUnlocked() ? 'ok' : 'checking',
  );

  useEffect(() => {
    if (demo) return;
    if (!ready) {
      setState((s) => (s === 'ok' ? 'ok' : 'checking'));
      return;
    }
    let on = true;
    const isDev = import.meta.env.DEV;
    if (account?.admin) {
      // sessão de admin expira (12h): renova a cada abertura do CRM (sobrescreve a antiga).
      const renew = () =>
        fetchAdminKey().then((key) => {
          if (!on) return;
          if (key) {
            try {
              localStorage.setItem(KEY, '1');
              localStorage.setItem(PASS_KEY, key);
            } catch {
              /* sem storage */
            }
            setState('ok');
          } else if (isDev) {
            try {
              localStorage.setItem(KEY, '1');
              localStorage.setItem(PASS_KEY, 'dev');
            } catch {
              /* sem storage */
            }
            setState('ok');
          } else if (!isAdminUnlocked()) setState('denied'); // rede caiu, mas a sessão guardada ainda vale: segue
        });
      void renew();
      // aba aberta por mais de 12h perdia a sessão sem aviso
      const timer = setInterval(() => {
        void renew();
      }, ADMIN_RENEW_MS);
      return () => {
        on = false;
        clearInterval(timer);
      };
    } else if (isDev && !account) {
      // dev local sem /api: /me falha → sem conta. Libera pra testar a UI do CRM.
      try {
        localStorage.setItem(KEY, '1');
        localStorage.setItem(PASS_KEY, 'dev');
      } catch {
        /* sem storage */
      }
      setState('ok');
    } else {
      lockAdmin();
      setState('denied');
    }
    return () => {
      on = false;
    };
  }, [account, ready, demo]);

  if (demo || state === 'ok') return <>{children}</>;

  return (
    <div
      className="rtm-crm-shell crm-screen crm-center"
      data-theme={readTheme()}
    >
      <section>
        <LockKeyhole />
        <h1>
          {state === 'checking' ? 'Verificando acesso…' : 'Acesso restrito'}
        </h1>
        <p>
          Entre com uma conta administradora do Road to Major para acessar este
          painel.
        </p>
        {onExit && <button onClick={onExit}>Voltar ao jogo</button>}
      </section>
    </div>
  );
}
