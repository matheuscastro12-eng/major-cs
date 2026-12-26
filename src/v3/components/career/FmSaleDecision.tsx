import { useI18n, td } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import Portrait from "../PlayerJerseyPortrait";
import { afterExit } from "../motion/afterExit";
import { SaleEffects } from "./deal/Effect";
import { wishText } from "./deal/dealText";
import { go } from "../motion/screen";
import { fmHref } from "./fmRoutes";
import { clubOf, dayFull, deskLine, findPlayer, opensText, outcomeText, saleReason, signed } from "./fmText";
import { decimal, moneyK } from "./fmWeek";
import type { SaleDecision } from "./overview";
import { ROLE } from "./roles";
import { featText } from "./story/storyText";

/** Um campeonato segura a proposta: ninguém responde, e o prazo volta inteiro. */
const waitsMarket = (why: F.SaleBlocker | null) => why === "MAJOR" || why === "CLOSED" || why === "BUYER_PLAYING";

/** Termos da proposta e quem está na mesa. */
export function SaleTerms({ s, d }: { s: F.FmCareerState; d: SaleDecision }) {
  const { t } = useI18n();
  const { ref } = d,
    p = findPlayer(s, ref.playerId),
    buyer = clubOf(s, ref.buyerId);
  if (!p || !buyer) return null;
  const due = d.dueDay ?? d.openedDay,
    pledge = F.releasePledge(s, p.id, ref.priceK),
    text = { buyer: buyer.name, amount: moneyK(ref.priceK), nick: p.nick },
    feat = F.featOf(s, p.id),
    why = F.isPending(d) ? F.saleBlocker(s, ref) : null;
  return (
    <div className="fm-sale">
      <p className="fm-body">
        {waitsMarket(why) ? t(why === "MAJOR" ? "fm.offer.bodyMajor" : "fm.offer.bodyHeld", text) : due === F.absDay(s)
          ? t("fm.offer.bodyToday", text)
          : t("fm.offer.body", { ...text, day: dayFull(due) })}
      </p>
      {feat && <p className="fm-note">{t("fm.offer.saw", { feat: featText(feat) })}</p>}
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
      {F.isPending(d) && (
        <>
          <SaleEffects s={s} player={p} cashK={ref.priceK} />
          {pledge && (
            <p className="fm-note">
              {t(pledge.breaks ? "fm.offer.pledgeBreaks" : "fm.offer.pledgeSafe", { nick: p.nick, min: moneyK(pledge.minK), morale: signed(F.PROMISE_TOLL.QUEBRADA.morale), bond: signed(F.PROMISE_TOLL.QUEBRADA.bond) })}
            </p>
          )}
          <p className="fm-note">{wishText(p.nick, F.saleMood(s, p, buyer))}</p>
        </>
      )}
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
  const why = F.saleBlocker(s, d.ref);
  const major = why === "MAJOR" ? F.ourMajorLock(s, d.ref.playerId) : null;
  if (major) return (
    <>
      <button className="fm-choice" data-main disabled aria-describedby="fm-sale-major">
        <span>{t("fm.offer.review")}</span>
        <small>{opensText(s, major)}</small>
      </button>
      <p id="fm-sale-major" role="status" className="fm-note">{saleReason("MAJOR")}</p>
    </>
  );
  if (why && waitsMarket(why)) return <p role="status" className="fm-note">{why === "CLOSED" ? deskLine(s) : saleReason(why)}</p>;
  const choices = F.getDecisionChoices(s, d.id),
    player = findPlayer(s, d.ref.playerId),
    nick = player?.nick ?? "—",
    talking = F.openTables(s).find((x) => x.decisionId === d.id),
    talk = talking ? s : F.openSaleTable(s, d.id),
    table = talking ?? F.openTables(talk).find((x) => x.decisionId === d.id),
    due = dayFull(d.dueDay ?? d.openedDay),
    answer = (c: F.DecisionChoice) => set(F.resolveDecision(s, d.id, c).state);
  return (
    <>
      {d.status === "DEFERRED" && <small role="status">{outcomeText(s, d)}</small>}
      <button className="fm-choice" data-main onClick={() => ask(true)}>
        {t("fm.offer.review")}
      </button>
      {table && (
        <button
          className="fm-choice"
          onClick={() => go(fmHref("mercado", table.id), () => {
            if (talk !== s) set(talk);
          })}
        >
          <span>{t(talking ? "mesa.sitAgain" : "fm.offer.haggle")}</span>
          <small>{t("fm.offer.haggleNote")}</small>
        </button>
      )}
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
        <dialog ref={sheet} className="sheet fm-ask" aria-labelledby="fm-sale-title" onClose={afterExit(() => ask(false))}>
          <h2 id="fm-sale-title">{t("fm.offer.confirmTitle", { nick })}</h2>
          <p>
            {t("fm.offer.confirmBody", {
              buyer: clubOf(s, d.ref.buyerId)?.name ?? "—",
              amount: moneyK(d.ref.priceK),
            })}
          </p>
          {player && <SaleEffects s={s} player={player} cashK={d.ref.priceK} />}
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
