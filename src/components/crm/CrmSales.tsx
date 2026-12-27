// O dinheiro: o que entrou no período, dia a dia, e o que deve entrar.
import { useState, type CSSProperties } from 'react';
import type { RevenueData } from '../../state/adminAccounts';
import { money } from './api';
import { forecast, HORIZONS, salesByDay, type DaySales } from './forecast';
import { count, methodName, num, percent, share, sum } from './labels';
import { Choice, Columns, Roll } from './motion';
import { Stats } from './parts';
const signed = (n: number) =>
  n.toLocaleString('pt-BR', {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });
const SPLITS = {
  produto: [
    ['Contas', 'accountCents'],
    ['Coins', 'coinsCents'],
    ['Passe', 'passCents'],
  ],
  metodo: [
    ['Pix', 'pixCents'],
    ['Cartão', 'cardCents'],
  ],
} as const;
/** A receita do período escolhido, e como ela se divide. */
function Period({ days: all, span }: { days: DaySales[]; span: number }) {
  const [by, split] = useState<keyof typeof SPLITS>('produto');
  const days = all.slice(-span),
    // Compara só dias inteiros: hoje ainda não acabou. Com 60 dias não há período anterior.
    full = span - 1,
    closed = all.slice(-span, -1),
    before = all.length >= 2 * span ? all.slice(-span - full, -span) : [],
    total = (rows: DaySales[], key: keyof Omit<DaySales, 'day'>) => sum(rows.map((d) => d[key])),
    cents = total(days, 'totalCents'),
    sold = total(days, 'sold'),
    seen = total(days, 'visitors'),
    sub = before.length ? `contra os ${full} dias de antes, sem hoje` : `${span} dias, hoje incluído`,
    versus = (key: keyof Omit<DaySales, 'day'>): [number, number] => [total(closed, key), total(before, key)];
  return (
    <>
      <Stats
        label="Período"
        stats={[
          { name: 'Receita', value: money(cents), sub, versus: versus('totalCents'), main: true },
          { name: 'Contas vendidas', value: num(sold), sub, versus: versus('sold') },
          { name: 'Visitantes', value: num(seen), sub, versus: versus('visitors') },
          {
            name: 'Visitantes que compram',
            value: seen ? percent(sold / seen) : '—',
            sub: 'Contas vendidas por visitante do dia',
          },
        ]}
      />
      <section>
        <div className="crm-row">
          <h2>Receita por dia</h2>
          <Choice
            label="Dividir por"
            options={[
              ['produto', 'Por produto'],
              ['metodo', 'Por método'],
            ]}
            value={by}
            pick={split}
          />
        </div>
        <div className="crm-tools crm-legend">
          {SPLITS[by].map(([name, key], i) => (
            <span key={name} style={{ '--serie': `var(--t-serie-${i + 1})` } as CSSProperties}>
              {name}{' '}
              <b>
                <Roll>{money(total(days, key))}</Roll>
              </b>
            </span>
          ))}
        </div>
        <Columns
          key={span}
          reais
          today
          days={days.map((d) => d.day)}
          series={SPLITS[by].map(([name, key]) => [name, days.map((d) => d[key])])}
        />
      </section>
    </>
  );
}
function Forecast({ days }: { days: DaySales[] }) {
  const [ahead, look] = useState(30);
  const f = forecast(days);
  if (!f.enough)
    return (
      <section>
        <h2>Quanto deve entrar</h2>
        Ainda não há visitantes e vendas nos últimos 28 dias para prever.
      </section>
    );
  const people = (n: number) => num(Math.round(n));
  const at = HORIZONS.indexOf(ahead),
    most = Math.max(...f.scenarios.map((x) => x.cents[at]));
  return (
      <section>
        <div className="crm-row">
          <h2>Quanto deve entrar</h2>
          <Choice
            label="Horizonte"
            options={HORIZONS.map((h) => [h, `${h} dias`] as const)}
            value={ahead}
            pick={look}
          />
        </div>
        <ol className="crm-steps three">
          {f.scenarios.map((x, i) => (
            <li key={x.name} style={{ '--i': i } as CSSProperties}>
              <small>{x.name}</small>
              <strong>
                <Roll>{money(x.cents[at])}</Roll>
              </strong>
              <div className="level" aria-hidden>
                <i style={{ '--p': x.cents[at] / (most || 1) } as CSSProperties} />
              </div>
              <small>{x.growth ? `Visitantes ${signed(x.growth)} a cada 14 dias` : 'Visitantes no ritmo de hoje'}</small>
            </li>
          ))}
        </ol>
        <p>
          Parte de {people(f.month.visitors)} visitantes por dia, {percent(f.month.conversion)} deles comprando e{' '}
          {money(Math.round(f.perSale))} por conta, na média de 28 dias.
        </p>
        <details>
          <summary>Como a previsão é feita</summary>
          <p>
            Receita de um dia = visitantes × conversão × receita por conta. Os
            visitantes partem da média de 28 dias e crescem no ritmo do cenário:
            o conservador fica parado, o base repete a tendência e o otimista
            soma a ela {percent(f.spread)}, que é quanto a tendência costuma
            variar. O ritmo nunca passa de 50% a cada 14 dias.
          </p>
          <p>
            A conversão divide as contas vendidas pela soma dos visitantes de
            cada dia, então quem volta conta de novo. A receita por conta já traz
            coins e passe. Hoje fica fora das médias porque o dia não acabou.
          </p>
        </details>
      </section>
  );
}
/** A receita, primeiro por método e depois por produto. */
const MONEY = [
  ['Receita', 'totalCents'],
  ['Pix', 'pixCents'],
  ['Cartão', 'cardCents'],
  ['Contas', 'accountCents'],
  ['Coins', 'coinsCents'],
  ['Passe', 'passCents'],
] as const;
function ByDay({ data, days }: { data: RevenueData; days: DaySales[] }) {
  const total = (of: keyof Omit<DaySales, 'day'>) =>
      sum(days.map((d) => d[of])),
    unknown = total('unknown'),
    estimated = sum(data.days.slice(-days.length).map((d) => d.vitEstCents));
  const row = (name: string, of: (key: keyof Omit<DaySales, 'day'>) => number) => (
    <tr key={name}>
      <th scope="row">{name}</th>
      <td className="num">
        {num(of('sold'))}
        {of('gifts') > 0 && ` + ${num(of('gifts'))}`}
      </td>
      {MONEY.map(([title, key]) => (
        <td key={title} className="num">
          {of(key) ? money(of(key)) : '—'}
        </td>
      ))}
      {data.visitorsAvailable && (
        <>
          <td className="num">{num(of('visitors'))}</td>
          <td className="num">
            {of('sold') ? share(of('sold'), of('visitors')) : '—'}
          </td>
        </>
      )}
    </tr>
  );
  return (
    <details className="crm-fold">
      <summary>Ver dia a dia</summary>
      <div className="crm-wide" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Dia</th>
              <th className="num">Vendas</th>
              {MONEY.map(([title]) => (
                <th key={title} className="num">
                  {title}
                </th>
              ))}
              {data.visitorsAvailable && (
                <>
                  <th className="num">Visitantes</th>
                  <th className="num">Conversão</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {days
              .map((d, i) =>
                row(
                  i === days.length - 1
                    ? 'Hoje'
                    : d.day.slice(5).split('-').reverse().join('/'),
                  (key) => d[key],
                ),
              )
              .reverse()}
          </tbody>
          <tfoot>{row('Total', total)}</tfoot>
        </table>
      </div>
      <small>
        Vendas são contas vendidas; depois do + vêm as cortesias. Conversão é
        conta vendida por visitante do dia.
        {unknown > 0 &&
          ` O Pix inclui ${count(unknown, 'conta', 'contas')} sem método gravado.`}
        {estimated > 0 &&
          ` ${money(estimated)} são contas vendidas antes de o valor pago ser gravado: valem o preço de hoje, ${money(data.vitPriceCents)}.`}
        {!data.visitorsAvailable && ' A telemetria de visitas está fora do ar.'}
      </small>
    </details>
  );
}
const PRODUCTS: Record<string, string> = {
  contas: 'Contas',
  coins: 'Coins',
  passe: 'Passe',
};
const order = (o: { product: string }) =>
  Object.keys(PRODUCTS).indexOf(o.product);
/** Tudo o que já entrou, por produto e método. */
function AllTime({ data: r }: { data: RevenueData }) {
  return (
    <details className="crm-fold">
      <summary>Receita desde o começo</summary>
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
    </details>
  );
}
const SPANS = [
  [7, '7 dias'],
  [30, '30 dias'],
  [60, '60 dias'],
] as const;
export function CrmSales({ data }: { data: RevenueData }) {
  const [span, pick] = useState<number>(30),
    days = salesByDay(data);
  return (
    <>
      <div className="crm-tools">
        <Choice label="Período" options={SPANS} value={span} pick={pick} />
      </div>
      <Period days={days} span={span} />
      <ByDay data={data} days={days.slice(-span)} />
      <Forecast days={days} />
      <AllTime data={data} />
    </>
  );
}
