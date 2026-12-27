import { td } from "../i18n";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
/** Abas por link: cada uma tem endereço e o botão voltar do navegador funciona. */
export function Tabs({
  label,
  base,
  value,
  items,
}: {
  label: string;
  base: string;
  value: string;
  items: { id: string; label: string; badge?: number }[];
}) {
  const bar = useRef<HTMLElement>(null);
  // No celular as abas rolam: a ativa precisa estar à vista ao abrir pelo link.
  useEffect(() => {
    const nav = bar.current,
      tab = nav?.querySelector<HTMLElement>(".on");
    if (nav && tab)
      nav.scrollLeft =
        tab.offsetLeft -
        nav.offsetLeft -
        (nav.clientWidth - tab.offsetWidth) / 2;
  }, [value]);
  return (
    <nav className="tabs" aria-label={label} ref={bar}>
      {items.map((t) => (
        <a
          key={t.id}
          href={base + t.id}
          className={t.id === value ? "on" : ""}
          aria-current={t.id === value ? "page" : undefined}
        >
          {td(t.label)}
          {!!t.badge && <span className="badge">{t.badge}</span>}
        </a>
      ))}
    </nav>
  );
}
export function Bar({
  label,
  value,
  max = 100,
  text,
  tone,
}: {
  label: ReactNode;
  value: number;
  max?: number;
  text?: ReactNode;
  tone?: "good" | "bad";
}) {
  return (
    <div className={"bar " + (tone ?? "")}>
      <div className="row">
        <span>{label}</span>
        <b>{text ?? Math.round(value) + "%"}</b>
      </div>
      <progress
        max={max}
        value={Math.max(0, Math.min(max, value))}
        aria-label={typeof label === "string" ? label : undefined}
      />
    </div>
  );
}
export function Empty({
  children,
  href,
  action,
}: {
  children: ReactNode;
  href?: string;
  action?: string;
}) {
  return (
    <section className="empty">
      <p>{children}</p>
      {href && (
        <a className="action" href={href}>
          {action}
        </a>
      )}
    </section>
  );
}

/** A mesma faixa de identificação acompanha todas as abas do save. */
export function ShellHead({
  label,
  title,
  mark,
  stats,
  children,
}: {
  label: string;
  title: string;
  mark: ReactNode;
  stats: [string, ReactNode][];
  children?: ReactNode;
}) {
  return (
    <div className="shellHead">
      <div className="clubMark" data-travel="solo-clube">{mark}</div>
      <div className="clubName">
        <small>{label}</small>
        <strong>{title}</strong>
      </div>
      <dl>
        {stats.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}
