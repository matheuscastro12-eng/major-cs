import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { date, loading, money, useApi, useLoad } from './api';
import type { ActionOutcome, PaymentMethod } from '../../state/adminAccounts';
import { Repairs } from './CrmIntegrity';
import { status } from './CrmAccounts';
export function CrmAccountDrawer({
  email,
  close,
  changed,
}: {
  email: string;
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
  async function run(label: string, fn: () => Promise<ActionOutcome>) {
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
    if (r.ok) update();
  }
  const pass = api.password;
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
              <label>
                Método{' '}
                <select
                  value={a.paymentMethod || ''}
                  onChange={(e) => {
                    const m = e.target.value as PaymentMethod;
                    void run('Alterar método para ' + m, () =>
                      api.setAccountMethod(pass(), email, m),
                    );
                  }}
                >
                  <option disabled value="">
                    {a.method || 'Sem método'}
                  </option>
                  {['pix', 'stripe', 'admin', 'legacy'].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <code>{a.stripeRef || 'Sem referência Stripe'}</code>
          <button
            onClick={async () => {
              const r = await api.lookupStripe(pass(), email);
              say(
                r.found
                  ? [
                      r.sessionId,
                      r.paymentStatus,
                      (r.amount ?? 0) / 100,
                      r.currency,
                    ].join(' · ')
                  : r.error || 'Pagamento não encontrado.',
              );
            }}
          >
            Consultar Stripe
          </button>
          <h2>Integridade</h2>
          {a.issues.map((i) => (
            <p key={i.code}>
              {i.severity} · {i.code.replaceAll('_', ' ')}
            </p>
          ))}
          {!a.issues.length && 'Sem alertas'}
          {d.repairs.length > 0 && (
            <Repairs email={email} ops={d.repairs} changed={update} />
          )}
          <h2>Saves na nuvem ({d.saves.length})</h2>
          {d.saves.map((s) => (
            <p key={s.slot}>
              {s.slot} · {s.bytes} bytes · {date(s.updatedAt)}{' '}
              {s.deleted && 'Excluído'}
            </p>
          ))}
          <h2>Sessões de pagamento ({d.paymentSessions.length})</h2>
          {d.paymentSessions.map((s) => (
            <code key={s.sessionId}>
              {s.sessionId} · {date(s.createdAt)}
            </code>
          ))}
          <h2>Pedidos de coins ({d.orders.length})</h2>
          {d.orders.map((o, i) => (
            <p key={i}>
              {o.tier} · {o.coins} coins · {money(o.cents)} · {o.method} ·{' '}
              {o.status} · {date(o.at)}
            </p>
          ))}
          <h2>Administração</h2>
          <div className="crm-tools">
            {(
              [
                [
                  a.paid || a.kind === 'pago_sem_conta'
                    ? 'Revogar Premium'
                    : 'Conceder Premium',
                  () =>
                    a.paid || a.kind === 'pago_sem_conta'
                      ? api.revokeAccess(pass(), email)
                      : api.grantAccess(pass(), email),
                ],
                [
                  (a.isFounder ? 'Desativar' : 'Ativar') + ' Fundador',
                  () => api.setAccountFounder(pass(), email, !a.isFounder),
                ],
                [
                  (a.isAdmin ? 'Desativar' : 'Ativar') + ' Admin',
                  () => api.setAccountAdmin(pass(), email, !a.isAdmin),
                ],
              ] as const
            )
              .slice(0, a.kind === 'conta' ? 3 : 1)
              .map(([l, f]) => (
                <button key={l} onClick={() => run(l, f)}>
                  {l}
                </button>
              ))}
          </div>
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
