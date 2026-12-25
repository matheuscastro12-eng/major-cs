import {
  useCallback,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import type { AccountsList, RevenueData } from '../../state/adminAccounts';
import { date, loading, money, useApi, useLoad } from './api';
import {
  count,
  methodName,
  num,
  orderStatus,
  sourceName,
  tierName,
} from './labels';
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
/** Marcas do eixo em números redondos, do zero até cobrir o maior valor. */
function axis(max: number, unit: number) {
  const quarter = Math.max(max / unit, 1) / 4,
    power = 10 ** Math.floor(Math.log10(quarter)),
    step = Math.max(
      1,
      power * ([1, 2, 5].find((n) => n * power >= quarter) ?? 10),
    );
  return Array.from(
    { length: Math.ceil((quarter * 4) / step) + 1 },
    (_, i) => i * step * unit,
  );
}
/** Uma linha por série. Passar o dedo ou o mouse mostra o dia na legenda, e a tabela tem todos. */
function Chart({
  days,
  series,
  reais,
}: {
  days: string[];
  series: [name: string, values: number[]][];
  /** valores em centavos */
  reais?: boolean;
}) {
  const [at, point] = useState<number>();
  const show = reais ? money : num,
    last = days.length - 1,
    marks = axis(Math.max(...series.flatMap((s) => s[1])), reais ? 100 : 1),
    top = marks[marks.length - 1],
    every = last > 30 ? 14 : last > 7 ? 7 : 1,
    label = (d: string) => d.slice(5, 10).split('-').reverse().join('/'),
    color = (i: number) => `var(--t-serie-${i + 1})`;
  const follow = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(),
      i = Math.round(((e.clientX - box.left) / box.width) * last);
    point(Math.min(last, Math.max(0, i)));
  };
  return (
    <>
      <div className="crm-tools crm-legend">
        <span>
          {at === undefined ? days.length + ' dias' : label(days[at])}
        </span>
        {series.map(([name, values], i) => (
          <span key={name} style={{ '--serie': color(i) } as CSSProperties}>
            {name} <b>{show(at === undefined ? sum(values) : values[at])}</b>
          </span>
        ))}
      </div>
      <div className="crm-chart">
        <div className="crm-axis" aria-hidden>
          {marks.map((m) => (
            <span key={m}>{reais ? 'R$ ' + num(m / 100) : num(m)}</span>
          ))}
        </div>
        <svg
          viewBox={`0 0 ${last} ${top}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${series.map((s) => s[0]).join(', ')} por dia, de ${label(days[0])} a ${label(days[last])}`}
          onPointerDown={follow}
          onPointerMove={follow}
          onPointerLeave={() => point(undefined)}
        >
          {marks.map((m) => (
            <path key={m} d={`M0 ${m}H${last}`} stroke="var(--t-line)" />
          ))}
          {at !== undefined && (
            <path d={`M${at} 0V${top}`} stroke="var(--t-control)" />
          )}
          {series.map(([name, values], i) => (
            <polyline
              key={name}
              stroke={color(i)}
              strokeWidth="2"
              points={values.map((v, j) => `${j},${top - v}`).join(' ')}
            />
          ))}
          {at !== undefined &&
            series.map(([name, values], i) => (
              <path
                key={name}
                d={`M${at} ${top - values[at]}h0`}
                stroke={color(i)}
                strokeWidth="9"
              />
            ))}
        </svg>
        <div className="crm-days" aria-hidden>
          {days.map(
            (d, i) =>
              (last - i) % every === 0 && (
                <span key={d} style={{ left: (100 * i) / last + '%' }}>
                  {label(d)}
                </span>
              ),
          )}
        </div>
      </div>
      <details>
        <summary>Ver dia a dia</summary>
        <table>
          <thead>
            <tr>
              <th>Dia</th>
              {series.map(([name]) => (
                <th key={name} className="num">
                  {name}
                </th>
              ))}
              {reais && <th className="num">Total</th>}
            </tr>
          </thead>
          <tbody>
            {days
              .map((d, i) => (
                <tr key={d}>
                  <td>{label(d)}</td>
                  {series.map(([name, values]) => (
                    <td key={name} className="num">
                      {show(values[i])}
                    </td>
                  ))}
                  {reais && (
                    <td className="num">
                      {show(sum(series.map((s) => s[1][i])))}
                    </td>
                  )}
                </tr>
              ))
              .reverse()}
          </tbody>
        </table>
      </details>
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
                <progress
                  aria-label={methodName(m)}
                  value={n}
                  max={total || 1}
                />
              </div>
            );
          })}
        </section>
      </div>
      {k.inconsistentes > 0 && (
        <section className="crm-row notice">
          <span>
            <b>Revisão necessária</b>
            <br />
            {count(k.inconsistentes, 'inconsistência', 'inconsistências')}
            {k.pagosSemConta > 0 &&
              `, ${num(k.pagosSemConta)} de quem pagou e ainda não tem conta`}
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
          reais
          days={days.map((d) => d.day)}
          series={[
            ['Contas', vit],
            ['Coins', coins],
            ['Passe', pass],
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
              <small>
                O dinheiro entrou, mas nada foi liberado. Fica fora da receita.
              </small>
              {f.coins.attention.map((o, i) => (
                <div className="crm-row" key={i}>
                  <span>
                    {o.email}
                    <small>
                      {tierName(o.tier)} · {orderStatus(o.status)} ·{' '}
                      {date(o.at)}
                    </small>
                  </span>
                  <b>{money(o.cents)}</b>
                </div>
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
