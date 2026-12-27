import { useRef } from "react";
import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { Icon } from "../CsIcons";
import { useArrivals } from "../motion/useArrivals";
import { fmHref, stopHref } from "./fmRoutes";
import { dayFull, refTitle, stopTitle } from "./fmText";
import { priorityItems } from "./overview";
import type { PriorityItem } from "./overview";

/** Entrada curta das decisões, na ordem em que elas travam o tempo. */
export default function FmPriorityInbox({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    list = useRef<HTMLUListElement>(null);
  useArrivals(list);
  const items = priorityItems(s),
    row = (x: PriorityItem) => {
      const due = x.kind === "STOP" ? x.stop.dueDay : x.kind === "LATER" ? x.decision.dueDay : undefined;
      return {
        href:
          x.kind === "MAIL"
            ? fmHref("inbox", x.mail.id)
            : stopHref(s, x.kind === "STOP" ? x.stop : { kind: x.decision.ref.kind, ref: x.decision.ref }),
        from: x.kind === "MAIL" ? td(x.mail.senderName) : "",
        text:
          x.kind === "MAIL"
            ? td(x.mail.subject)
            : x.kind === "STOP"
              ? stopTitle(s, x.stop)
              : refTitle(s, x.decision.ref),
        due:
          due === undefined
            ? ""
            : due === F.absDay(s)
              ? t("fm.overview.dueToday")
              : t("fm.overview.dueBy", { day: dayFull(due) }),
      };
    },
    latest = s.inbox[0];
  return (
    <section className="fm-ov-mail" aria-labelledby="fm-mail-title">
      <div className="fm-ov-head">
        <h2 id="fm-mail-title">{t("career.caixaDeEntrada")}</h2>
        {items.length > 0 && <small>{t(items.length === 1 ? "fm.overview.waiting.one" : "fm.overview.waiting.other", { count: items.length })}</small>}
        <a href="#carreira/inbox">{t("fm.overview.open")}</a>
      </div>
      <ul ref={list}>
        {items.slice(0, 2).map((x) => {
          const r = row(x);
          return (
            <li key={x.key} data-row={x.key} data-stop={x.kind === "STOP" || undefined}>
              <a href={r.href}>
                <Icon name={x.kind === "MAIL" ? "Envelope" : "Calendário"} size={16} />
                {r.from && <span>{r.from}</span>}
                <b>{r.text}</b>
                {r.due && <small>{r.due}</small>}
                <Icon name="Avançar" size={16} />
              </a>
            </li>
          );
        })}
        {!items.length && latest && (
          <li key={latest.id} data-row={latest.id}>
            <a href={fmHref("inbox", latest.id)}>
              <span>{td(latest.senderName)}</span>
              <b>{td(latest.subject)}</b>
            </a>
          </li>
        )}
      </ul>
    </section>
  );
}
