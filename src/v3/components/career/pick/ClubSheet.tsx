// A ficha do clube escolhido: o escudo, os cinco com foto e os quatro números que dizem o tamanho da tarefa. Lê a carreira
// que vai começar, e não a tabela: o que aparece aqui é o que a pessoa encontra na primeira tela.
import { useMemo } from "react";
import type { ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { PLAYER_ROLES } from "../../../data/realTeams";
import { dormantOrg } from "../../../data/dormantOrgs";
import { RoleBadgeIcon } from "../../CsIcons";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { glued, leftMark, levelLine, nextMatch } from "../arrival/arrivalText";
import { moneyK } from "../fmWeek";
import { ROLE } from "../roles";
import { awayLine, DIFFICULTY, FEAT, REGION, TEMPER } from "./pickText";

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <dd>{note}</dd>
    </div>
  );
}

type Props = { s: F.FmCareerState; children?: ReactNode };
export default function ClubSheet(props: Props) {
  return F.isBuilding(props.s) ? <ComebackSheet {...props} /> : <TeamSheet {...props} />;
}

/** Sem time, a ficha é o passado e o que ele põe na mesa: dinheiro, torcida, cobrança e prazo. */
function ComebackSheet({ s, children }: Props) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    org = dormantOrg(s.rebuild?.orgId),
    [debt] = F.getDepth(s).debts,
    fans = Math.round(s.hltv.fanSupport),
    [temper, note] = org ? TEMPER[org.temper] : (["volta.NOVA", "volta.NOVA.note"] as const);
  return (
    <div className="pick-club">
      <div className="pick-head">
        <span className="fm-crest" data-travel={`escudo-${club.id}`}><Logo id={club.id} clubs={s.clubs} /></span>
        <h2 data-fm-focus tabIndex={-1} data-long={club.name.length > 12 || undefined}>{club.name}</h2>
        <p><span>{t("pick.place", { rank: club.vrsRank })}</span> <span>{t(REGION[club.region])}</span></p>
        {org && <p>{t("volta.stopped", { year: org.left })}</p>}
      </div>
      {children}
      {org && (
        <div className="pick-past">
          <h3>{t("volta.past")}</h3>
          <ul>
            {org.feats.map((f) => (
              <li key={f.event + f.year} data-title={f.place === 1 || undefined}><b>{t(FEAT[f.place])}</b> <span>{f.event}</span> <span>{f.year}</span></li>
            ))}
          </ul>
        </div>
      )}
      <ul className="pick-five" aria-label={t("volta.vacant")}>
        {PLAYER_ROLES.map((role) => (
          <li key={role}>
            <span className="pick-hole"><RoleBadgeIcon role={role} /></span>
            <b>{td(ROLE[role])}</b>
            <span>{t("montar.open")}</span>
          </li>
        ))}
      </ul>
      <dl className="pick-facts">
        <Fact label={t("volta.start")} value={t(temper)} note={t(note)} />
        <Fact label={t("pick.asks")} value={t("pick.top", { goal: F.askedRank(s.rebuild!) })} note={t("volta.asksNote")} />
        <Fact label={t("career.caixa")} value={moneyK(club.balanceK)} note={t("volta.sponsor", { value: moneyK(club.monthlySponsorK) })} />
        <Fact label={t("volta.deadline")} value={t("montar.weeks", { count: F.BUILD_WEEKS })} note={t("volta.deadlineNote")} />
        <Fact label={t("volta.fans")} value={`${fans}/100`} note={t(fans >= 70 ? "volta.fansFull" : fans >= 45 ? "volta.fansSome" : "volta.fansNew")} />
        {debt && <Fact label={t("volta.debt")} value={moneyK(debt.perMonthK * debt.monthsLeft)} note={t("volta.debtNote", { value: moneyK(debt.perMonthK), months: debt.monthsLeft })} />}
      </dl>
    </div>
  );
}

function TeamSheet({ s, children }: Props) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    { goal, level, starters, match, balanceK, monthly } = useMemo(() => ({ ...F.squadReport(s), ...F.buildFinanceReport(s), match: nextMatch(s) }), [s]),
    next = match?.odds.rivals.find((x) => x.next),
    [first] = s.brazilMilestones;
  return (
    <div className="pick-club">
      <div className="pick-head">
        <span className="fm-crest" data-travel={`escudo-${club.id}`}><Logo id={club.id} clubs={s.clubs} /></span>
        <h2 data-fm-focus tabIndex={-1} data-long={club.name.length > 12 || undefined}>{club.name}</h2>
        <p><span>{t("pick.place", { rank: club.vrsRank })}</span> <span>{t(REGION[club.region])}</span></p>
        {first && <p>{t("pick.steps", { total: s.brazilMilestones.length, step: td(first.label) })}</p>}
      </div>
      {children}
      <ul className="pick-five">
        {starters.map(({ player: p }) => {
          const note = F.inheritedNote(s, p);
          return (
            <li key={p.id}>
              <Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} />
              <b>{p.nick}</b>
              <span>{td(ROLE[p.role])} {p.overall}</span>
              {note && <span data-gone={F.hasLeft(p) || undefined}>{leftMark(note.reason)}</span>}
            </li>
          );
        })}
      </ul>
      <dl className="pick-facts">
        <Fact label={t("ut.dificuldade")} value={t(DIFFICULTY[F.difficultyOf(level)])} note={levelLine(goal, level)} />
        <Fact label={t("pick.asks")} value={t("pick.top", { goal })} note={awayLine(club.vrsRank - goal)} />
        <Fact label={t("career.caixa")} value={moneyK(balanceK)} note={t(monthly.netK >= 0 ? "chegada.sobra" : "chegada.falta", { payroll: glued(moneyK(monthly.payrollK)), net: glued(moneyK(Math.abs(monthly.netK))) })} />
        {match && next && <Fact label={t("pick.debut")} value={`${Math.round(next.chance * 100)}%`} note={`${match.line}. ${td(match.odds.name)}`} />}
      </dl>
    </div>
  );
}
