// Do site à compra: onde as pessoas param, e até onde jogam antes de pagar.
import { Fragment, useState, type CSSProperties } from 'react';
import type { OfferEvent, RevenueData } from '../../state/adminAccounts';
import { num, percent, share, sourceName, sum } from './labels';
import { Choice, Roll } from './motion';
import { Bars } from './parts';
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
/** Do site à compra, em quatro passos: quantos ficaram em cada um e onde mais gente parou. */
function Steps({ steps }: { steps: [name: string, value: number][] }) {
  const kept = steps.map(([, n], i) => (i && steps[i - 1][1] ? n / steps[i - 1][1] : 1)),
    worst = kept.indexOf(Math.min(...kept.slice(1)));
  return (
    <ol className="crm-steps">
      {steps.map(([name, value], i) => (
        <li key={name} style={{ '--i': i } as CSSProperties}>
          <small>{name}</small>
          <strong>
            <Roll>{num(value)}</Roll>
          </strong>
          <div className="level" aria-hidden>
            <i style={{ '--p': value / (steps[0][1] || 1) } as CSSProperties} />
          </div>
          {i > 0 && steps[i - 1][1] > 0 && (
            <small className={i === worst && kept[i] < 1 ? 'worst' : undefined}>
              {share(value, steps[i - 1][1])} do passo anterior
              {i === worst && kept[i] < 1 && '. É onde mais gente para.'}
            </small>
          )}
        </li>
      ))}
    </ol>
  );
}
/** Do site à compra, e de onde veio quem viu a oferta. Uma pessoa conta uma vez por dia em cada passo. */
export function CrmFunnel({ data }: { data: RevenueData }) {
  const [span, pick] = useState(28);
  const { days, visitorsAvailable, funnel } = data;
  if (!funnel?.available || !visitorsAvailable)
    return (
      <section>
        <h2>Funil de conversão · 28 dias</h2>
        Telemetria indisponível
      </section>
    );
  const month = days.slice(-span),
    since = month[0].day.slice(0, 10),
    of = (type: string, src?: string) =>
      sum(
        funnel.days
          .filter((d) => d.day.slice(0, 10) >= since && d.type === type && (!src || d.src === src))
          .map((d) => d.n),
      );
  const steps: [string, number][] = [
    ['Visitaram o site', sum(month.map((d) => d.visitors))],
    ['Viram a oferta', of('paywall_view')],
    ['Abriram o pagamento', of('checkout_open')],
    ['Compraram a conta', sum(month.map((d) => d.vitPix + d.vitStripe + d.vitOther))],
  ];
  const sources = [...new Set(funnel.days.map((d) => d.src))]
    .map((src) => ({
      src,
      views: of('paywall_view', src),
      opens: of('checkout_open', src),
    }))
    .filter((s) => s.views || s.opens)
    .sort((a, b) => b.views - a.views || b.opens - a.opens);
  return (
    <>
      <div className="crm-tools">
        <Choice
          label="Período"
          options={[
            [7, '7 dias'],
            [14, '14 dias'],
            [28, '28 dias'],
          ]}
          value={span}
          pick={pick}
        />
      </div>
      <section>
        <h2>Do site à compra</h2>
        <Steps steps={steps} />
        <small>Uma pessoa conta uma vez por dia em cada passo.</small>
      </section>
      <div className="crm-split half">
      <section>
        <h2>Onde viram a oferta</h2>
        {sources.length ? (
          <Bars
            max={Math.max(...sources.map((s) => s.views))}
            rows={sources.map((s) => ({
              name: sourceName(s.src),
              value: s.views,
              sub: `${num(s.opens)} ${s.opens === 1 ? 'abriu' : 'abriram'} o pagamento · ${share(s.opens, s.views)} de quem viu`,
            }))}
          />
        ) : (
          'Ninguém viu a oferta nesses dias.'
        )}
      </section>
      <CareerReach data={data} />
      </div>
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
