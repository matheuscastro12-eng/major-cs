// A primeira tela: quanto entrou hoje, o que espera uma decisão e quem acabou de chegar.
import { useState, type CSSProperties } from 'react';
import { ChevronRight, CircleCheck, Gift, UserPlus, Wallet } from 'lucide-react';
import type { AdminAccount } from '../../state/adminAccounts';
import { money } from './api';
import { CrmAccountDrawer } from './CrmAccountDrawer';
import { salesByDay } from './forecast';
import { count, methodName, num, percent, relative, share, sum } from './labels';
import type { Pulse } from './live';
import { Columns, Roll } from './motion';
import { Chart, Stats } from './parts';
import { waiting } from './tasks';
import type { Go } from './tabs';
function Tasks({ pulse, go }: { pulse: Pulse; go: Go }) {
  const list = waiting(pulse);
  return (
    <section className="crm-tasks">
      <h2>Para resolver</h2>
      {list.length ? (
        list.map((t) => (
          <button key={t.name} onClick={() => go(t.tab, t.filter)}>
            <strong>
              <Roll>{num(t.n)}</Roll>
            </strong>
            <span>
              {t.name}
              <small>{t.why}</small>
            </span>
            <ChevronRight aria-hidden />
          </button>
        ))
      ) : (
        <p className="good">
          <CircleCheck aria-hidden /> Nada esperando você.
        </p>
      )}
    </section>
  );
}
type Kind = 'sale' | 'gift' | 'signup' | 'both';
interface Moment {
  id: string;
  at: string;
  kind: Kind;
  who: AdminAccount;
}
const HOUR = 3_600_000;
/** Quem criou a conta e pagou na mesma hora aparece uma vez só. */
function moments(rows: AdminAccount[]): Moment[] {
  const seen = new Map<string, Moment>();
  for (const who of rows) {
    const add = (kind: Kind, at: string | null) =>
      at && seen.set(kind + who.email, { id: kind + who.email, at, kind, who });
    const { created_at: born, paidAt: paid } = who,
      gift = who.method === 'admin',
      together = !!born && !!paid && Math.abs(Date.parse(paid) - Date.parse(born)) < HOUR;
    if (who.paid && paid) add(gift ? 'gift' : together ? 'both' : 'sale', paid);
    if (!together || gift || !who.paid) add('signup', born);
  }
  return [...seen.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 7);
}
const SAID = {
  sale: 'comprou a conta',
  both: 'criou a conta e comprou',
  gift: 'ganhou a conta',
  signup: 'criou a conta',
};
const ICON = { sale: Wallet, both: Wallet, gift: Gift, signup: UserPlus };
function Feed({ pulse, open }: { pulse: Pulse; open: (email: string) => void }) {
  const list = moments([...(pulse.buyers?.accounts ?? []), ...(pulse.accounts?.accounts ?? [])]);
  return (
    <section className="crm-feed">
      <h2>Acabou de acontecer</h2>
      {list.length ? (
        <ol>
          {list.map((m, i) => {
            const Icon = ICON[m.kind],
              bought = m.kind === 'sale' || m.kind === 'both',
              fresh = !!pulse.at && pulse.at.getTime() - Date.parse(m.at) < 5 * 60_000;
            return (
              <li key={m.id} className={(bought ? 'sale' : '') + (fresh ? ' fresh' : '')} style={{ '--i': i } as CSSProperties}>
                <button onClick={() => open(m.who.email)}>
                  <Icon aria-hidden />
                  <span>
                    <b>{m.who.nick || m.who.email}</b> {SAID[m.kind]}
                    <small>
                      {relative(m.at)}
                      {bought && m.who.method && ` · ${methodName(m.who.method)}`}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        'Nenhum cadastro ainda.'
      )}
    </section>
  );
}
export function CrmToday({ pulse, go }: { pulse: Pulse; go: Go }) {
  const [email, open] = useState(''),
    { accounts, revenue } = pulse;
  if (!accounts || !revenue) return null;
  const k = accounts.kpis,
    t = accounts.trend ?? [],
    days = salesByDay(revenue),
    today = days[days.length - 1],
    past = days.slice(0, -1),
    week = past.slice(-7),
    before = past.slice(-14, -7),
    average = sum(week.map((d) => d.totalCents)) / 7,
    of = (rows: typeof days, key: 'visitors' | 'sold') => sum(rows.map((d) => d[key])),
    signups = t.slice(0, -1).map((d) => d.signups),
    rate = (rows: typeof days) => {
      const seen = of(rows, 'visitors');
      return seen ? of(rows, 'sold') / seen : 0;
    };
  return (
    <>
      <div className="crm-split even">
        <section className="crm-hero">
          <div>
            <small>Entrou hoje</small>
            <strong>
              <Roll>{money(today.totalCents)}</Roll>
            </strong>
            <p>
              {count(today.sold, 'conta vendida', 'contas vendidas')} · {money(today.pixCents)} no Pix ·{' '}
              {money(today.cardCents)} no cartão
            </p>
            <small>
              {average > 0
                ? `Média de ${money(Math.round(average))} por dia nos 7 dias anteriores. Hoje já fez ${share(today.totalCents, average)} disso.`
                : 'Nada vendido nos 7 dias anteriores.'}
            </small>
          </div>
          <Columns
            reais
            today
            height={150}
            days={days.slice(-14).map((d) => d.day)}
            series={[['Receita', days.slice(-14).map((d) => d.totalCents)]]}
          />
        </section>
        <Tasks pulse={pulse} go={go} />
      </div>
      <Stats
        label="Últimos 7 dias"
        stats={[
          {
            name: 'Vendas desde o lançamento',
            value: num(k.posLancamento.compras),
            sub: money(k.posLancamento.cents) + ' desde 27/12',
            main: true,
          },
          {
            name: 'Visitantes em 7 dias',
            value: num(of(week, 'visitors')),
            sub: 'contra os 7 de antes',
            versus: [of(week, 'visitors'), of(before, 'visitors')],
            spark: past.slice(-14).map((d) => d.visitors),
          },
          {
            name: 'Cadastros em 7 dias',
            value: num(sum(signups.slice(-7))),
            sub: 'contra os 7 de antes',
            versus: [sum(signups.slice(-7)), sum(signups.slice(-14, -7))],
            spark: signups.slice(-14),
          },
          {
            name: 'Visitantes que compram',
            value: percent(rate(week)),
            sub: 'contra os 7 de antes',
            versus: [rate(week), rate(before)],
            spark: past.slice(-14).map((d) => (d.visitors ? d.sold / d.visitors : 0)),
          },
        ]}
      />
      <div className="crm-split">
        <section>
          <h2>Cadastros e vendas · 30 dias</h2>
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
        <Feed pulse={pulse} open={open} />
      </div>
      <Stats
        label="Desde o começo"
        stats={[
          { name: 'Receita total', value: money(k.receita.totalCents), sub: 'Contas, coins e passe' },
          { name: 'Contas', value: num(k.totalContas), sub: count(k.gratuitas, 'gratuita', 'gratuitas') },
          { name: 'Premium', value: num(k.premiumAtivos), sub: count(k.cortesias, 'cortesia', 'cortesias') },
          { name: 'Fundadores', value: num(k.fundadores), sub: 'Os primeiros a comprar' },
          { name: 'Ativos em 7 dias', value: num(k.ativos7d), sub: num(k.ativos30d) + ' em 30 dias' },
          { name: 'Pararam no pagamento', value: num(k.pendentes), sub: 'Cadastro feito, sem pagar' },
        ]}
      />
      {email && (
        <CrmAccountDrawer email={email} kpis={k} close={() => open('')} changed={pulse.refresh} />
      )}
    </>
  );
}
