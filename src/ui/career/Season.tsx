import { userTeam } from '../../fm/dynamics';
import { GOAL_LABELS, STAGE_LABELS, meetsGoal } from '../../fm/season';
import { currentFixtures, standings } from '../../fm/tournament';
import { scenarioById } from '../../fm/worldGen';
import type { CareerState, TournamentState } from '../../fm/types';
import { OUTCOME_LABELS } from '../labels';
import { PanelHead, TeamLogo } from '../kit';
import type { TabProps } from './shared';

function Tournament({ career, tournament, title }: { career: CareerState; tournament: TournamentState; title?: string }) {
  const table = standings(tournament);
  const fixtures = currentFixtures(tournament);
  return (
    <section className="rtm-panel ch-pad">
      <PanelHead title={title ?? tournament.name}
        note={tournament.finished
          ? tournament.championId && tournament.format !== 'swiss' ? `Encerrado. Campeão: ${career.teams[tournament.championId].name}.` : 'Encerrado.'
          : tournament.format === 'swiss' ? `Rodada ${tournament.round}. ${tournament.winsToAdvance} vitórias avançam, ${tournament.lossesToExit} derrotas eliminam.` : `Rodada ${tournament.round} de ${tournament.totalRounds}.`} />
      <div className="rtm-scroll-x">
        <table className="rtm-table">
          <thead><tr><th>Time</th><th className="is-num">V</th><th className="is-num">D</th><th className="is-num">Mapas</th><th>Situação</th></tr></thead>
          <tbody>
            {table.map((entry) => (
              <tr key={entry.teamId} data-me={entry.teamId === career.userTeamId}>
                <td><span className="rtm-team"><TeamLogo team={career.teams[entry.teamId]} size={26} /><strong>{career.teams[entry.teamId].name}</strong></span></td>
                <td className="is-num">{entry.wins}</td><td className="is-num">{entry.losses}</td>
                <td className="is-num">{entry.mapDiff > 0 ? '+' : ''}{entry.mapDiff}</td>
                <td>{entry.status === 'alive' ? 'Na disputa' : entry.status === 'advanced' ? 'Avançou' : 'Eliminado'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {fixtures.length > 0 && (
        <ul className="se-fixtures">
          {fixtures.map((f) => (
            <li key={f.id} data-me={f.isUserMatch}>
              {f.teamIds.map((id, slot) => (
                <span key={id} className="rtm-team"><TeamLogo team={career.teams[id]} size={22} /><strong>{career.teams[id].name}</strong><b className="rtm-num">{f.mapScore ? f.mapScore[slot] : '–'}</b></span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Season({ career }: TabProps) {
  const team = userTeam(career);
  const goal = scenarioById(career.scenarioId).goal;
  const top = career.rankingIds.slice(0, 30);
  const rows = top.includes(team.id) ? top : [...top, team.id];
  const rivals = Object.values(career.history.reduce<Record<string, { id: string; wins: number; losses: number }>>((acc, match) => {
    const entry = (acc[match.opponentId] ??= { id: match.opponentId, wins: 0, losses: 0 });
    if (match.won) entry.wins++; else entry.losses++;
    return acc;
  }, {})).sort((a, b) => b.wins + b.losses - a.wins - a.losses).slice(0, 8);

  return (
    <div className="ch-cols se-cols">
      <section className="rtm-panel ch-pad">
        <PanelHead title="Ranking VRS" note="Top 30 do mundo. Cada série de qualquer time move os pontos." />
        <table className="rtm-table">
          <thead><tr><th className="is-num">#</th><th>Time</th><th className="se-region">Região</th><th className="is-num">Pontos</th></tr></thead>
          <tbody>
            {rows.map((id, i) => {
              const t = career.teams[id];
              return (
                <tr key={id} data-me={id === team.id} data-cut={i === 30}>
                  <td className="is-num">{t.worldRank}</td>
                  <td><span className="rtm-team"><TeamLogo team={t} size={26} /><strong>{t.name}</strong></span></td>
                  <td className="rtm-dim se-region">{t.region}</td>
                  <td className="is-num">{t.vrsPoints.toLocaleString('pt-BR')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="ch-stack">
        <section className="rtm-panel ch-pad">
          <PanelHead title="Metas da temporada" note={`${GOAL_LABELS[goal]}: ${meetsGoal(career, goal) ? 'cumprida' : 'ainda em aberto'}.`} />
          <ul className="se-goals">
            {scenarioById(career.scenarioId).objectives.map((text) => <li key={text}>{text}</li>)}
          </ul>
          <ol className="se-stages">
            {Object.entries(career.stageOutcomes).filter(([stage]) => stage !== 'bootcamp' && stage !== 'major_prep').map(([stage, outcome]) => (
              <li key={stage}><span>{STAGE_LABELS[stage as keyof typeof STAGE_LABELS]}</span><b data-outcome={outcome}>{OUTCOME_LABELS[outcome]}</b></li>
            ))}
          </ol>
        </section>
        {career.tournament && <Tournament career={career} tournament={career.tournament} />}
        {career.worldMajor && <Tournament career={career} tournament={career.worldMajor} title="Major pela TV" />}
        <section className="rtm-panel ch-pad">
          <PanelHead title="Rivalidades" note="Todos os confrontos da sua carreira neste universo." />
          {rivals.length === 0 ? <p className="rtm-empty">Rivalidade nasce em jogo. Volte depois da estreia.</p> : (
            <ul className="ch-recent">
              {rivals.map((r) => (
                <li key={r.id}><TeamLogo team={career.teams[r.id]} size={28} /><span>{career.teams[r.id].name}<small>#{career.teams[r.id].worldRank} do mundo</small></span><b className="rtm-num" data-won={r.wins >= r.losses}>{r.wins}V {r.losses}D</b></li>
              ))}
            </ul>
          )}
          {career.seasons.length > 0 && (
            <>
              <h3 className="mk-sub">Temporadas</h3>
              <ul className="ch-recent">
                {career.seasons.map((s) => <li key={s.season}><span>{s.season}: {s.finish}<small>#{s.finalRank} do mundo{s.majorChampionId && career.teams[s.majorChampionId] ? `, Major para ${career.teams[s.majorChampionId].name}` : ''}</small></span><b className="rtm-num">{s.wins}V {s.losses}D</b></li>)}
              </ul>
            </>
          )}
        </section>
      </div>

      <section className="rtm-panel ch-pad se-year">
        <PanelHead title="Calendário" />
        <ol className="se-calendar">
          {career.calendar.map((event) => (
            <li key={event.week} data-status={event.status} aria-current={event.status === 'current' ? 'step' : undefined}>
              <b className="rtm-num">{event.week}</b><div><strong>{event.title}</strong><span>{event.description}</span></div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
