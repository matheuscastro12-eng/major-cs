// O que faz um jogador evoluir, na ficha dele: o treino individual do elenco, e na base a prioridade e o empréstimo.
import { useId } from "react";
import * as F from "../../engine/career/fmCareer";
import type { AcademyProspect, RealPlayer } from "../../data/realTeams";
import { useI18n } from "../../i18n";
import { go } from "../motion/screen";
import { fmHref } from "./fmRoutes";
import { dayFull, deskLine } from "./fmText";
import { decimal } from "./fmWeek";
import { focusText, orderText } from "./scoutText";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };
type Reach = { day: F.FmWorkday; block: F.TrainingBlock };

/** O dia que vira individual: o que já é dele, depois um de mira, depois um de jogada. Dia de outro jogador não se mexe. */
export function soloDay(s: F.FmCareerState, playerId: string): Reach | undefined {
  const { blocks } = F.getWeeklySchedule(s),
    days = F.openDays(s).map((day): Reach => ({ day, block: blocks[day] })),
    free = (kind: F.TrainingBlock["kind"]) => days.find(({ block }) => block.kind === kind && !block.playerId);
  return days.find(({ block }) => block.playerId === playerId) ?? free("AIM_DM") ?? free("UTILITARIO");
}

/** Marca o dia para ele e abre esse dia na Tática. */
export function TrainAlone({ s, set, p }: Props & { p: RealPlayer }) {
  const { t } = useI18n(),
    hint = useId(),
    reach = soloDay(s, p.id);
  if (!reach)
    return <p className="fm-note">{t("grow.noDay")} <a className="fm-goto" href={fmHref("staff", String(F.openDays(s)[0]))}>{t("career.taticaETreino")}</a></p>;
  const { day, block } = reach,
    odds = (playerId?: string) => `${decimal(F.growthOdds(s, p, F.weekBlocks(s).map((d) => (d.day === day ? { ...block, playerId } : d.block))).chance * 100, 0)}%`,
    open = () => go(fmHref("staff", String(day)), () => {
      if (block.playerId !== p.id) set(F.setTrainingBlock(s, day, { ...block, playerId: p.id }));
    });
  return (
    <>
      <button aria-describedby={hint} onClick={open}>{t("grow.solo", { day: dayFull(day) })}</button>
      <small className="fm-note" id={hint}>{p.overall >= p.potential ? t("scout.block.CEILING") : t("training.focusShare", { nick: p.nick, odds: odds(p.id), without: odds(), others: decimal(F.FOCUS_SHARE.others, 1) })}</small>
    </>
  );
}

/** Empresta um nome da base, ou chama de volta. */
export function LoanForm({ s, set, p, className }: Props & { p: AcademyProspect; className?: string }) {
  const { t } = useI18n(),
    loan = F.getAcademyLoan(s, p.id),
    clubs = F.loanDestinations(s, p.id),
    back = F.recallAcademyProspect(s, p.id);
  if (loan)
    return (
      <div className={className}>
        {t("deals.sem", { clubName: loan.clubName, weeksLeft: loan.weeksLeft })}
        <button disabled={back === s} onClick={() => set(back)}>{t("deals.chamarDeVolta")}</button>
      </div>
    );
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        set(F.loanAcademyProspect(s, p.id, String(data.get("club")), Number(data.get("weeks"))));
      }}
    >
      <select name="club" aria-label={t("deals.destino")}>
        {clubs.map((c) => <option key={c.id} value={c.id}>{c.name} · {Math.round(F.loanOdds(p, c) * 100)}%</option>)}
      </select>
      <input name="weeks" type="number" aria-label={t("deals.semanas")} required min={4} max={26} defaultValue={8} />{t("deals.sem2")}
      <button disabled={!!F.deskLock(s) || !clubs.length}>{t("deals.emprestar")}</button>
    </form>
  );
}

/** Os dois jeitos de um garoto evoluir. Um exclui o outro enquanto dura. */
export function BaseCare({ s, set, p }: Props & { p: AcademyProspect }) {
  const { t } = useI18n(),
    { academyFocus: focus } = F.getDepth(s),
    order = { do: "FOCUS", prospectId: p.id } as const,
    busy = focus?.prospectId === p.id,
    away = !!F.getAcademyLoan(s, p.id),
    lock = F.deskLock(s);
  return (
    <section>
      <h3>{t("grow.base")}</h3>
      {busy ? <p>{focusText(focus)}</p> : !away && (
        <>
          <button disabled={!!F.orderBlocker(s, order)} onClick={() => set(F.giveScoutOrder(s, order))}>{t("grow.focus")}</button>
          <small className="fm-note">{orderText(s, order)}</small>
        </>
      )}
      {!busy && (
        <>
          <LoanForm s={s} set={set} p={p} className="fm-file-loan" />
          <small className="fm-note">{lock ? deskLine(s) : !away && !F.loanDestinations(s, p.id).length ? t("grow.noClub") : t("grow.loan")}</small>
        </>
      )}
    </section>
  );
}
