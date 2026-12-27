// O que as abas do painel repetem: faixa de números, gráfico, barras, gaveta, busca e páginas.
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import type { AccountsList } from '../../state/adminAccounts';
import { money } from './api';
import { num, sum } from './labels';
import { Delta, Roll, Spark } from './motion';
/** Uma faixa de números. `main` é o que a faixa quer dizer. */
export function Stats({
  label,
  stats,
}: {
  label: string;
  stats: {
    name: string;
    value: string;
    sub: string;
    main?: boolean;
    /** o mesmo número antes, para dizer quanto mudou */
    versus?: [now: number, before: number];
    spark?: number[];
  }[];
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
          <strong>
            <Roll>{s.value}</Roll>
          </strong>
          <small>
            {s.versus && <Delta now={s.versus[0]} before={s.versus[1]} />} {s.sub}
          </small>
          {s.spark && <Spark values={s.spark} />}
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
export function Chart({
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
    total = reais && series.length > 1,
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
          key={days.length}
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
              {total && <th className="num">Total</th>}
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
                  {total && (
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
/** Uma barra por linha, todas na mesma escala. */
export function Bars({
  rows,
  max,
}: {
  rows: { name: string; value: number; shown?: string; sub?: string }[];
  max: number;
}) {
  return rows.map((r) => (
    <div key={r.name}>
      <div className="crm-row">
        <span>
          {r.name}
          {r.sub && <small>{r.sub}</small>}
        </span>
        <b>
          <Roll>{r.shown ?? num(r.value)}</Roll>
        </b>
      </div>
      <div
        className="crm-bar"
        role="meter"
        aria-label={r.name}
        aria-valuemin={0}
        aria-valuemax={max || 1}
        aria-valuenow={r.value}
      >
        <i style={{ '--p': r.value / (max || 1) } as CSSProperties} />
      </div>
    </div>
  ));
}
/** Folha lateral com tudo de um item da lista. */
export function Drawer({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog aria-label={title} ref={ref} onCancel={close}>
      <div className="crm-row">
        <h2>{title}</h2>
        <button aria-label="Fechar" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
/** Campo de busca: avisa um quarto de segundo depois da última tecla. */
export function Search({
  placeholder,
  find,
}: {
  placeholder: string;
  find: (query: string) => void;
}) {
  const [text, type] = useState(''),
    asked = useRef('');
  useEffect(() => {
    const query = text.trim();
    if (query === asked.current) return;
    const t = setTimeout(() => {
      asked.current = query;
      find(query);
    }, 250);
    return () => clearTimeout(t);
  }, [text, find]);
  return (
    <input
      type="search"
      placeholder={placeholder}
      value={text}
      onChange={(e) => type(e.target.value)}
    />
  );
}
/** Quantos dos achados estão na tela, e as páginas. */
export function Pager({
  page: p,
  jump,
}: {
  page: AccountsList['page'];
  jump: (page: number) => void;
}) {
  const start = (p.page - 1) * p.pageSize;
  return (
    <div className="crm-row">
      Mostrando {p.total ? num(start + 1) : 0}–
      {num(Math.min(start + p.pageSize, p.total))} de {num(p.total)}
      <div className="crm-tools">
        <button disabled={p.page <= 1} onClick={() => jump(p.page - 1)}>
          Anterior
        </button>
        <button disabled={p.page >= p.pages} onClick={() => jump(p.page + 1)}>
          Próxima
        </button>
      </div>
    </div>
  );
}
