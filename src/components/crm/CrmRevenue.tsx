import { useCallback, useState } from 'react';
import type { AccountsList } from '../../state/adminAccounts';
import { loading, money, useApi, useLoad } from './api';
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
function Chart({
  days,
  series,
}: {
  days: string[];
  series: [string, number[]][];
}) {
  const max = Math.max(1, ...series.flatMap((s) => s[1])),
    colors = ['var(--t-blue)', 'var(--t-ok)', 'var(--t-danger)'];
  const label = (d: string) => d?.slice(5, 10).split('-').reverse().join('/');
  return (
    <>
      <div className="crm-tools">
        {series.map(([n], i) => (
          <span
            key={n}
            style={{ borderLeft: '10px solid ' + colors[i], paddingLeft: 6 }}
          >
            {n}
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
      <section className="crm-stats">
        {[
          ['Total de contas', k.totalContas, k.gratuitas + ' gratuitas'],
          ['Premium ativos', k.premiumAtivos, k.conversaoPct + '% conversão'],
          [
            'Fundadores',
            k.fundadores + ' / ' + k.limiteFundador,
            'Vagas usadas · ' + k.vagasFundadorUsadas,
          ],
          ['Ativos', k.ativos7d + ' / ' + k.ativos30d, '7 dias / 30 dias'],
          ['Pendentes', k.pendentes, 'Aguardando cadastro'],
          [
            'Receita total',
            money(r.totalCents),
            money(r.confirmadaCents) +
              ' confirmada · ' +
              money(r.estimadaCents) +
              ' estimada',
          ],
        ].map(([n, value, sub]) => (
          <div
            key={n}
            className={
              n === 'Fundadores' || n === 'Receita total'
                ? 'crm-achievement'
                : undefined
            }
          >
            <small>{n}</small>
            <strong>{value}</strong>
            <small>{sub}</small>
          </div>
        ))}
      </section>
      <div className="crm-split">
        <section>
          <h2>Movimento dos últimos 30 dias</h2>
          {t.length ? (
            <Chart
              days={t.map((d) => d.day)}
              series={[
                ['Cadastros', t.map((d) => d.signups)],
                ['Vendas', t.map((d) => d.sales)],
              ]}
            />
          ) : (
            'Sem histórico'
          )}
        </section>
        <section>
          <h2>Métodos de pagamento</h2>
          {Object.entries({
            pix: 'Pix',
            stripe: 'Stripe',
            admin: 'Admin',
            desconhecido: 'Legacy / Sem método',
          }).map(([m, l]) => {
            const n = sum(
              k.porMetodo
                .filter(
                  (r) =>
                    (r.method === 'legacy' ? 'desconhecido' : r.method) === m,
                )
                .map((r) => r.n),
            );
            return (
              <div key={m}>
                <div className="crm-row">
                  {l}
                  <b>{n}</b>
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
  const events = (type: string) =>
      sum(
        (r.funnel?.days || []).filter((d) => d.type === type).map((d) => d.n),
      ),
    views = events('paywall_view'),
    opens = events('checkout_open');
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
            ['Vitalício', vit.map((n) => n / 100)],
            ['Coins', coins.map((n) => n / 100)],
            ['Passe', pass.map((n) => n / 100)],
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
              <th>Qtd.</th>
              <th>Receita</th>
            </tr>
          </thead>
          <tbody>
            {[
              ...r.allTime.vitByMethod.map((m) => ({
                product: 'Vitalício',
                method: m.method,
                orders: m.n,
                cents: m.cents,
              })),
              ...r.allTime.orders,
            ].map((o, i) => (
              <tr key={i}>
                <td>{o.product}</td>
                <td>{o.method}</td>
                <td>{o.orders}</td>
                <td>{money(o.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2>Funil de conversão · 28 dias</h2>
        {r.funnel?.available ? (
          <p>
            {views} visualizações da oferta → {opens} aberturas de checkout ·{' '}
            {views ? ((100 * opens) / views).toFixed(1) + '%' : '—'}
          </p>
        ) : (
          'Telemetria indisponível'
        )}
      </section>
    </>
  );
}
