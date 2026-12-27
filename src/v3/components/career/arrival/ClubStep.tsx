// Etapa 1, o clube: o nome, a meta no ranking e o que manda na semana.
import type { ReactNode } from "react";
import { MAJOR_FIELD } from "../../../data/tournaments";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import NumberShift from "../../motion/NumberShift";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { moneyK } from "../fmWeek";
import { ROLE } from "../roles";
import { glued, ladder, leftRows, nextMatch, placeLine } from "./arrivalText";

/** O clube entre os vizinhos do ranking, com a linha até onde a meta alcança. */
function Ladder({ s, goal }: { s: F.FmCareerState; goal: number }) {
  const { t } = useI18n(),
    us = F.getUserClub(s),
    at = new Map(s.clubs.map((c) => [c.vrsRank, c]));
  return (
    <ol className="arr-ladder">
      {ladder(us.vrsRank, goal, s.clubs.length).map((rank) => {
        const club = rank && at.get(rank);
        if (!club) return <li key="corte" data-cut aria-hidden="true" />;
        return (
          <li key={rank} data-us={club === us || undefined} data-met={rank <= goal || undefined} data-near={Math.abs(rank - us.vrsRank) <= 1 || rank === goal || undefined}>
            <span className="fm-crest"><Logo id={club.id} clubs={s.clubs} /></span>
            <span>#{rank}</span>
            {rank === goal && <b>{t("chegada.faixa", { goal })}</b>}
          </li>
        );
      })}
    </ol>
  );
}

function Fact({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
      {note && <dd>{note}</dd>}
    </div>
  );
}

export default function ClubStep({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    goal = F.goalRank(s),
    // Pedido que cita o Major é conferido pelo Major: a primeira tela já diz isso, com a linha do convite.
    { major, lastSeason } = F.yearAsk(s),
    // Quem chega no meio do ano pode ter até o fim do seguinte: vale o pedido como o conselho escreveu.
    quoted = !!major || lastSeason > s.season,
    { confidence } = F.getBoardReport(s),
    { balanceK, monthly } = F.buildFinanceReport(s),
    squad = F.getSquadHierarchy(s),
    inherited = leftRows(s),
    voice = club.players.filter((p) => !F.hasLeft(p)).sort((a, b) => squad[b.id].influence - squad[a.id].influence)[0],
    match = nextMatch(s),
    journey = s.brazilMilestones.find((m) => !m.completed),
    left = monthly.netK >= 0;
  return (
    <div className="arr-club">
      <img src="/art/mode-manager.webp" alt="" width={1280} height={720} />
      <div className="arr-club-head">
        <span className="fm-crest" data-travel={`escudo-${club.id}`}><Logo id={club.id} clubs={s.clubs} /></span>
        <h1 data-fm-focus tabIndex={-1} data-long={club.name.length > 12 || undefined}>{club.name}</h1>
        {inherited.length > 0 && (
          <ul className="arr-left">
            {inherited.map(({ players, gone, title, text }) => (
              <li key={title} data-gone={gone || undefined}>
                <span>{players.map((p) => <Portrait key={p.id} nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} size="sm" />)}</span>
                <p><b>{title}</b> <span>{text}</span></p>
              </li>
            ))}
          </ul>
        )}
        <p>
          <b>{quoted ? t("chegada.pedido", { ask: td(s.board.expectation) }) : t("chegada.meta", { goal })}</b>{" "}
          {major ? t("chegada.corte", { rank: club.vrsRank, last: MAJOR_FIELD }) : placeLine(club.vrsRank, goal)}
        </p>
        {journey && <p>{t("chegada.jornada", { step: td(journey.label) })}</p>}
        <Ladder s={s} goal={goal} />
      </div>
      <dl className="arr-facts">
        <Fact label={t("chegada.manda")} note={t("chegada.confianca", { value: Math.round(confidence) })}>{t("data.inbox.conselho")}</Fact>
        <Fact label={t("career.caixa")} note={t(left ? "chegada.sobra" : "chegada.falta", { payroll: glued(moneyK(monthly.payrollK)), net: glued(moneyK(Math.abs(monthly.netK))) })}>
          <NumberShift value={Math.round(balanceK)} format={moneyK} memory={`${club.id}:caixa`} place="above" />
        </Fact>
        {voice && (
          <Fact label={t("chegada.lider")} note={td(ROLE[voice.role])}>
            <Portrait nick={voice.nick} playerId={voice.id} displayClubId={voice.clubId} clubs={s.clubs} size="sm" /> {voice.nick}
          </Fact>
        )}
        <Fact label={t(s.matchHistory.length ? "chegada.daSemana" : "chegada.campeonato")} note={match && [match.line, match.wait].filter(Boolean).join(" · ")}>
          {match ? td(match.odds.name) : t("fm.overview.noFixture")}
        </Fact>
      </dl>
    </div>
  );
}
