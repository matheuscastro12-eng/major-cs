import { useCallback } from 'react';
import type { RevenueData } from '../../state/adminAccounts';
import { loading, money, useApi, useLoad } from './api';
import { forecast, HORIZONS, salesByDay, type DaySales } from './forecast';
import { count, num, percent, share, sum } from './labels';
import { Stats } from './parts';
const signed = (n: number) =>
  n.toLocaleString('pt-BR', {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });
function Today({ days }: { days: DaySales[] }) {
  const today = days[days.length - 1],
    last = (n: number) => money(sum(days.slice(-n).map((d) => d.totalCents))),
    part = (cents: number) =>
      today.totalCents
        ? share(cents, today.totalCents) + ' do dia'
        : 'Nada vendido ainda';
  return (
    <Stats
      label="Hoje"
      stats={[
        {
          name: 'Receita de hoje',
          value: money(today.totalCents),
          sub: 'Contas, coins e passe',
          main: true,
        },
        {
          name: 'Contas vendidas hoje',
          value: num(today.sold),
          sub: 'Sem contar cortesias',
        },
        {
          name: 'Pix hoje',
          value: money(today.pixCents),
          sub: part(today.pixCents),
        },
        {
          name: 'Cartão hoje',
          value: money(today.cardCents),
          sub: part(today.cardCents),
        },
        { name: 'Últimos 7 dias', value: last(7), sub: 'Hoje incluído' },
        { name: 'Últimos 30 dias', value: last(30), sub: 'Hoje incluído' },
      ]}
    />
  );
}
function Forecast({ days }: { days: DaySales[] }) {
  const f = forecast(days);
  if (!f.enough)
    return (
      <section>
        <h2>Previsão de receita</h2>
        Ainda não há visitantes e vendas nos últimos 28 dias para prever.
      </section>
    );
  const people = (n: number) => num(Math.round(n));
  return (
    <>
      <section>
        <h2>Previsão de receita</h2>
        <div className="crm-wide" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Cenário</th>
                {HORIZONS.map((h) => (
                  <th key={h} className="num">
                    Próximos {h} dias
                  </th>
                ))}
                <th className="num">Crescimento em 14 dias</th>
              </tr>
            </thead>
            <tbody>
              {f.scenarios.map((s) => (
                <tr key={s.name}>
                  <th scope="row">{s.name}</th>
                  {s.cents.map((c, i) => (
                    <td key={HORIZONS[i]} className="num">
                      {money(c)}
                    </td>
                  ))}
                  <td className="num">{signed(s.growth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
      <Stats
        label="De onde sai a previsão"
        stats={[
          {
            name: 'Visitantes por dia',
            value: people(f.month.visitors),
            sub: `Média de 28 dias · ${people(f.week.visitors)} em 7 dias`,
          },
          {
            name: 'Tendência',
            value: signed(f.trend),
            sub: '14 dias contra os 14 anteriores',
          },
          {
            name: 'Conversão',
            value: percent(f.month.conversion),
            sub: `28 dias · ${percent(f.week.conversion)} em 7 dias`,
          },
          {
            name: 'Receita por conta',
            value: money(Math.round(f.perSale)),
            sub: '28 dias, com coins e passe',
          },
        ]}
      />
    </>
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
    <section>
      <h2>Vendas por dia · {days.length} dias</h2>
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
    </section>
  );
}
export function CrmSales() {
  const api = useApi(),
    data = useLoad(useCallback(() => api.getRevenue(api.password()), [api]));
  if (!data) return <p>{loading(data)}</p>;
  const days = salesByDay(data);
  return (
    <>
      <Today days={days} />
      <Forecast days={days} />
      <ByDay data={data} days={days.slice(-30)} />
    </>
  );
}
