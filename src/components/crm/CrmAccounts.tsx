import { useCallback, useState } from 'react';
import { ArrowDown, ArrowUp, UserPlus } from 'lucide-react';
import type {
  AccountFilter,
  AccountIssue,
  AccountSort,
} from '../../state/adminAccounts';
import { loading, useApi, useList } from './api';
import { CrmAccountDrawer } from './CrmAccountDrawer';
import { count, methodName, num, relative, status } from './labels';
import { Pager, Search } from './parts';
const filters = {
  todos: 'Todos',
  premium: 'Premium',
  gratuito: 'Gratuitas',
  fundador: 'Fundadores',
  pos_lancamento: 'Pós-lançamento',
  admin: 'Admins',
  pendente: 'Pendentes',
  sem_conta: 'Pagos s/ conta',
  sem_nick: 'Sem nick',
  sem_metodo: 'Sem método',
  inconsistente: 'Inconsistentes',
};
/** Quem são, e o que falta acertar. */
const FILTERS: [string, AccountFilter[]][] = [
  ['Quem', ['todos', 'premium', 'pos_lancamento', 'fundador', 'gratuito', 'pendente', 'admin']],
  ['A revisar', ['sem_conta', 'inconsistente', 'sem_metodo', 'sem_nick']],
];
const sorts = {
  created_at: 'Mais recentes',
  last_active: 'Última atividade',
  email: 'E-mail',
  nick: 'Nick',
  status: 'Status',
  founder_no: 'Fundador #',
};
/** Vermelho só para o que o filtro Inconsistentes conta; o resto é aviso. */
function Integrity({ issues }: { issues: AccountIssue[] }) {
  const errors = issues.filter((i) => i.severity === 'erro').length;
  if (errors)
    return <span className="issue">{count(errors, 'alerta', 'alertas')}</span>;
  if (issues.length)
    return <span>{count(issues.length, 'aviso', 'avisos')}</span>;
  return <span className="good">OK</span>;
}
export function CrmAccounts({
  start,
  version,
  drawer,
  close,
}: {
  /** filtro com que a aba abre */
  start?: string;
  version: number;
  drawer: boolean;
  close: () => void;
}) {
  const api = useApi(),
    [query, search] = useState(''),
    [filter, set] = useState<AccountFilter>(
      start && start in filters ? (start as AccountFilter) : 'todos',
    ),
    [sort, order] = useState<AccountSort>('created_at'),
    [desc, reverse] = useState(true),
    [page, jump] = useState(1),
    [email, open] = useState(''),
    [v, refresh] = useState(0);
  const { data, busy } = useList(
    useCallback(() => {
      void v;
      void version;
      return api.listAccounts(api.password(), {
        query,
        filter,
        sort,
        dir: desc ? 'desc' : 'asc',
        page,
        pageSize: 20,
      });
    }, [api, query, filter, sort, desc, page, v, version]),
  );
  const selected = email || (drawer ? data?.accounts[0]?.email : '');
  async function grant() {
    const e = prompt('E-mail para acesso Premium')?.trim();
    if (!e || !confirm('Conceder Premium para ' + e + '?')) return;
    const r = await api.grantAccess(api.password(), e, 'admin');
    alert(
      !r.ok
        ? r.error
        : r.applied
          ? 'Acesso concedido.'
          : 'Acesso reservado até o cadastro.',
    );
    refresh(v + 1);
  }
  return (
    <>
          <div className="crm-tools">
            <Search
              placeholder="Buscar e-mail ou nick"
              find={(q) => {
                search(q);
                jump(1);
              }}
            />
            <select
              aria-label="Ordenação"
              value={sort}
              onChange={(e) => {
                order(e.target.value as AccountSort);
                jump(1);
              }}
            >
              {Object.entries(sorts).map(([id, n]) => (
                <option key={id} value={id}>
                  {n}
                </option>
              ))}
            </select>
            <button
              aria-label={desc ? 'Decrescente' : 'Crescente'}
              onClick={() => {
                reverse(!desc);
                jump(1);
              }}
            >
              {desc ? <ArrowDown /> : <ArrowUp />}
            </button>
            <button className="primary" onClick={grant}>
              <UserPlus />
              Conceder acesso
            </button>
          </div>
          {FILTERS.map(([group, ids]) => (
            <div key={group} className="crm-tools filters" role="group" aria-label={group}>
              <small>{group}</small>
              {ids.map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  className={filter === f ? 'on' : ''}
                  onClick={() => {
                    set(f);
                    jump(1);
                  }}
                >
                  {filters[f]} <b>{data ? num(data.facets[f]) : '…'}</b>
                </button>
              ))}
            </div>
          ))}
          {data ? (
            <section className={'crm-table' + (busy ? ' busy' : '')}>
              <div className="crm-grid">
                <b>Conta</b>
                <b>Plano / Status</b>
                <b>Método</b>
                <b>Atividade & Saves</b>
                <b>Integridade</b>
              </div>
              {data.accounts.map((a) => (
                <button
                  className="crm-grid"
                  key={a.email}
                  onClick={() => open(a.email)}
                >
                  <span>
                    <b>{a.nick || 'Sem nick'}</b>
                    <code>{a.email}</code>
                  </span>
                  <span>
                    <span className={a.paid ? 'crm-rank' : undefined}>{status(a)}</span>
                    <small>
                      {a.isFounder && (
                        <span className="crm-rank">
                          Fundador #{a.founderNo ?? '—'}
                        </span>
                      )}{' '}
                      {a.isAdmin && <span className="crm-rank">Admin</span>}
                    </small>
                  </span>
                  <span>{methodName(a.method)}</span>
                  <span>
                    {relative(a.lastActiveAt)}
                    <small>{count(a.savesCount, 'save', 'saves')}</small>
                  </span>
                  <Integrity issues={a.issues} />
                </button>
              ))}
              <Pager page={data.page} jump={jump} />
            </section>
          ) : (
            loading(data)
          )}
      {selected && (
        <CrmAccountDrawer
          email={selected}
          kpis={data?.kpis}
          close={() => {
            open('');
            close();
          }}
          changed={() => {
            open(selected);
            refresh((x) => x + 1);
          }}
        />
      )}
    </>
  );
}
