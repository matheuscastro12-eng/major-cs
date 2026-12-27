import { Fragment, useCallback, useState } from 'react';
import type {
  AccountsList,
  OfferEvent,
  RevenueData,
} from '../../state/adminAccounts';
import { loading, money, useApi, useLoad } from './api';
import { Unsettled } from './CrmOrders';
import { count, methodName, num, percent, share, sourceName, sum } from './labels';
import { Bars, Chart, Stats } from './parts';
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
            value: num(k.fundadores),
            sub: 'Os primeiros a comprar',
          },
          {
            name: 'Vendas pós-lançamento',
            value: num(k.posLancamento.compras),
            sub: money(k.posLancamento.cents) + ' desde 27/12',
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
          <Bars
            max={total}
            rows={['pix', 'stripe', 'admin', 'desconhecido'].map((m) => ({
              name: methodName(m),
              value: k.porMetodo.find((r) => r.method === m)?.n ?? 0,
            }))}
          />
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
const TESTED = ['landing-pricing', 'home-rtp', 'acct-chip-guest', 'upsell-card'];
const VERSIONS = [
  ['A', 'A · cartão atual'],
  ['B', 'B · Pix direto no cartão'],
];
/** O teste A/B dos cartões de oferta do site anterior. O jogo novo não tem esses cartões, mas ainda marca a versão nos eventos dele: as origens "v3-" ficam fora. */
function OfferTest({ rows }: { rows: OfferEvent[] }) {
  const seen = rows.filter((r) => !r.src.startsWith('v3-')),
    of = (type: string, variant: string, src?: string) =>
      sum(
        seen
          .filter(
            (r) =>
              r.type === type && r.variant === variant && (!src || r.src === src),
          )
          .map((r) => r.n),
      );
  if (!seen.length) return null;
  const line = (name: string, src?: string) => (
    <tr key={name}>
      <th scope="row">{name}</th>
      {VERSIONS.map(([v]) => {
        const views = of('paywall_view', v, src),
          opens = of('checkout_open', v, src);
        return (
          <Fragment key={v}>
            <td className="num">{num(views)}</td>
            <td className="num">{num(opens)}</td>
            <td className="num">{views ? percent(opens / views) : '—'}</td>
          </Fragment>
        );
      })}
    </tr>
  );
  return (
    <section>
      <h2>Teste A/B dos cartões de oferta · 28 dias</h2>
      <div className="crm-wide" tabIndex={0}>
        <table>
          <colgroup />
          {VERSIONS.map(([v]) => (
            <colgroup key={v} span={3} />
          ))}
          <thead>
            <tr>
              <td />
              {VERSIONS.map(([v, name]) => (
                <th key={v} scope="colgroup" colSpan={3}>
                  {name}
                </th>
              ))}
            </tr>
            <tr>
              <th>Origem</th>
              {VERSIONS.map(([v]) => (
                <Fragment key={v}>
                  <th className="num">Viram a oferta</th>
                  <th className="num">Abriram o pagamento</th>
                  <th className="num">Abriram, de quem viu</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>{TESTED.map((src) => line(sourceName(src), src))}</tbody>
          <tfoot>{line('Todas as origens')}</tfoot>
        </table>
      </div>
      <small>
        Só o site anterior tem esses cartões. Cada visita vê uma versão, metade
        para cada lado; a última linha soma também os lugares em que as duas são
        iguais. Cadastros: A {num(of('signup_done', 'A'))} · B{' '}
        {num(of('signup_done', 'B'))}.
      </small>
    </section>
  );
}
/** Do site à compra, e de onde veio quem viu a oferta. Uma pessoa conta uma vez por dia em cada passo. */
function Funnel({ data }: { data: RevenueData }) {
  const { days, visitorsAvailable, funnel } = data;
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
        <Bars
          max={Math.max(...steps.map((s) => s[1]))}
          rows={steps.map(([name, value, sub]) => ({ name, value, sub }))}
        />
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
      <CareerReach data={data} />
      <OfferTest rows={funnel.ab ?? []} />
    </>
  );
}
/** Quanta gente chegou a cada ponto da Carreira. Quem parou na semana 10 passou também pelas anteriores. */
function CareerReach({ data }: { data: RevenueData }) {
  const c = data.career;
  if (!c) return null;
  const at = (far: number, who: 'free' | 'paid') =>
      sum(c.people.filter((p) => p.far >= far).map((p) => p[who])),
    all = (far: number) => at(far, 'free') + at(far, 'paid'),
    began = all(0),
    rows: [string, number][] = [
      ['Começaram uma carreira', 0],
      ...[2, 4, 8, 13, 20, 26].map((w): [string, number] => ['Semana ' + w, w]),
      ['Segunda temporada', c.weeks + 1],
    ];
  return (
    <section>
      <h2>Até onde jogam a Carreira · 28 dias</h2>
      {began ? (
        <Bars
          max={began}
          rows={rows.map(([name, far]) => ({
            name,
            value: all(far),
            sub:
              share(all(far), began) +
              ' de quem começou · ' +
              num(at(far, 'free')) +
              ' sem conta paga',
          }))}
        />
      ) : (
        'Ainda sem registro. A contagem começou com esta versão.'
      )}
    </section>
  );
}
const PRODUCTS: Record<string, string> = {
  contas: 'Contas',
  coins: 'Coins',
  passe: 'Passe',
};
const order = (o: { product: string }) =>
  Object.keys(PRODUCTS).indexOf(o.product);
export function CrmRevenue({ orders }: { orders: () => void }) {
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
      {f ? (
        <Unsettled finance={f} label="Abrir Pedidos" go={orders} />
      ) : (
        loading(f)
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
