// As peças que se mexem: número que rola, linha pequena, colunas por dia e seletor.
import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { money } from './api';
import { num, sum } from './labels';
const TEN = Array.from({ length: 10 }, (_, i) => i);
/** O texto inteiro, com cada dígito rolando só quando muda. Conta da direita, para a unidade ser sempre a mesma coluna. */
export function Roll({ children: text }: { children: string }) {
  const chars = [...text];
  return (
    <span className="crm-roll">
      <span className="crm-sr">{text}</span>
      <span aria-hidden>
        {chars.map((c, i) => {
          const key = chars.length - i;
          return /\d/.test(c) ? (
            <i key={'d' + key} style={{ '--d': Number(c), '--i': i } as CSSProperties}>
              {/* dá a largura do dígito: na fonte dos títulos o 1 é mais estreito */}
              <u>{c}</u>
              <i>
                {TEN.map((n) => (
                  <b key={n}>{n}</b>
                ))}
              </i>
            </i>
          ) : (
            <span key={'c' + key}>{c}</span>
          );
        })}
      </span>
    </span>
  );
}
/** Quanto mudou contra o período de antes. Sem base, não aparece. */
export function Delta({ now, before }: { now: number; before: number }) {
  if (!(before > 0)) return null;
  const change = now / before - 1,
    flat = Math.abs(change) < 0.005;
  return (
    <span className={'crm-delta' + (flat ? '' : change > 0 ? ' up' : ' down')}>
      {!flat && (change > 0 ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />)}
      {flat
        ? 'Estável'
        : (change > 0 ? '+' : '−') + num(Math.round(Math.abs(change) * 100)) + '%'}
    </span>
  );
}
/** Os últimos dias sem eixo: só a forma. O número ao lado diz o valor. */
export function Spark({ values }: { values: number[] }) {
  const top = Math.max(...values) || 1,
    last = values.length - 1,
    at = (v: number, i: number) => `${(100 * i) / last},${28 - (24 * v) / top}`;
  const line = values.map(at).join(' ');
  return (
    <svg className="crm-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <polygon points={`0,30 ${line} 100,30`} />
      <polyline points={line} />
    </svg>
  );
}
/** Escolha entre poucas opções, com o fundo que desliza até a marcada. */
export function Choice<T extends string | number>({
  label,
  options,
  value,
  pick,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  pick: (value: T) => void;
}) {
  return (
    <div
      className="crm-choice"
      role="group"
      aria-label={label}
      style={
        {
          '--n': options.length,
          '--at': options.findIndex((o) => o[0] === value),
        } as CSSProperties
      }
    >
      {options.map(([id, name]) => (
        <button key={id} aria-pressed={id === value} onClick={() => pick(id)}>
          {name}
        </button>
      ))}
    </div>
  );
}
const short = (d: string) => d.slice(5, 10).split('-').reverse().join('/');
const weekday = (d: string) =>
  new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' });
/** Uma coluna por dia, empilhada por série. O dia apontado aparece no balão; as setas do teclado andam por elas. */
export function Columns({
  days,
  series,
  reais,
  height = 220,
  today,
}: {
  days: string[];
  series: [name: string, values: number[]][];
  /** valores em centavos */
  reais?: boolean;
  height?: number;
  /** a última coluna é hoje, que ainda não acabou */
  today?: boolean;
}) {
  const [at, point] = useState<number>();
  const totals = days.map((_, i) => sum(series.map((s) => s[1][i]))),
    top = Math.max(...totals, 1),
    last = days.length - 1,
    show = reais ? money : num,
    every = last > 30 ? 14 : last > 13 ? 7 : last > 7 ? 3 : 1;
  const walk = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    point(Math.min(last, Math.max(0, (at ?? last + 1) + step)));
  };
  return (
    <div className="crm-columns">
      <div
        className="plot"
        role="img"
        tabIndex={0}
        aria-label={`${series.map((s) => s[0]).join(', ')} por dia, de ${short(days[0])} a ${short(days[last])}. ${
          at === undefined ? '' : `${short(days[at])}: ${show(totals[at])}`
        }`}
        style={{ height }}
        onKeyDown={walk}
        onBlur={() => point(undefined)}
        onPointerLeave={() => point(undefined)}
      >
        <small className="most" aria-hidden>
          {show(top)}
        </small>
        {days.map((d, i) => (
          <div
            key={d}
            className={
              'day' + (at === i ? ' on' : at === undefined ? '' : ' off') + (today && i === last ? ' today' : '')
            }
            style={{ '--i': i / days.length } as CSSProperties}
            onPointerEnter={() => point(i)}
            onPointerDown={() => point(i)}
          >
            <div className="stack" style={{ height: (100 * totals[i]) / top + '%' }}>
              {series.map(
                ([name, values], s) =>
                  values[i] > 0 && (
                    <span
                      key={name}
                      style={{ flexGrow: values[i], background: `var(--t-serie-${s + 1})` }}
                    />
                  ),
              )}
            </div>
          </div>
        ))}
        {at !== undefined && (
          <div
            className="crm-tip"
            style={{ left: (100 * (at + 0.5)) / days.length + '%', '--x': at / Math.max(last, 1) } as CSSProperties}
          >
            <small>
              {weekday(days[at])}, {short(days[at])}
            </small>
            <strong>{show(totals[at])}</strong>
            {series.length > 1 &&
              series.map(([name, values], s) => (
                <span key={name} style={{ '--serie': `var(--t-serie-${s + 1})` } as CSSProperties}>
                  <b>{show(values[at])}</b> {name}
                </span>
              ))}
          </div>
        )}
      </div>
      <div className="crm-days" aria-hidden>
        {days.map(
          (d, i) =>
            (last - i) % every === 0 && (
              <span key={d} style={{ left: (100 * (i + 0.5)) / days.length + '%' }}>
                {today && i === last ? 'Hoje' : short(d)}
              </span>
            ),
        )}
      </div>
    </div>
  );
}
/** O lugar do que ainda não chegou, com o tamanho do que vem. */
export function Waiting({ rows = 3 }: { rows?: number }) {
  return (
    <section className="crm-waiting" role="status" aria-label="Carregando">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} style={{ width: 88 - ((i * 23) % 50) + '%' }} />
      ))}
    </section>
  );
}
