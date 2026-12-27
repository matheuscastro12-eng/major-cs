import { useEffect, useRef } from "react";
import type { PointerEvent, ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { untilText } from "../fmText";
import { ROLE } from "../roles";
import { cash as moneyK } from "../spotText";
import { isClubSide, LEVER, leverDefault, promiseLabel, snap, stepOf } from "./dealText";
import type { Terms } from "./dealText";

type Extra = Exclude<F.TableLever, "cashK" | "salaryK" | "months">;

/** Menos e mais, com o valor no meio. Segurar o botão repete. */
export function Stepper({ label, value, onMove, less, more }: { label: string; value: ReactNode; onMove: (dir: 1 | -1) => void; less: boolean; more: boolean }) {
  const { t } = useI18n();
  const timer = useRef(0),
    latest = useRef(onMove);
  useEffect(() => {
    latest.current = onMove;
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  const stop = () => clearTimeout(timer.current),
    hold = (dir: 1 | -1) => (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button) return;
      const button = e.currentTarget;
      const tick = () => {
        // Botão desligado no limite não avisa que soltaram.
        if (button.matches(":disabled")) return;
        latest.current(dir);
        timer.current = window.setTimeout(tick, 80);
      };
      timer.current = window.setTimeout(tick, 400);
    },
    side = (dir: 1 | -1, on: boolean) => (
      <button
        type="button"
        aria-label={t(dir > 0 ? "mesa.more" : "mesa.less", { label })}
        disabled={!on}
        onClick={() => onMove(dir)}
        onPointerDown={hold(dir)}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
      >
        {dir > 0 ? "+" : "−"}
      </button>
    );
  return (
    <span className="deal-stepper">
      {side(-1, less)}
      <output>{value}</output>
      {side(1, more)}
    </span>
  );
}

export function Lever({ label, hint, children, locked, main }: { label: string; hint?: ReactNode; children: ReactNode; locked?: boolean; main?: boolean }) {
  return (
    <fieldset className="deal-lever" disabled={locked} data-main={main || undefined}>
      <legend className="fm-sr">{label}</legend>
      <span className="deal-lever-name" aria-hidden="true">{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </fieldset>
  );
}

/** As alavancas da fase, com o que cada uma custa para nós e vale para eles. Depois da primeira resposta: o preço e mais uma. */
export default function Levers({ s, view, terms, worth, onEdit, onReset }: {
  s: F.FmCareerState;
  view: F.TableView;
  terms: Terms;
  worth: Record<string, number>;
  onEdit: (patch: Record<string, string | number | null>) => void;
  onReset: () => void;
}) {
  const { t } = useI18n();
  const { table, player, base, temperKnown } = view,
    user = F.getUserClub(s),
    sale = table.kind === "VENDA",
    now = terms as unknown as Record<F.TableLever, string | number | null>,
    was = base as unknown as Record<F.TableLever, string | number | null>,
    club = isClubSide(terms),
    price: F.TableLever = club ? "cashK" : "salaryK",
    credit = sale ? Infinity : F.creditLeftK(s),
    mates = user.players.filter((p) => !p.loan && p.contractMonths > 0 && !F.heldByMajor(s, p)),
    promises = F.promiseOptions(s, player),
    all: Extra[] = !club ? ["signingK", "promise", "releaseClauseK"]
      : sale ? ["laterK", "sellOnPct"]
        : table.kind === "EMPRESTIMO" ? ["goalBonusK"] : ["laterK", "goalBonusK", "sellOnPct", "swapId"],
    // Sem crédito, sem reserva ou sem promessa possível, a alavanca nem aparece.
    extras = all.filter((k) => now[k] || was[k] || (k === "laterK" ? credit >= 3 : k === "swapId" ? mates.length > 0 : k === "promise" ? promises.length > 0 : true)),
    open = extras.filter((k) => now[k] || was[k]),
    changed = table.round ? F.changedLevers(base, terms) : [],
    touched = changed.find((k) => !F.isPrice(k)),
    locked = (k: F.TableLever) => !!touched && touched !== k,
    monthly = !club,
    worthText = (k: F.TableLever) =>
      t(temperKnown ? (monthly ? "mesa.worthMonth" : "mesa.worth") : monthly ? "mesa.worthMonthGuess" : "mesa.worthGuess", { value: moneyK(Math.max(0, worth[k] ?? 0)) }),
    cap: Partial<Record<F.TableLever, number>> = { laterK: credit, goalBonusK: 500, sellOnPct: F.SELL_ON_LIMIT, signingK: Math.max(0, user.balanceK) },
    move = (k: F.TableLever) => (dir: 1 | -1) => {
      const value = Number(now[k]),
        step = k === "sellOnPct" ? 5 : k === "goalBonusK" ? 10 : stepOf(dir < 0 ? value - 0.1 : value),
        next = Math.min(cap[k] ?? Infinity, Math.max(k === "salaryK" ? 0.5 : 0, snap(value + dir * step, step)));
      onEdit({ [k]: next });
    },
    money = (k: F.TableLever, hint: ReactNode) => (
      <Lever key={k} label={t(LEVER[k])} hint={hint} locked={locked(k)} main={k === price}>
        <Stepper
          label={t(LEVER[k])}
          value={k === "sellOnPct" ? `${now[k]}%` : moneyK(Number(now[k]))}
          less={Number(now[k]) > (k === "salaryK" ? 0.5 : 0)}
          more={Number(now[k]) < (cap[k] ?? Infinity)}
          onMove={move(k)}
        />
      </Lever>
    ),
    raise = Math.max(0.5, Math.round((worth.promise ?? 0) * 2) / 2);
  const row = (k: Extra) => {
    switch (k) {
      case "laterK": {
        const text = t(sale ? "mesa.hint.laterIn" : "mesa.hint.later", { month: moneyK(F.installmentK(Number(now[k]))) });
        return money(k, `${text} ${worthText(k)}`);
      }
      case "goalBonusK":
        return money(k, `${t("mesa.hint.goal")} ${worthText(k)}`);
      case "sellOnPct":
        return money(k, `${t(sale ? "mesa.hint.sellOnOurs" : "mesa.hint.sellOn")} ${sale ? t("mesa.hint.sellOnCost", { value: moneyK(worth[k] ?? 0) }) : worthText(k)}`);
      case "signingK":
        return money(k, `${t("mesa.hint.signing")} ${worthText(k)}`);
      case "releaseClauseK":
        return money(k, `${t("mesa.hint.release")} ${worthText(k)}`);
      case "swapId":
        return (
          <Lever key={k} label={t(LEVER[k])} locked={locked(k)} hint={`${t("mesa.hint.swap")} ${now[k] ? worthText(k) : ""}`}>
            <select aria-label={t(LEVER[k])} value={now[k] ?? ""} onChange={(e) => onEdit({ swapId: e.target.value || null })}>
              <option value="">{t("mesa.nobody")}</option>
              {mates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nick} · {td(ROLE[p.role])} · {p.overall}{p.isStarter ? ` · ${t("fm.offer.starter")}` : ""}
                </option>
              ))}
            </select>
          </Lever>
        );
      case "promise":
        return (
          <Lever key={k} label={t(LEVER[k])} locked={locked(k)} hint={now[k] ? `${t("mesa.hint.promise", { raise: moneyK(raise) })} ${worthText(k)}` : t("mesa.hint.noPromise")}>
            <span className="deal-seg">
              {[...new Set([...promises, ...(was[k] ? [was[k] as F.PlayerPromiseKind] : [])])].map((p) => (
                <button key={p} type="button" aria-pressed={now[k] === p} onClick={() => onEdit({ promise: now[k] === p ? null : p })}>
                  {promiseLabel(p)}
                </button>
              ))}
            </span>
          </Lever>
        );
    }
  };
  return (
    <div className="deal-levers">
      <h2>{t(sale ? "mesa.ourAsk" : "mesa.ourOffer")}</h2>
      {money(price, club
        ? t(sale ? "mesa.hint.cashIn" : "mesa.hint.cash", { cash: moneyK(user.balanceK) })
        : t(player.clubId === user.id ? "mesa.hint.salaryOurs" : player.contractMonths > 0 ? "mesa.hint.salaryThere" : "mesa.hint.salaryFree", { now: moneyK(player.salaryK), club: table.clubName }))}
      {!club && (
        <Lever label={t(LEVER.months)} locked={locked("months")} hint={`${t("mesa.hint.monthsEnd", { until: untilText(s, F.termEnd(s, Number(now.months))) })} ${t(player.age >= 28 ? "mesa.hint.monthsLong" : player.age <= 22 ? "mesa.hint.monthsShort" : "mesa.hint.monthsAny")}`}>
          <span className="deal-seg" data-months>
            {F.CONTRACT_TERMS.map((m) => (
              <button key={m} type="button" aria-pressed={now.months === m} aria-label={t("mesa.piece.months", { value: m })} onClick={() => onEdit({ months: m })}>
                {m}
              </button>
            ))}
          </span>
        </Lever>
      )}
      {open.map(row)}
      {extras.length > open.length && (
        <p className="deal-adders">
          {extras.filter((k) => !open.includes(k)).map((k) => (
            <button key={k} type="button" disabled={locked(k)} onClick={() => onEdit({ [k]: leverDefault(s, table, player, terms, k) })}>
              + {t(LEVER[k])}
            </button>
          ))}
        </p>
      )}
      {changed.length > 0 && (
        <p className="deal-rule">
          {touched ? t("mesa.oneThing") : t("mesa.fromTheirAsk")}
          <button type="button" onClick={onReset}>{t("mesa.undo")}</button>
        </p>
      )}
    </div>
  );
}
