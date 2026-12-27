import { useState, useCallback } from 'react';
import { useApi, useLoad, loading, date } from './crm/api';
import { readTheme } from './crm/theme';
export function BetaAccessCRM({ onExit }: { onExit: () => void }) {
  return (
    <div className="rtm-crm-shell crm-screen" data-theme={readTheme()}>
      <div className="crm-content">
        <button onClick={onExit}>Voltar</button>
        <h1>Fila Beta</h1>
        <CrmBeta />
      </div>
    </div>
  );
}
const statuses = {
  all: 'Todos',
  pending: 'Pendentes',
  approved: 'Aprovados',
  rejected: 'Recusados',
  none: 'Sem pedido',
};
export function CrmBeta() {
  const api = useApi(),
    [q, search] = useState(''),
    [filter, set] = useState('all'),
    [v, reload] = useState(0),
    [busy, lock] = useState(false);
  const rows = useLoad(
    useCallback(() => {
      void v;
      return api.listRequests(api.password());
    }, [api, v]),
  );
  async function decide(n: string, d: 'approve' | 'reject') {
    lock(true);
    if (await api.decideAccess(api.password(), n, d)) reload(v + 1);
    else alert('Falha ao salvar decisão.');
    lock(false);
  }
  const shown = rows?.filter(
    (r) =>
      (filter === 'all' || r.status === filter) &&
      r.nick.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <section>
      <div className="crm-tools">
        <input
          placeholder="Buscar nick"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {Object.entries(statuses)
          .slice(0, 4)
          .map(([s, l]) => (
            <button
              key={s}
              className={filter === s ? 'on' : ''}
              onClick={() => set(s)}
            >
              {l}
            </button>
          ))}
      </div>
      {!shown
        ? loading(rows)
        : shown.length === 0
          ? 'Nenhum pedido.'
          : shown.map((r) => (
              <div className="crm-row" key={r.nick}>
                <b>{r.nick}</b>
                <small>{date(r.created_at)}</small>
                {
                  {
                    pending: 'Pendente',
                    approved: 'Aprovado',
                    rejected: 'Recusado',
                    none: '—',
                  }[r.status]
                }
                <div className="crm-tools">
                  {r.status !== 'approved' && (
                    <button
                      disabled={busy}
                      onClick={() => decide(r.nick, 'approve')}
                    >
                      Aprovar
                    </button>
                  )}
                  {r.status !== 'rejected' && (
                    <button
                      disabled={busy}
                      onClick={() => decide(r.nick, 'reject')}
                    >
                      {r.status === 'approved' ? 'Revogar' : 'Recusar'}
                    </button>
                  )}
                </div>
              </div>
            ))}
    </section>
  );
}
