import { useCallback, useState } from 'react';
import type { RepairOp, RepairStep } from '../../state/adminAccounts';
import { date, loading, useApi, useLoad } from './api';
import { count, num } from './labels';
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
                {num(s.count)} · {descriptions[s.op]}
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
/** Quem traz muitos pagantes no mesmo código: é aqui que se confere se são pessoas diferentes. */
function Referrals() {
  const api = useApi(),
    data = useLoad(useCallback(() => api.getReferrals(api.password()), [api]));
  if (!data) return loading(data);
  if (data.off) return <p>Desligada: a migration da indicação ainda não rodou.</p>;
  if (!data.codes.length) return <p>Ninguém entrou por indicação ainda.</p>;
  return data.codes.map((c) => (
    <details key={c.code}>
      <summary>
        {c.reviewAt || c.paid >= data.reviewAt ? 'Conferir · ' : ''}
        {c.code} · {count(c.paid, 'pagante', 'pagantes')}
      </summary>
      <code>
        {c.email} · {count(c.invited, 'cadastro', 'cadastros')} ·{' '}
        {count(c.gifts, 'presente dado', 'presentes dados')} · conta ganha:{' '}
        {date(c.rewardedAt)}
      </code>
    </details>
  ));
}
export function CrmIntegrity() {
  const api = useApi();
  const rank = useLoad(
    useCallback(() => api.getRankingIntegrity(api.password()), [api]),
  );
  return (
    <>
      <section>
        <h2>Diagnóstico de contas</h2>
        <Repairs />
      </section>
      <section>
        <h2>Indicação de amigos</h2>
        <Referrals />
      </section>
      <section>
        <h2>Integridade do ranking PvP</h2>
        {rank ? (
          <>
            <p>
              {count(rank.matches.total, 'partida', 'partidas')} ·{' '}
              {count(rank.matches.conflicts, 'conflito', 'conflitos')} (
              {num(rank.matches.conflicts7)} em 7 dias) ·{' '}
              {count(rank.stalePending, 'pendência antiga', 'pendências antigas')}
            </p>
            {rank.conflicts.map((c) => (
              <details key={c.code}>
                <summary>
                  {c.code} · {date(c.at)}
                </summary>
                {c.reports.map((r) => (
                  <code key={r.email}>
                    {r.nick} · {r.email} · {r.won ? 'Vitória' : 'Derrota'}
                  </code>
                ))}
              </details>
            ))}
            {rank.offenders.map((o) => (
              <p key={o.email}>
                {o.nick} · {count(o.conflicts, 'conflito', 'conflitos')}
              </p>
            ))}
          </>
        ) : (
          loading(rank)
        )}
      </section>
    </>
  );
}
