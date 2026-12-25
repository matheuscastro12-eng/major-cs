import { useEffect } from 'react';
import { useAccountStore, type Account } from '../../state/account';
import { CrmBrand } from './CrmBrand';
import { readTheme } from './theme';
/** Antes de o CRM abrir. Só quem é admin fica sabendo que ele existe: qualquer outra pessoa vai para a tela de entrar do jogo, sem ler nada daqui. */
export function CrmDoor({
  account,
  checking,
  leave,
}: {
  account?: Account | null;
  checking: boolean;
  leave?: () => void;
}) {
  const offline = useAccountStore((s) => s.status === 'offline'),
    admin = !!account?.admin,
    away = !checking && !admin && !(offline && !account),
    waiting = checking || away;
  useEffect(() => {
    if (away) location.replace('/#entrar');
  }, [away]);
  return (
    <div
      className="rtm-crm-shell crm-screen crm-center"
      data-theme={readTheme()}
    >
      <section>
        {admin && <CrmBrand />}
        <h1>
          {waiting
            ? 'Carregando…'
            : admin
              ? 'O CRM não abriu'
              : 'A página não abriu'}
        </h1>
        {!waiting && (
          <p>
            {offline
              ? 'O servidor de contas não respondeu.'
              : `${account?.email} é uma conta administradora, mas o servidor não liberou o acesso agora.`}
          </p>
        )}
        <div className="crm-tools">
          {!waiting && (
            <button className="primary" onClick={() => location.reload()}>
              Tentar de novo
            </button>
          )}
          {leave && <button onClick={leave}>Voltar ao jogo</button>}
        </div>
      </section>
    </div>
  );
}
