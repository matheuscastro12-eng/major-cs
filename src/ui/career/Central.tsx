import { useState } from 'react';
import { FastForward, Play, Shield } from 'lucide-react';
import { prepareMatch, updateTacticalPlan } from '../../fm/careerStore';
import { userTeam } from '../../fm/dynamics';
import { mapLabel } from '../../fm/matchEngine';
import { openEvents } from '../../fm/narrative';
import { GOAL_LABELS, STAGE_LABELS, finishLabel } from '../../fm/season';
import { scenarioById } from '../../fm/worldGen';
import type { MatchResult, SocialOutlet } from '../../fm/types';
import { CATEGORY_LABELS, FOCUS_LABELS, PACE_LABELS, URGENCY_LABELS, toneOf } from '../labels';
import { PanelHead, PlayerPhoto, Segmented, TeamLogo } from '../kit';
import type { TabProps } from './shared';

interface Props extends TabProps {
  onPlay: () => void;
  onSimulate: () => void;
  onAdvance: () => void;
  onNewCareer: () => void;
  lastResult: MatchResult | null;
  onDismissResult: () => void;
}

const compactMoney = (value: number) =>
  `${value < 0 ? '-' : ''}US$ ${Math.abs(value) >= 1e6 ? `${(Math.abs(value) / 1e6).toFixed(2).replace('.', ',')} mi` : `${Math.round(Math.abs(value) / 1000)} mil`}`;
const outletFilters: { value: SocialOutlet | 'all'; label: string }[] = [
  { value: 'all', label: 'Tudo' }, { value: 'HLTV', label: 'HLTV' }, { value: 'X', label: 'X' }, { value: 'Dust2BR', label: 'Dust2' }, { value: 'InsideCS', label: 'Inside CS' },
];
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');

function ResultCard({ career, result, onClose }: { career: TabProps['career']; result: MatchResult; onClose: () => void }) {
  const [own, rival] = result.teamIds.map((id) => career.teams[id]);
  const mvp = career.players[result.mvpId];
  const won = result.winner === 0;
  const best = result.scoreboard.filter((r) => r.slot === 0).sort((a, b) => b.rating - a.rating);
  return (
    <section className="rtm-panel ch-pad" aria-label="Resultado da partida">
      <PanelHead title={won ? `Vitória sobre ${rival.name}` : `Derrota para ${rival.name}`} note={mvp ? `MVP: ${mvp.nick}` : undefined}>
        <button type="button" className="rtm-btn rtm-btn-sm" onClick={onClose}>Fechar</button>
      </PanelHead>
      <div className="ch-result">
        <div className="ch-result-score" data-won={won}>
          <TeamLogo team={own} size={44} /><b>{result.mapsWon[0]}</b><i>a</i><b>{result.mapsWon[1]}</b><TeamLogo team={rival} size={44} />
        </div>
        <ul>{result.maps.map((m) => <li key={m.map}><span>{mapLabel(m.map)}</span><b className="rtm-num">{m.score[0]}–{m.score[1]}</b></li>)}</ul>
        <ul>{best.slice(0, 5).map((r) => <li key={r.playerId}><span>{r.nick}</span><b className="rtm-num">{r.kills}–{r.deaths}, {r.rating.toFixed(2)}</b></li>)}</ul>
      </div>
    </section>
  );
}

function Ending({ career, onAdvance, onNewCareer, goTo }: Pick<Props, 'career' | 'onAdvance' | 'onNewCareer' | 'goTo'>) {
  const team = userTeam(career);
  const summary = career.seasons[career.seasons.length - 1];
  const fired = career.status === 'fired';
  return (
    <section className="ch-match ch-ending">
      <img className="ch-match-bg" src="/brand/rtm-v2-trophy-stage.jpg" alt="" />
      <h1>{fired ? `${career.managerName} está fora do ${team.name}` : `Temporada ${career.season}: ${finishLabel(career)}`}</h1>
      <p>{fired
        ? `A diretoria encerrou o trabalho na semana ${career.week}. O universo continua, mas com outro técnico.`
        : summary ? `${summary.wins} vitórias e ${summary.losses} derrotas, #${summary.finalRank} do mundo. Meta da diretoria ${summary.goalReached ? 'cumprida' : 'não cumprida'}.` : ''}</p>
      <div className="hv-actions">
        {fired
          ? <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={onNewCareer}>Procurar outro clube</button>
          : <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={onAdvance}>Começar {career.season + 1}</button>}
        <button type="button" className="rtm-btn rtm-btn-lg" onClick={() => goTo('midia')}>Gerar card da campanha</button>
      </div>
    </section>
  );
}

export function Central({ career, commit, goTo, onPlay, onSimulate, onAdvance, onNewCareer, lastResult, onDismissResult }: Props) {
  const [outlet, setOutlet] = useState<SocialOutlet | 'all'>('all');
  const team = userTeam(career);
  const briefing = prepareMatch(career);
  const events = openEvents(career);
  const week = career.calendar[career.week - 1];
  const starters = team.rosterIds.slice(0, 5).map((id) => career.players[id]);
  const morale = starters.reduce((sum, p) => sum + p.morale, 0) / Math.max(1, starters.length);
  const posts = career.feed.filter((p) => outlet === 'all' || p.outlet === outlet);
  const rival = briefing?.squads[1];
  const star = rival ? [...rival.players].sort((a, b) => b.ovr - a.ovr)[0] : null;
  const marking = star !== null && career.plan.antiStratTargetId === star.id;
  const odds = briefing ? Math.round(briefing.mapOdds * 100) : 0;
  const net = (team.monthlyIncome - team.monthlyBurn) / 4;

  return (
    <div className="ch-stack">
      {lastResult && <ResultCard career={career} result={lastResult} onClose={onDismissResult} />}

      {career.status !== 'active' ? <Ending career={career} onAdvance={onAdvance} onNewCareer={onNewCareer} goTo={goTo} /> : briefing && rival ? (
        <section className="ch-match" aria-label="Próximo confronto">
          <img className="ch-match-bg" src="/brand/rtm-v2-arena-hero.jpg" alt="" />
          <p className="ch-match-event">{STAGE_LABELS[briefing.fixture.stage]}, {briefing.fixture.label.toLowerCase()} · MD{briefing.bestOf} {briefing.isLan ? 'em LAN' : 'online'}</p>
          <div className="ch-versus">
            <div><TeamLogo team={team} size={92} /><h1>{team.name}</h1><span>#{team.worldRank} do mundo</span></div>
            <i>vs</i>
            <div><TeamLogo team={rival.team} size={92} /><h1>{rival.team.name}</h1><span>#{rival.team.worldRank} do mundo</span></div>
          </div>
          <div className="ch-odds" aria-label={`Chance estimada por mapa: ${odds}% para você`}>
            <b>{odds}%</b><i><u style={{ transform: `scaleX(${odds / 100})` }} /></i><b>{100 - odds}%</b>
            <span>chance estimada de vencer um mapa</span>
          </div>
          <div className="ch-match-foot">
            {star && (
              <button type="button" className="ch-strat" aria-pressed={marking}
                onClick={() => commit(updateTacticalPlan(career, { antiStratTargetId: marking ? null : star.id }), marking ? 'Anti-strat desligado.' : `Anti-strat em ${star.nick}.`)}>
                <PlayerPhoto player={star} size={52} />
                <span><strong>{marking ? `${star.nick} está marcado` : `Marcar ${star.nick}`}</strong>
                  <small>Ritmo {PACE_LABELS[briefing.opponentPlan.pace].toLowerCase()}, foco: {FOCUS_LABELS[briefing.opponentPlan.siteFocus].toLowerCase()}</small></span>
                <Shield size={18} aria-hidden="true" />
              </button>
            )}
            <div className="hv-actions">
              <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={onPlay}><Play size={18} aria-hidden="true" />Jogar partida (2D + 3D)</button>
              <button type="button" className="rtm-btn rtm-btn-lg" onClick={onSimulate}><FastForward size={18} aria-hidden="true" />Simular partida</button>
              <button type="button" className="rtm-btn rtm-btn-lg" onClick={onAdvance} title="O auxiliar comanda as partidas pendentes">Avançar semana</button>
            </div>
          </div>
        </section>
      ) : (
        <section className="ch-match ch-ending">
          <img className="ch-match-bg" src="/brand/rtm-v2-arena-hero.jpg" alt="" />
          <h1>{week.title.replace(' · ', ': ')}</h1>
          <p>{career.stageOutcomes[week.stage] === 'skipped' ? 'Seu time ficou fora desta fase. Use a semana para treinar, observar e negociar.' : week.rounds.length > 0 ? 'Seus jogos desta semana já terminaram.' : week.description}</p>
          <div className="hv-actions">
            <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={onAdvance}>Avançar semana</button>
            <button type="button" className="rtm-btn rtm-btn-lg" onClick={() => goTo('elenco')}>Treino e bootcamp</button>
          </div>
        </section>
      )}

      <dl className="ch-kpis">
        <div><dt>Ranking VRS</dt><dd>#{team.worldRank}</dd><dd>{team.vrsPoints.toLocaleString('pt-BR')} pontos</dd></div>
        <div><dt>Caixa</dt><dd data-tone={team.budget < 0 ? 'bad' : undefined}>{compactMoney(team.budget)}</dd><dd>{net >= 0 ? '+' : ''}{compactMoney(net)} por semana</dd></div>
        <div><dt>Diretoria</dt><dd data-tone={toneOf(team.boardConfidence)}>{Math.round(team.boardConfidence)}</dd><dd>{GOAL_LABELS[scenarioById(career.scenarioId).goal]}</dd></div>
        <div><dt>Moral</dt><dd data-tone={toneOf(morale)}>{Math.round(morale)}</dd><dd>média dos titulares</dd></div>
        <div><dt>Química</dt><dd data-tone={toneOf(team.chemistry)}>{Math.round(team.chemistry)}</dd><dd>torcida em {Math.round(team.fanHype)}</dd></div>
      </dl>

      <div className="ch-cols">
        <section className="rtm-panel ch-pad">
          <PanelHead title="Feed" />
          <Segmented label="Filtrar por veículo" options={outletFilters} value={outlet} onChange={setOutlet} />
          {posts.length === 0 ? <p className="rtm-empty">Nada publicado por aqui ainda.</p> : (
            <ul className="ch-feed" tabIndex={0} aria-label="Publicações">
              {posts.map((post) => (
                <li key={post.id} data-mood={post.sentiment}>
                  <div><strong>{post.authorName}</strong><span>{post.handle} · {shortDate(post.timestamp)}</span></div>
                  <p>{post.text}</p>
                  <small>{post.likes.toLocaleString('pt-BR')} curtidas · {post.reposts.toLocaleString('pt-BR')} reposts</small>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="ch-stack">
          <section className="rtm-panel ch-pad">
            <PanelHead title="Na sua mesa" note={events.length > 0 ? 'Silêncio também é resposta: evento sem decisão vence.' : undefined} />
            {events.length === 0 ? <p className="rtm-empty">Nenhuma decisão pendente. O vestiário está quieto, por enquanto.</p> : (
              <ul className="ch-desk">
                {events.map((event) => (
                  <li key={event.id}>
                    <button type="button" onClick={() => goTo('inbox')}>
                      <small data-urgency={event.urgency}>{URGENCY_LABELS[event.urgency]} · {CATEGORY_LABELS[event.category]}</small>
                      <strong>{event.headline}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="rtm-panel ch-pad">
            <PanelHead title="Últimos jogos" />
            {career.history.length === 0 ? <p className="rtm-empty">A estreia ainda não aconteceu.</p> : (
              <ul className="ch-recent">
                {career.history.slice(0, 6).map((m, i) => (
                  <li key={`${m.season}-${m.week}-${i}`}>
                    <TeamLogo team={career.teams[m.opponentId]} size={28} />
                    <span>{career.teams[m.opponentId].name}<small>{m.label}, semana {m.week}</small></span>
                    <b className="rtm-num" data-won={m.won}>{m.won ? 'V' : 'D'} {m.mapsWon[0]}–{m.mapsWon[1]}</b>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
