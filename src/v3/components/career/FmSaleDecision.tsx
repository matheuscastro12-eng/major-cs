import { useI18n, td } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import Portrait from "../PlayerJerseyPortrait";
import { Effects } from "./Effects";
import { decimal, moneyK } from "./fmWeek";
import { clubOf, dayFull, effectRows, findPlayer, outcomeText } from "./fmText";
import type { SaleDecision } from "./overview";
import { ROLE } from "./roles";

/** O que muda se a venda sair, calculado numa cópia. */
function SaleEffects({ s, d }: { s: F.FmCareerState; d: SaleDecision }) {
  const { t } = useI18n();
  const p = findPlayer(s, d.ref.playerId),
    sold = F.resolveDecision(s, d.id, "ACCEPT").state,
    was = new Set(F.orderedStarters(s).map((x) => x.id)),
    enters = F.orderedStarters(sold).find((x) => !was.has(x.id)),
    chemistry = effectRows(s, sold).filter(([k]) => k === t("career.quimica"));
  if (!p) return null;
  return (
    <ul className="fm-sale-effects">
      <li>
        <span>{t("career.caixa")}</span>
        <b>{moneyK(F.getUserClub(s).balanceK)} → {moneyK(F.getUserClub(sold).balanceK)}</b>
      </li>
      <li>{enters ? t("fm.offer.steps", { nick: enters.nick }) : t("fm.offer.same")}</li>
      {!F.getUserClub(sold).players.some((x) => !x.isStarter && x.role === p.role) && (
        <li className="fm-no-cover">{t("fm.offer.noCover", { role: td(ROLE[p.role]) })}</li>
      )}
      {chemistry.length > 0 && (
        <li>
          <Effects rows={chemistry} />
        </li>
      )}
    </ul>
  );
}

/** Termos da proposta e quem está na mesa. */
export function SaleTerms({ s, d }: { s: F.FmCareerState; d: SaleDecision }) {
  const { t } = useI18n();
  const { ref } = d,
    p = findPlayer(s, ref.playerId),
    buyer = clubOf(s, ref.buyerId);
  if (!p || !buyer) return null;
  const due = d.dueDay ?? d.openedDay,
    text = { buyer: buyer.name, amount: moneyK(ref.priceK), nick: p.nick };
  return (
    <div className="fm-sale">
      <p className="fm-body">
        {due === F.absDay(s)
          ? t("fm.offer.bodyToday", text)
          : t("fm.offer.body", { ...text, day: dayFull(due) })}
      </p>
      <div className="fm-sale-who">
        <Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} />
        <div>
          <b>{p.nick}</b>
          <span>
            {td(ROLE[p.role])} · {t(p.isStarter ? "fm.offer.starter" : "fm.offer.bench")}
          </span>
          <span>{t("roster.mesesRestantes", { contractMonths: p.contractMonths })}</span>
        </div>
        <dl>
          <div className="fm-price">
            <dt>{buyer.tag}</dt>
            <dd>{moneyK(ref.priceK)}</dd>
          </div>
          <div>
            <dt>Rating</dt>
            <dd>{decimal(p.stats.rating, 2)}</dd>
          </div>
          <div>
            <dt>{t("career.moral")}</dt>
            <dd>{Math.round(p.morale)}</dd>
          </div>
        </dl>
      </div>
      {F.isPending(d) && <SaleEffects s={s} d={d} />}
    </div>
  );
}

/** Aceitar passa por confirmação, com o foco em Cancelar. */
export default function FmSaleDecision({
  s,
  set,
  d,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  d: SaleDecision;
}) {
  const { t } = useI18n();
  const [asking, ask] = useState(false),
    sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (asking) sheet.current?.showModal();
  }, [asking]);
  if (!F.isPending(d))
    return (
      <p role="status" className="fm-answer">
        {outcomeText(s, d)}
      </p>
    );
  const choices = F.getDecisionChoices(s, d.id),
    nick = findPlayer(s, d.ref.playerId)?.nick ?? "—",
    due = dayFull(d.dueDay ?? d.openedDay),
    answer = (c: F.DecisionChoice) => set(F.resolveDecision(s, d.id, c).state);
  return (
    <>
      {d.status === "DEFERRED" && <small role="status">{outcomeText(s, d)}</small>}
      <button className="fm-choice" data-main onClick={() => ask(true)}>
        {t("fm.offer.review")}
      </button>
      <button className="fm-choice" onClick={() => answer("DECLINE")}>
        {t("fm.offer.decline")}
      </button>
      {choices.includes("DEFER") && (
        <button className="fm-choice" onClick={() => answer("DEFER")}>
          {t("fm.offer.defer", { day: due })}
        </button>
      )}
      {choices.includes("LAPSE") && (
        <button className="fm-choice" onClick={() => answer("LAPSE")}>
          {t("fm.offer.lapse")}
        </button>
      )}
      {asking && (
        <dialog ref={sheet} className="sheet fm-ask" aria-labelledby="fm-sale-title" onClose={() => ask(false)}>
          <h2 id="fm-sale-title">{t("fm.offer.confirmTitle", { nick })}</h2>
          <p>
            {t("fm.offer.confirmBody", {
              buyer: clubOf(s, d.ref.buyerId)?.name ?? "—",
              amount: moneyK(d.ref.priceK),
            })}
          </p>
          <SaleEffects s={s} d={d} />
          <div className="fm-ask-actions">
            <button autoFocus onClick={() => sheet.current?.close()}>
              {t("depth.cancelar")}
            </button>
            <button
              className="action"
              onClick={() => {
                sheet.current?.close();
                answer("ACCEPT");
              }}
            >
              {t("fm.offer.accept")}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
