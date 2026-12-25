import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { date, loading, money, useApi, useLoad } from './api';
import type {
  AccountsKpis,
  ActionOutcome,
  PaymentMethod,
} from '../../state/adminAccounts';
import { Repairs } from './CrmIntegrity';
import {
  issueName,
  methodName,
  num,
  orderStatus,
  saveName,
  status,
  tierName,
} from './labels';
const METHODS: PaymentMethod[] = ['pix', 'stripe', 'admin', 'legacy'];
const chosen = (m: PaymentMethod) =>
  m === 'legacy' ? 'Legado, sem prova' : methodName(m);
export function CrmAccountDrawer({
  email,
  kpis,
  close,
  changed,
}: {
  email: string;
  kpis?: AccountsKpis;
  close: () => void;
  changed: () => void;
}) {
  const api = useApi(),
    ref = useRef<HTMLDialogElement>(null),
    [v, reload] = useState(0),
    [busy, lock] = useState(false),
    [msg, say] = useState('');
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const d = useLoad(
      useCallback(() => {
        void v;
        return api.getAccountDetails(api.password(), email);
      }, [api, email, v]),
    ),
    a = d?.account;
  function update() {
    changed();
    reload(v + 1);
  }
  async function run(
    label: string,
    fn: () => Promise<ActionOutcome>,
    gone = false,
  ) {
    if (!confirm(label + ' · ' + email + '?')) return;
    lock(true);
    const r = await fn();
    lock(false);
    say(
      r.ok
        ? r.applied === false
          ? 'Alteração reservada até o cadastro.'
          : 'Alteração salva.'
        : r.error || 'Falha ao salvar.',
    );
    if (!r.ok) return;
    if (gone) {
      changed();
      close();
    } else update();
  }
  const pass = api.password;
  // O servidor recusa estas trocas: em vez de um botão que só responde erro, a gaveta diz por quê.
  const premium = a?.paid || a?.kind === 'pago_sem_conta',
    seats = !!kpis && kpis.vagasFundadorUsadas < kpis.limiteFundador,
    onlyAdmin = !!a?.isAdmin && kpis?.admins === 1,
    canRevoke = !a?.isAdmin,
    canFound = !!a?.paid && (a.founderNo !== null || seats),
    // sem conta nem cadastro, quem perde o acesso some da lista: a gaveta fecha junto
    leaves = a?.kind === 'pago_sem_conta' && !a.pendingAt;
  return (
    <dialog aria-label="Detalhes da conta" ref={ref} onCancel={close}>
      <div className="crm-row">
        <h2>Detalhes da conta</h2>
        <button aria-label="Fechar" onClick={close}>
          <X />
        </button>
      </div>
      {!a && <code>{email}</code>}
      <p role="status">{msg}</p>
      {!a || !d ? (
        loading(d)
      ) : (
        <fieldset disabled={busy}>
          <div className="crm-profile">
            <h1>{a.nick || 'Sem nick'}</h1>
            <code>{email}</code>
            <div>
              <span>{status(a)}</span>
              {a.isFounder && (
                <span className="crm-rank">Fundador #{a.founderNo ?? '—'}</span>
              )}
              {a.isAdmin && <span>Admin</span>}
            </div>
          </div>
          <p>
            Cadastro · {date(a.created_at || a.pendingAt)}
            <br />
            Pagamento · {date(a.paidAt)}
            <br />
            Última atividade · {date(a.lastActiveAt)}
          </p>
          {a.kind === 'conta' && (
            <>
              <form
                className="crm-tools"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = String(new FormData(e.currentTarget).get('nick'));
                  void run('Salvar nick ' + n, () =>
                    api.setAccountNick(pass(), email, n),
                  );
                }}
              >
                <input
                  name="nick"
                  placeholder="Nick"
                  defaultValue={a.nick || ''}
                  required
                />
                <button>Salvar nick</button>
              </form>
              {a.paid && (
                <label>
                  Método{' '}
                  <select
                    value={a.paymentMethod || ''}
                    onChange={(e) => {
                      const m = e.target.value as PaymentMethod;
                      void run('Alterar método para ' + chosen(m), () =>
                        api.setAccountMethod(pass(), email, m),
                      );
                    }}
                  >
                    <option disabled value="">
                      {methodName(a.method)}
                    </option>
                    {METHODS.map((m) => (
                      <option key={m} value={m}>
                        {chosen(m)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          <code>{a.stripeRef || 'Sem referência Stripe'}</code>
          <button
            onClick={async () => {
              const r = await api.lookupStripe(pass(), email);
              say(
                r.found
                  ? [
                      'Pago no Stripe',
                      ((r.amount ?? 0) / 100).toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: r.currency || 'BRL',
                      }),
                      date(
                        r.created
                          ? new Date(r.created * 1000).toISOString()
                          : null,
                      ),
                      r.sessionId,
                    ].join(' · ')
                  : r.error || 'O Stripe não tem pagamento deste e-mail.',
              );
            }}
          >
            Consultar Stripe
          </button>
          <h2>Integridade</h2>
          {a.issues.map((i) => (
            <p
              key={i.code}
              className={i.severity === 'erro' ? 'issue' : undefined}
            >
              {issueName(i.code)}
            </p>
          ))}
          {!a.issues.length && 'Sem alertas'}
          {d.repairs.length > 0 && (
            <Repairs email={email} ops={d.repairs} changed={update} />
          )}
          <h2>Saves na nuvem ({d.saves.length})</h2>
          {d.saves.map((s) => (
            <p key={s.slot}>
              {saveName(s.slot)} ·{' '}
              {s.deleted ? 'Excluído' : num(Math.ceil(s.bytes / 1024)) + ' KB'}{' '}
              · {date(s.updatedAt)}
            </p>
          ))}
          <h2>Sessões de pagamento ({d.paymentSessions.length})</h2>
          {d.paymentSessions.map((s) => (
            <code key={s.sessionId}>
              {s.sessionId} · {date(s.createdAt)}
            </code>
          ))}
          <h2>Pedidos de coins e passe ({d.orders.length})</h2>
          {d.orders.map((o, i) => (
            <p key={i}>
              {[
                tierName(o.tier),
                money(o.cents),
                methodName(o.method),
                orderStatus(o.status),
                date(o.at),
              ].join(' · ')}
            </p>
          ))}
          <h2>Administração</h2>
          <div className="crm-tools">
            {(
              [
                [
                  !premium || canRevoke,
                  premium ? 'Revogar Premium' : 'Conceder Premium',
                  () =>
                    premium
                      ? api.revokeAccess(pass(), email)
                      : api.grantAccess(pass(), email),
                ],
                [
                  a.isFounder || canFound,
                  (a.isFounder ? 'Desativar' : 'Ativar') + ' Fundador',
                  () => api.setAccountFounder(pass(), email, !a.isFounder),
                ],
                [
                  a.isAdmin ? !onlyAdmin : a.paid,
                  (a.isAdmin ? 'Desativar' : 'Ativar') + ' Admin',
                  () => api.setAccountAdmin(pass(), email, !a.isAdmin),
                ],
              ] as const
            )
              .filter(([can]) => can)
              .map(([, l, f]) => (
                <button key={l} onClick={() => run(l, f, leaves)}>
                  {l}
                </button>
              ))}
          </div>
          {premium && !canRevoke && (
            <small>
              {onlyAdmin
                ? 'É o único admin: promova outra conta antes de tirar o cargo ou o Premium.'
                : 'Para revogar o Premium, tire antes o cargo de admin.'}
            </small>
          )}
          {a.kind === 'conta' && !a.paid && (
            <small>Fundador e Admin precisam de Premium.</small>
          )}
          {kpis && a.paid && !a.isFounder && !canFound && (
            <small>As vagas de Fundador acabaram.</small>
          )}
          {(a.kind === 'conta' || a.pendingAt) && (
            <form
              className="crm-tools"
              onSubmit={(e) => {
                e.preventDefault();
                const pw = String(new FormData(e.currentTarget).get('pw'));
                void run('Definir nova senha', () =>
                  api.setUserPassword(pass(), email, pw),
                );
              }}
            >
              <input
                minLength={6}
                type="password"
                autoComplete="new-password"
                name="pw"
                required
                placeholder="Nova senha"
              />
              <button>Definir senha</button>
            </form>
          )}
        </fieldset>
      )}
    </dialog>
  );
}
