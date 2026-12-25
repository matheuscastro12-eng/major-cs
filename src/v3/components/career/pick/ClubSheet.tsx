// A ficha do clube escolhido: o escudo, os cinco com foto e os quatro números que dizem o tamanho da tarefa. Lê a carreira
// que vai começar, e não a tabela: o que aparece aqui é o que a pessoa encontra na primeira tela.
import { useMemo } from "react";
import type { ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { glued, leftMark, levelLine, nextMatch } from "../arrival/arrivalText";
import { moneyK } from "../fmWeek";
import { ROLE } from "../roles";
import { awayLine, DIFFICULTY, REGION } from "./pickText";

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <dd>{note}</dd>
    </div>
  );
}

export default function ClubSheet({ s, children }: { s: F.FmCareerState; children?: ReactNode }) {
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
