import { useState } from "react";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { RealPlayer } from "../../../data/realTeams";
import { clubOf, languageText, saleReason, signed, termText } from "../fmText";
import { cash as moneyK } from "../spotText";
import { LEVER, pieceText, ppRange, ppText, promiseLabel, signProblemText, toneOf, wishText } from "./dealText";
import { Effect, SaleEffects, WordEffects } from "./Effect";
import { usePress } from "./press";

type Props = { s: F.FmCareerState; table: F.NegotiationTable; player: RealPlayer };
/** O que a assinatura mudou, guardado na hora do clique: a apresentação compara o previsto com o que veio. */
export interface Receipt { impact: F.ArrivalImpact; range: readonly [number, number]; starter: boolean }


/** O papel com tudo que foi combinado, dos dois lados. */
function Paper({ s, table, player, children }: Props & { children: ReactNode }) {
  const { t } = useI18n();
  const sale = table.kind === "VENDA",
    money = sale || table.kind === "COMPRA" || table.kind === "EMPRESTIMO",
    { club, player: deal } = table,
    rows: [string, string][] = [];
  if (money) {
    rows.push([t(LEVER.cashK), moneyK(club.cashK)]);
    if (club.laterK) rows.push([t(LEVER.laterK), t("mesa.paper.thrice", { value: moneyK(F.installmentK(club.laterK)) })]);
    if (club.swapId) rows.push([t(LEVER.swapId), pieceText(s, "swapId", club.swapId)]);
    if (club.goalBonusK) rows.push([t(LEVER.goalBonusK), moneyK(club.goalBonusK)]);
    if (club.sellOnPct) rows.push([t(LEVER.sellOnPct), `${club.sellOnPct}%`]);
  }
  if (!sale) {
    rows.push([t(LEVER.salaryK), moneyK(table.kind === "EMPRESTIMO" ? player.salaryK : deal.salaryK)]);
    rows.push([t(LEVER.months), table.kind === "EMPRESTIMO" ? t("mesa.paper.weeks", { n: F.loanWeeks(s) }) : termText(s, deal.months)]);
    if (table.kind !== "EMPRESTIMO") {
      if (deal.signingK) rows.push([t(LEVER.signingK), moneyK(deal.signingK)]);
      if (deal.releaseClauseK) rows.push([t(LEVER.releaseClauseK), moneyK(deal.releaseClauseK)]);
      if (deal.promise) rows.push([t(LEVER.promise), promiseLabel(deal.promise)]);
    }
  }
  return (
    <div className="deal-paper">
      <h2>{t("mesa.paper")}</h2>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      {children}
    </div>
  );
}

/** Aperto de mão dado: onde o reforço entra, o que a chegada mexe e a linha da assinatura. */
export function Signing({ s, set, table, player, onSign }: Props & { set: (next: F.FmCareerState) => void; onSign: (receipt: Receipt | null) => void }) {
  const { t } = useI18n();
  const renewal = table.kind === "RENOVACAO",
    nowK = F.costNowK(table),
    { swapId } = table.club,
    salaryK = table.kind === "EMPRESTIMO" ? player.salaryK : table.player.salaryK,
    promised = table.player.promise === "TITULAR_FIXO" || table.player.promise === "TITULAR_AWP",
    range = renewal ? null : F.arrivalRange(s, player, salaryK, nowK, swapId),
    // Sem os cinco, quem assina joga.
    building = F.isBuilding(s),
    [starter, place] = useState(() => building || promised || (!!range && range[0] + range[1] > 0)),
    [leaving, leave] = useState(false),
    impact = renewal ? null : F.arrivalImpact(s, player, salaryK, starter, nowK, swapId),
    slot = renewal ? null : F.slotFor(s, player, swapId),
    problem = F.signProblem(s, table),
    user = F.getUserClub(s),
    walk = table.kind === "COMPRA" || table.kind === "EMPRESTIMO" ? table.clubName : table.playerNick,
    press = usePress(String(leaving));
  const sign = () => {
    onSign(impact && range ? { impact, range, starter } : null);
    set(F.signTable(s, table.id, starter));
  };
  return (
    <div className="deal-cols deal-closing">
      <div>
        {impact && range ? (
          <>
            <h2>{t("mesa.close.where")}</h2>
            {building ? <p>{t("mesa.close.inOpen")}</p> : <span className="deal-seg" data-wide>
              <button type="button" aria-pressed={starter} onClick={() => place(true)}>
                {slot ? t("mesa.close.inFor", { nick: slot.nick }) : t("mesa.close.inOpen")}
              </button>
              <button type="button" aria-pressed={!starter} onClick={() => place(false)}>{t("mesa.close.bench")}</button>
            </span>}
            {promised && !starter && <p className="deal-warn" role="status">{t("mesa.close.promised", { nick: player.nick })}</p>}
            <ul className="deal-effects">
              {starter ? (
                <Effect
                  label={t("mesa.close.field")}
                  value={ppRange(range[0], range[1])}
                  tone={range[0] > 0 ? "up" : range[1] < 0 ? "down" : undefined}
                  note={t("mesa.close.fieldNote")}
                />
              ) : (
                <Effect label={t("mesa.close.field")} value={ppText(0)} note={t("mesa.close.fieldBench")} />
              )}
              <WordEffects words={impact.words} />
              {impact.out && <Effect label={t("mesa.close.out")} value={impact.out.nick} tone="down" note={t("mesa.close.morale", { value: signed(impact.out.morale) })} />}
              <Effect
                label={t("career.quimica")}
                value={signed(impact.chemistry)}
                tone={toneOf(impact.chemistry)}
                note={[languageText(s, player), !impact.sameRole && t("mesa.close.role")].filter(Boolean).join(" ")}
              />
              <Effect
                label={t("mesa.close.payroll")}
                value={`${moneyK(impact.payrollK[0])} → ${moneyK(impact.payrollK[1])}`}
                note={t("mesa.close.rank", { rank: impact.wageRank })}
              />
              {impact.jealous.length > 0 && (
                <Effect label={t("mesa.close.jealous")} value={impact.jealous.map((x) => x.nick).join(", ")} tone="down" note={t("mesa.close.jealousNote", { value: signed(impact.jealous[0].morale) })} />
              )}
              {impact.fans !== 0 && <Effect label={t("mesa.close.fans")} value={signed(impact.fans)} tone={toneOf(impact.fans)} />}
              {impact.board !== 0 && <Effect label={t("mesa.close.board")} value={signed(impact.board)} tone={toneOf(impact.board)} note={t("mesa.close.boardNote")} />}
            </ul>
          </>
        ) : (
          <>
            <h2>{t("mesa.close.stays", { nick: player.nick })}</h2>
            <ul className="deal-effects">
              <Effect label={t("mesa.close.payroll")} value={`${moneyK(s.finances.monthlyPayrollK)} → ${moneyK(s.finances.monthlyPayrollK - player.salaryK + salaryK)}`} />
              <Effect label={t("career.moral")} value="+6" tone="up" />
              {nowK > 0 && <Effect label={t("career.caixa")} value={`${moneyK(user.balanceK)} → ${moneyK(user.balanceK - nowK)}`} />}
            </ul>
          </>
        )}
      </div>
      <Paper s={s} table={table} player={player}>
        {table.player.promise && !renewal && <p className="deal-warn">{t("mesa.paper.promise")}</p>}
        <span className="deal-line-blank">{player.nick}</span>
        {problem && <p className="deal-warn" role="status">{signProblemText(s, problem)}</p>}
        {leaving ? (
          <>
            <p className="deal-warn" role="status">{t("mesa.risk.agreed", { club: walk })}</p>
            <div className="fm-choices">
              <button type="button" className="fm-choice" autoFocus onClick={() => leave(false)}>{t("mesa.thinkAgain")}</button>
              <button type="button" className="fm-choice" {...press(() => set(F.leaveTable(s, table.id)))}>{t("mesa.giveUp")}</button>
            </div>
          </>
        ) : (
          <div className="fm-choices">
            <button type="button" className="fm-choice deal-send" data-main disabled={!!problem} {...press(sign)}>
              <span>{t("mesa.sign")}</span>
              {nowK > 0 && <small>{t("mesa.cost.now", { value: moneyK(nowK) })}</small>}
            </button>
            <button type="button" className="fm-goto" onClick={() => leave(true)}>{t("mesa.giveUp")}</button>
          </div>
        )}
      </Paper>
    </div>
  );
}

/** Venda combinada: o que entra, o que o time perde e quem sente. */
export function SaleClosing({ s, set, table, player }: Props & { set: (next: F.FmCareerState) => void }) {
  const { t } = useI18n();
  const { cashK, laterK, sellOnPct } = table.club,
    user = F.getUserClub(s),
    buyer = clubOf(s, table.clubId),
    problem = F.saleProblem(s, table),
    press = usePress(table.id);
  return (
    <div className="deal-cols deal-closing">
      <div>
        <h2>{t("mesa.sale.cost", { nick: player.nick })}</h2>
        <SaleEffects s={s} player={player} cashK={cashK} laterK={laterK} />
        {buyer && <p className="fm-note">{wishText(player.nick, F.saleMood(s, player, buyer))}</p>}
      </div>
      <Paper s={s} table={table} player={player}>
        {laterK + sellOnPct > 0 && <p className="fm-note">{t("mesa.sale.later")}</p>}
        <span className="deal-line-blank">{user.name}</span>
        {problem && <p className="deal-warn" role="status">{saleReason(problem)}</p>}
        <div className="fm-choices" data-fm-answers>
          <button type="button" className="fm-choice deal-send" data-main disabled={!!problem} {...press(() => set(F.closeSaleTable(s, table.id)))}>
            <span>{t("mesa.sale.sign")}</span>
            <small>{t("mesa.cost.in", { value: moneyK(cashK) })}</small>
          </button>
          <button type="button" className="fm-goto" {...press(() => set(F.leaveSaleTable(s, table.id)))}>{t("mesa.giveUp")}</button>
        </div>
      </Paper>
    </div>
  );
}
