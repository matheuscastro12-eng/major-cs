import { useCallback, useState, type CSSProperties } from 'react';
import type { AccountsList, RevenueData } from '../../state/adminAccounts';
import { loading, money, useApi, useLoad } from './api';
import { count, methodName, num, sourceName } from './labels';
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
/** Uma faixa de números. `main` é o que a faixa quer dizer. */
function Stats({
  label,
  stats,
}: {
  label: string;
  stats: { name: string; value: string; sub: string; main?: boolean }[];
}) {
  return (
    <section
      className="crm-stats"
      aria-label={label}
      style={{ '--cols': stats.length } as CSSProperties}
    >
      {stats.map((s) => (
        <div key={s.name} className={s.main ? 'crm-achievement' : undefined}>
          <small>{s.name}</small>
          <strong>{s.value}</strong>
          <small>{s.sub}</small>
        </div>
      ))}
    </section>
  );
}
function Chart({
  days,
  series,
}: {
  days: string[];
  /** nome, um valor por dia e quanto deu no período */
  series: [string, number[], string][];
}) {
  const max = Math.max(1, ...series.flatMap((s) => s[1])),
    colors = ['var(--t-blue)', 'var(--t-ok)', 'var(--t-danger)'];
  const label = (d: string) => d?.slice(5, 10).split('-').reverse().join('/');
  return (
    <>
      <div className="crm-tools">
        {series.map(([n, , total], i) => (
          <span
            key={n}
            style={{ borderLeft: '10px solid ' + colors[i], paddingLeft: 6 }}
          >
            {n} <b>{total}</b>
          </span>
        ))}
      </div>
      <svg
        viewBox="0 0 520 210"
        width="100%"
        role="img"
        aria-label={series.map((s) => s[0]).join(', ')}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <path
              d={'M48 ' + (178 - f * 160) + 'h462'}
              stroke="var(--t-line-subtle)"
            />
            <text x="42" textAnchor="end" y={182 - f * 160} fill="currentColor">
              {Math.round(max * f)}
            </text>
          </g>
        ))}
        {series.map(([n, values], i) => (
          <polyline
            key={n}
            fill="none"
            stroke={colors[i]}
            strokeWidth="2.4"
            strokeLinejoin="round"
            points={values
              .map((v, j) =>
                [
                  48 + (j * 462) / Math.max(days.length - 1, 1),
                  178 - (v * 160) / max,
                ].join(','),
              )
              .join(' ')}
          />
        ))}
        {days.map((d, i) => {
          const x = 48 + (i * 462) / Math.max(days.length - 1, 1);
          return (
            <g key={d}>
              {(i === 0 ||
                i === days.length - 1 ||
                i === Math.floor(days.length / 2)) && (
                <text x={x - 9} y="202" textAnchor="middle" fill="currentColor">
                  {label(d)}
                </text>
              )}
              <rect
                x={x - 230 / days.length}
                width={462 / days.length}
                height="180"
                fill="transparent"
              >
                <title>
                  {label(d)} ·{' '}
                  {series.map(([n, vs]) => n + ' ' + vs[i]).join(' · ')}
                </title>
              </rect>
            </g>
          );
        })}
      </svg>
    </>
  );
}
export function Overview({
  data,
  diagnose,
}: {
  data: AccountsList;
  diagnose: () => void;
}) {
  const { kpis: k, trend: t = [] } = data,
    r = k.receita,
    total = sum(k.porMetodo.map((m) => m.n));
  return (
    <>
      <Stats
        label="Contas"
        stats={[
          {
            name: 'Total de contas',
            value: num(k.totalContas),
            sub: count(k.gratuitas, 'gratuita', 'gratuitas'),
          },
          {
            name: 'Premium ativos',
            value: num(k.premiumAtivos),
            sub: num(k.conversaoPct) + '% de conversão',
          },
          {
            name: 'Fundadores',
            value: num(k.fundadores) + ' / ' + num(k.limiteFundador),
            sub: 'Vagas usadas · ' + num(k.vagasFundadorUsadas),
            main: true,
          },
          {
            name: 'Ativos',
            value: num(k.ativos7d) + ' / ' + num(k.ativos30d),
            sub: '7 dias / 30 dias',
          },
          {
            name: 'Pendentes',
            value: num(k.pendentes),
            sub: 'Cadastro feito, sem pagamento',
          },
        ]}
      />
      <Stats
        label="Receita"
        stats={[
          {
            name: 'Receita total',
            value: money(r.totalCents),
            sub: 'Contas, coins e passe',
            main: true,
          },
          {
            name: 'Contas',
            value: money(r.contasCents),
            sub:
              money(r.confirmadaCents) +
              ' confirmados' +
              (r.estimadaCents
                ? ' · ' + money(r.estimadaCents) + ' pelo preço de hoje'
                : ''),
          },
          {
            name: 'Coins',
            value: money(r.coinsCents),
            sub: count(r.pedidosCoins, 'pedido pago', 'pedidos pagos'),
          },
          {
            name: 'Passe',
            value: money(r.passeCents),
            sub: count(r.pedidosPasse, 'pedido pago', 'pedidos pagos'),
          },
        ]}
      />
      <div className="crm-split">
        <section>
          <h2>Movimento dos últimos 30 dias</h2>
          {t.length ? (
            <Chart
              days={t.map((d) => d.day)}
              series={[
                [
                  'Cadastros',
                  t.map((d) => d.signups),
                  num(sum(t.map((d) => d.signups))),
                ],
                [
                  'Vendas',
                  t.map((d) => d.sales),
                  num(sum(t.map((d) => d.sales))),
                ],
              ]}
            />
          ) : (
            'Sem histórico'
          )}
        </section>
        <section>
          <h2>Métodos de pagamento</h2>
          <small>
            {num(total)} com pagamento ou cortesia
            {k.pagosSemConta > 0 && `, ${num(k.pagosSemConta)} ainda sem conta`}
          </small>
          {['pix', 'stripe', 'admin', 'desconhecido'].map((m) => {
            const n = k.porMetodo.find((r) => r.method === m)?.n ?? 0;
            return (
              <div key={m}>
                <div className="crm-row">
                  {methodName(m)}
                  <b>{num(n)}</b>
                </div>
                <progress value={n} max={total || 1} />
              </div>
            );
          })}
        </section>
      </div>
      {(k.inconsistentes > 0 || k.pagosSemConta > 0) && (
        <section className="crm-row notice">
          <span>
            <b>Revisão necessária</b>
            <br />
            {k.inconsistentes} inconsistências · {k.pagosSemConta} pagamentos
            sem conta
          </span>
          <button onClick={diagnose}>Abrir Diagnóstico</button>
        </section>
      )}
    </>
  );
}
const share = (n: number, of: number) =>
  of > 0 ? num(Math.round((1000 * n) / of) / 10) + '%' : '—';
/** Do site à compra, e de onde veio quem viu a oferta. Uma pessoa conta uma vez por dia em cada passo. */
function Funnel({ data: { days, visitorsAvailable, funnel } }: { data: RevenueData }) {
  if (!funnel?.available || !visitorsAvailable)
    return (
      <section>
        <h2>Funil de conversão · 28 dias</h2>
        Telemetria indisponível
      </section>
    );
  const month = days.slice(-28),
    of = (type: string, src?: string) =>
      sum(
        funnel.days
          .filter((d) => d.type === type && (!src || d.src === src))
          .map((d) => d.n),
      ),
    visitors = sum(month.map((d) => d.visitors)),
    views = of('paywall_view'),
    opens = of('checkout_open'),
    bought = sum(month.map((d) => d.vitPix + d.vitStripe + d.vitOther));
  const steps: [string, number, string][] = [
    ['Visitaram o site', visitors, 'soma dos visitantes de cada dia'],
    ['Viram a oferta', views, share(views, visitors) + ' de quem visitou'],
    ['Abriram o pagamento', opens, share(opens, views) + ' de quem viu'],
    ['Compraram a conta', bought, share(bought, opens) + ' de quem abriu'],
  ];
  const sources = [...new Set(funnel.days.map((d) => d.src))]
    .map((src) => ({
      src,
      views: of('paywall_view', src),
      opens: of('checkout_open', src),
    }))
    .sort((a, b) => b.views - a.views || b.opens - a.opens);
  return (
    <>
      <section>
        <h2>Funil de conversão · 28 dias</h2>
        {steps.map(([name, n, sub]) => (
          <div key={name}>
            <div className="crm-row">
              <span>
                {name}
                <small>{sub}</small>
              </span>
              <b>{num(n)}</b>
            </div>
            <progress
              aria-label={name}
              value={n}
              max={Math.max(1, ...steps.map((s) => s[1]))}
            />
          </div>
        ))}
      </section>
      <section>
        <h2>Origem de quem viu a oferta · 28 dias</h2>
        {sources.length ? (
          <table>
            <thead>
              <tr>
                <th>Origem</th>
                <th className="num">Viram a oferta</th>
                <th className="num">Abriram o pagamento</th>
                <th className="num">Abriram, de quem viu</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <tr key={s.src}>
                  <td title={s.src}>{sourceName(s.src)}</td>
                  <td className="num">{num(s.views)}</td>
                  <td className="num">{num(s.opens)}</td>
                  <td className="num">{share(s.opens, s.views)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          'Ninguém viu a oferta nesses dias.'
        )}
      </section>
    </>
  );
}
const PRODUCTS: Record<string, string> = {
  contas: 'Contas',
  coins: 'Coins',
  passe: 'Passe',
};
const order = (o: { product: string }) =>
  Object.keys(PRODUCTS).indexOf(o.product);
export function CrmRevenue() {
  const api = useApi(),
    [windowSize, set] = useState(30);
  const r = useLoad(useCallback(() => api.getRevenue(api.password()), [api])),
    f = useLoad(useCallback(() => api.getFinance(api.password()), [api]));
  if (!r) return <p>{loading(r)}</p>;
  const days = r.days.slice(-windowSize),
    vit = days.map((d) => d.vitCents),
    estimated = sum(days.map((d) => d.vitEstCents)),
    coins = days.map((d) => d.coinsCents),
    pass = days.map((d) => d.passeCents);
  return (
    <>
      <section>
        <div className="crm-row">
          <h2>Receita diária · {money(sum([...vit, ...coins, ...pass]))}</h2>
          <div className="crm-tools">
            {[7, 30, 60].map((n) => (
              <button
                key={n}
                className={windowSize === n ? 'on' : ''}
                onClick={() => set(n)}
              >
                {n}d
              </button>
            ))}
          </div>
        </div>
        <Chart
          days={days.map((d) => d.day)}
          series={[
            ['Contas', vit.map((n) => n / 100), money(sum(vit))],
            ['Coins', coins.map((n) => n / 100), money(sum(coins))],
            ['Passe', pass.map((n) => n / 100), money(sum(pass))],
          ]}
        />
        <small>
          Em reais, sem cortesias.
          {estimated > 0 &&
            ` ${money(estimated)} são contas vendidas antes de o valor pago ser gravado: valem o preço de hoje, ${money(r.vitPriceCents)}.`}
        </small>
      </section>
      {!f
        ? loading(f)
        : !!f.coins.attention?.length && (
            <section className="notice">
              <h2>Verificar crédito ou reembolso</h2>
              {f.coins.attention.map((o, i) => (
                <code key={i}>
                  {o.email} · {o.tier} · {money(o.cents)} · {o.status}
                </code>
              ))}
            </section>
          )}
      <section>
        <h2>Totais históricos</h2>
        <table>
          <thead>
            <tr>
              <th>Produto</th>
              <th>Método</th>
              <th className="num">Vendas</th>
              <th className="num">Receita</th>
            </tr>
          </thead>
          <tbody>
            {[
              ...r.allTime.vitByMethod.map((m) => ({
                product: 'contas',
                method: m.method,
                orders: m.n,
                cents: m.cents,
              })),
              ...r.allTime.orders,
            ]
              .sort((a, b) => order(a) - order(b) || b.cents - a.cents)
              .map((o) => (
                <tr key={o.product + o.method}>
                  <td>{PRODUCTS[o.product] ?? o.product}</td>
                  <td>{methodName(o.method)}</td>
                  <td className="num">{num(o.orders)}</td>
                  <td className="num">{money(o.cents)}</td>
                </tr>
              ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={3}>
                Receita total
              </th>
              <td className="num">{money(r.allTime.totalCents)}</td>
            </tr>
          </tfoot>
        </table>
      </section>
      <Funnel data={r} />
    </>
  );
}
