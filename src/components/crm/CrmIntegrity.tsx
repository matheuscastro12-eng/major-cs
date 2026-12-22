import { useCallback, useState } from 'react';
import type { RepairOp, RepairStep } from '../../state/adminAccounts';
import { loading, useApi, useLoad } from './api';
const descriptions = {
  registrar_pagos:
    'Registrar e-mails de contas Premium sem registro de pagamento',
  ativar_premium: 'Ativar Premium em contas com pagamento registrado',
  promover_pendentes: 'Criar contas para cadastros pendentes já pagos',
  limpar_pendentes: 'Excluir pendências duplicadas de contas Premium',
  inferir_metodo: 'Preencher método com evidência de pagamento',
  marcar_legacy: 'Marcar como legado quando não há evidência do método',
  corrigir_fundador: 'Remover título de fundador de contas sem Premium',
};
const all = Object.keys(descriptions) as RepairOp[];
export function Repairs({
  email,
  ops = all,
  changed,
}: {
  email?: string;
  ops?: RepairOp[];
  changed?: () => void;
}) {
  const api = useApi(),
    [selected, set] = useState<RepairOp[]>(ops.filter((o) => o !== 'marcar_legacy')),
    [plan, show] = useState<RepairStep[]>(),
    [busy, lock] = useState(false),
    [done, finish] = useState(false);
  async function run(apply: boolean) {
    if (
      apply &&
      (!plan ||
        !confirm(
          'Aplicar os reparos selecionados? O servidor recalcula os casos elegíveis ao aplicar.',
        ))
    )
      return;
    lock(true);
    const r = await api.repairAccounts(api.password(), {
      email,
      ops: selected,
      apply,
    });
    lock(false);
    show(apply ? r.done : r.plan);
    finish(apply && r.ok);
    if (!r.ok) alert(r.error || 'Falha no diagnóstico');
    else if (apply) changed?.();
  }
  return (
    <fieldset disabled={busy}>
      {ops.map((o) => (
        <label key={o}>
          <input
            type="checkbox"
            checked={selected.includes(o)}
            onChange={(e) => {
              set(
                e.target.checked
                  ? [...selected, o]
                  : selected.filter((x) => x !== o),
              );
              show(undefined);
            }}
          />
          {descriptions[o]}
        </label>
      ))}
      <button disabled={!selected.length} onClick={() => run(false)}>
        Simular diagnóstico
      </button>
      {plan && (
        <>
          <h2>{done ? 'Reparos aplicados' : 'Plano de reparo'}</h2>
          {plan.map((s) => (
            <details key={s.op} open={!!email}>
              <summary>
                {s.count} · {descriptions[s.op]}
              </summary>
              {s.emails.map((e) => (
                <code key={e}>{e}</code>
              ))}
            </details>
          ))}
          {!done && plan.some((s) => s.count > 0) && (
            <button className="primary" onClick={() => run(true)}>
              Aplicar reparos selecionados
            </button>
          )}
        </>
      )}
    </fieldset>
  );
}
export function CrmIntegrity() {
  const api = useApi(),
    [v, reload] = useState(0),
    [busy, lock] = useState(false),
    [id, set] = useState('');
  const rank = useLoad(
    useCallback(() => api.getRankingIntegrity(api.password()), [api]),
  );
  const wl = useLoad(
    useCallback(() => {
      void v;
      return api.getWlBoard(api.password(), id || undefined);
    }, [api, id, v]),
  );
  return (
    <>
      <section>
        <h2>Diagnóstico de contas</h2>
        <Repairs />
      </section>
      <section>
        <h2>Integridade do ranking PvP</h2>
        {rank ? (
          <>
            <p>
              {rank.matches.total} partidas · {rank.matches.conflicts} conflitos
              ({rank.matches.conflicts7} em 7 dias) · {rank.stalePending}{' '}
              pendências antigas
            </p>
            {rank.conflicts.map((c) => (
              <details key={c.code}>
                <summary>{c.code}</summary>
                {c.reports.map((r) => (
                  <code key={r.email}>
                    {r.nick} · {r.email} · {r.won ? 'Vitória' : 'Derrota'}
                  </code>
                ))}
              </details>
            ))}
            {rank.offenders.map((o) => (
              <p key={o.email}>
                {o.nick} · {o.conflicts} conflitos
              </p>
            ))}
          </>
        ) : (
          loading(rank)
        )}
      </section>
      <section>
        <h2>Major da Semana · Weekend League</h2>
        <form
          className="crm-tools"
          onSubmit={(e) => {
            e.preventDefault();
            set(String(new FormData(e.currentTarget).get('id')).trim());
          }}
        >
          <input name="id" placeholder="ID da semana (vazio = atual)" />
          <button>Consultar</button>
        </form>
        {wl ? (
          <>
            <p>
              {wl.windowId} · {wl.window.open ? 'Em andamento' : 'Fechada'}
            </p>
            {wl.board.map((r) => (
              <div className="crm-row" key={r.email}>
                #{r.rank} {r.nick} · {r.division} · {r.wins}V {r.losses}D ·{' '}
                {r.prize} coins {r.paid && '✓ pago'}
              </div>
            ))}
            <button
              disabled={busy || !wl.board.length}
              onClick={async () => {
                const force = wl.window.open && wl.window.id === wl.windowId;
                if (
                  !confirm(
                    (force
                      ? 'Forçar pagamento com a liga aberta'
                      : 'Pagar prêmios') +
                      ' · ' +
                      wl.windowId +
                      '?',
                  )
                )
                  return;
                lock(true);
                const r = await api.settleWl(
                  api.password(),
                  wl.windowId,
                  force,
                );
                lock(false);
                alert(r.ok ? 'Processados · ' + r.paid?.length : r.error);
                reload(v + 1);
              }}
            >
              Distribuir prêmios
            </button>
          </>
        ) : (
          loading(wl)
        )}
      </section>
    </>
  );
}
