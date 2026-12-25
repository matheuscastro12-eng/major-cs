import { useCallback, useState } from 'react';
import type {
  FinanceData,
  Order,
  OrderFilter,
} from '../../state/adminAccounts';
import { date, loading, money, useApi, useLoad } from './api';
import { CrmAccountDrawer } from './CrmAccountDrawer';
import {
  count,
  methodName,
  num,
  orderMethod,
  orderStatus,
  sum,
  tierName,
} from './labels';
import { Bars, Chart, Drawer, Pager, Search, Stats } from './parts';
const filters: Record<OrderFilter, string> = {
  todos: 'Todos',
  resolver: 'A resolver',
  resgatar: 'Falta resgatar',
  entregue: 'Entregues',
  nao_pago: 'Não pagos',
};
const tone: Record<string, string> = {
  claimed: 'good',
  duplicate: 'issue',
  value_mismatch: 'issue',
};
/** Só quem tem conta compra coins e passe: sem ela no CRM, foi excluída. */
const who = (o: Order) => o.nick || (o.known ? 'Sem nick' : 'Conta excluída');
/** O servidor não devolve dinheiro nem entrega pedido: o que resta fazer é fora daqui, e a gaveta diz onde. */
function todo(o: Order) {
  const panel = o.method === 'stripe' ? 'do Stripe' : 'da Woovi',
    find = `no painel ${panel}, ${o.known ? 'pelo e-mail ou ' : ''}pela referência acima`;
  return (
    {
      pending: `Ninguém pagou esta cobrança.${o.known ? ' Se o pagamento entrar, o pedido é liberado sozinho.' : ''}`,
      paid: o.known
        ? 'O dinheiro entrou e a pessoa ainda não recebeu. A entrega acontece quando ela abre o Ultimate do site anterior.'
        : `O dinheiro entrou, mas não há mais quem resgate. Para devolver ${money(o.cents)}, procure ${find}.`,
      claimed: o.cents
        ? 'Nada. O pedido foi pago e entregue.'
        : 'Nada. Foi um presente, já entregue.',
      duplicate: `A pessoa já tinha pago este item em outro pedido, e nada foi liberado por este. Devolva ${money(o.cents)} ${find}.`,
      value_mismatch: `Entrou um valor diferente do pedido, e nada foi liberado. Veja quanto a pessoa pagou e devolva ${find}.`,
    }[o.status] ?? 'Situação desconhecida.'
  );
}
/** Dinheiro que entrou e não liberou nada. */
export function Unsettled({
  finance,
  label,
  go,
}: {
  finance: FinanceData;
  label: string;
  go: () => void;
}) {
  const n = finance.coins.attention?.length ?? 0;
  if (!n) return null;
  return (
    <section className="crm-row notice">
      <span>
        <b>Pagamentos para resolver</b>
        <br />
        {n === 1
          ? '1 pedido foi pago e não liberou nada. Fica fora da receita.'
          : `${num(n)} pedidos foram pagos e não liberaram nada. Ficam fora da receita.`}
      </span>
      <button onClick={go}>{label}</button>
    </section>
  );
}
function OrderDrawer({
  order: o,
  close,
  account,
}: {
  order: Order;
  close: () => void;
  account: () => void;
}) {
  return (
    <Drawer title="Detalhes do pedido" close={close}>
      <div className="crm-profile">
        <h1>{tierName(o.tier)}</h1>
        <code>
          {who(o)}
          {o.known && ` · ${o.email}`}
        </code>
        <div>
          <span className={tone[o.status]}>{orderStatus(o.status)}</span>
        </div>
      </div>
      <p>
        Valor · {money(o.cents)}
        <br />
        Método · {orderMethod(o)}
        {o.coins > 0 && (
          <>
            <br />
            Coins · {num(o.coins)}
          </>
        )}
        <br />
        Criado · {date(o.createdAt)}
        <br />
        Pago · {date(o.paidAt)}
        <br />
        Entregue · {date(o.claimedAt)}
      </p>
      <h2>Referência</h2>
      <code>{o.id}</code>
      <h2>O que fazer</h2>
      <p>{todo(o)}</p>
      {o.known ? (
        <button onClick={account}>Abrir a conta</button>
      ) : (
        <small>A conta desta pessoa foi excluída.</small>
      )}
    </Drawer>
  );
}
function Totals({ coins: c }: { coins: FinanceData['coins'] }) {
  const of = (pass: boolean) =>
    num(
      sum(
        c.byTier
          .filter((t) => t.tier.startsWith('pass-') === pass)
          .map((t) => t.orders),
      ),
    );
  return (
    <Stats
      label="Pedidos de coins e passe"
      stats={[
        {
          name: 'Receita de pedidos',
          value: money(c.revenueCents),
          sub: 'Coins e passe',
          main: true,
        },
        {
          name: 'Pedidos pagos',
          value: num(c.paidOrders),
          sub: `${of(false)} de coins · ${of(true)} de passe`,
        },
        {
          name: 'Coins vendidos',
          value: num(c.coinsSold),
          sub: 'Sem contar presentes',
        },
        {
          name: 'Compradores',
          value: num(c.buyers),
          sub: 'Pessoas diferentes',
        },
        {
          name: 'Não pagos',
          value: num(c.pendingOrders),
          sub: 'Cobrança criada, sem pagamento',
        },
      ]}
    />
  );
}
function Breakdown({ coins: c }: { coins: FinanceData['coins'] }) {
  const orders = (n: number) => count(n, 'pedido', 'pedidos');
  return (
    <div className="crm-split">
      <section>
        <h2>Receita de pedidos · 30 dias</h2>
        <Chart
          reais
          days={c.trend.map((d) => d.day)}
          series={[['Pedidos', c.trend.map((d) => d.cents)]]}
        />
      </section>
      <section>
        <h2>Por pacote</h2>
        <Bars
          max={c.revenueCents}
          rows={c.byTier.map((t) => ({
            name: tierName(t.tier),
            value: t.cents,
            shown: money(t.cents),
            sub: orders(t.orders),
          }))}
        />
        <h2>Por método</h2>
        <Bars
          max={c.revenueCents}
          rows={c.byMethod.map((m) => ({
            name: methodName(m.method),
            value: m.cents,
            shown: money(m.cents),
            sub: orders(m.orders),
          }))}
        />
      </section>
    </div>
  );
}
export function CrmOrders() {
  const api = useApi(),
    [query, search] = useState(''),
    [filter, set] = useState<OrderFilter>('todos'),
    [page, jump] = useState(1),
    [order, open] = useState<Order>(),
    [email, person] = useState(''),
    [v, refresh] = useState(0);
  const f = useLoad(
      useCallback(() => {
        void v;
        return api.getFinance(api.password());
      }, [api, v]),
    ),
    list = useLoad(
      useCallback(() => {
        void v;
        return api.listOrders(api.password(), {
          query,
          filter,
          page,
          pageSize: 20,
        });
      }, [api, query, filter, page, v]),
    );
  const pick = (next: OrderFilter) => {
    set(next);
    jump(1);
  };
  return (
    <>
      {f ? (
        <>
          <Unsettled finance={f} label="Ver quais" go={() => pick('resolver')} />
          <Totals coins={f.coins} />
        </>
      ) : (
        <p>{loading(f)}</p>
      )}
      <div className="crm-tools">
        <Search
          placeholder="Buscar e-mail, nick ou referência"
          find={(q) => {
            search(q);
            jump(1);
          }}
        />
        <div className="crm-tools filters">
          {(Object.keys(filters) as OrderFilter[]).map((id) => (
            <button
              key={id}
              className={filter === id ? 'on' : ''}
              onClick={() => pick(id)}
            >
              {filters[id]} <b>{list ? num(list.facets[id]) : '…'}</b>
            </button>
          ))}
        </div>
      </div>
      {list ? (
        <section className="crm-table">
          <div className="crm-grid">
            <b>Pessoa</b>
            <b>Produto</b>
            <b>Valor</b>
            <b>Data</b>
            <b>Situação</b>
          </div>
          {list.orders.map((o) => (
            <button className="crm-grid" key={o.id} onClick={() => open(o)}>
              <span>
                <b>{who(o)}</b>
                {o.known && <code>{o.email}</code>}
              </span>
              <span>
                {tierName(o.tier)}
                {o.coins > 0 && <small>{num(o.coins)} coins</small>}
              </span>
              <span>
                {money(o.cents)}
                <small>{orderMethod(o)}</small>
              </span>
              <span>
                {date(o.paidAt || o.createdAt)}
                <small>{o.paidAt ? 'Pagamento' : 'Criação'}</small>
              </span>
              <span className={tone[o.status]}>{orderStatus(o.status)}</span>
            </button>
          ))}
          <Pager page={list.page} jump={jump} />
        </section>
      ) : (
        loading(list)
      )}
      {f && <Breakdown coins={f.coins} />}
      {order && !email && (
        <OrderDrawer
          order={order}
          close={() => open(undefined)}
          account={() => person(order.email)}
        />
      )}
      {email && (
        <CrmAccountDrawer
          email={email}
          kpis={f?.kpis}
          close={() => {
            person('');
            open(undefined);
          }}
          changed={() => refresh((x) => x + 1)}
        />
      )}
    </>
  );
}
