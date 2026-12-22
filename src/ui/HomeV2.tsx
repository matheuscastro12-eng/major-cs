import { useMemo, useState } from 'react';
import { Coins, PackageOpen, Play } from 'lucide-react';
import { MAP_IMAGES } from '../data/media';
import { realTeams } from '../fm/arena3d/showcase';
import { createNewCareer, listSaveSlots, loadCareerFromSlot, prepareMatch } from '../fm/careerStore';
import { userTeam } from '../fm/dynamics';
import { MAP_GEOMETRY, mapLabel } from '../fm/matchEngine';
import { encodeSeed, weeklyChallengeSeed } from '../fm/rng';
import { UT_SLOTS, calculateUTChemistry, getUTCardById, loadUTState } from '../fm/ultimateTeam';
import { TWIST_LABELS } from '../fm/worldGen';
import type { MapId } from '../types';
import type { CareerStart } from './career/shared';
import { PlayerPhoto, TeamLogo, TopBar } from './kit';
import type { UTTab } from './UltimateTeamHub';

interface Props {
  onCareer: (start?: CareerStart) => void;
  onUltimateTeam: (tab?: UTTab) => void;
  onShowcase: (map: MapId) => void;
  onClassic: () => void;
}

const MAPS: MapId[] = ['mirage', 'dust2', 'inferno', 'nuke', 'ancient', 'anubis', 'train'];

/** Radar real da Mirage atrás do emblema: o mesmo grafo que a engine usa para mover os jogadores. */
function TacticalOverlay() {
  const { nodes, links, sites } = MAP_GEOMETRY.mirage;
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {links.map((link) => (
        <line key={`${link.from}-${link.to}`} x1={nodes[link.from].x} y1={nodes[link.from].y} x2={nodes[link.to].x} y2={nodes[link.to].y} strokeWidth={link.width * 0.14} />
      ))}
      {(['A', 'B'] as const).map((site) => {
        const { x, y } = nodes[sites[site]];
        return (
          <g key={site}>
            <circle cx={x} cy={y} r={4.6} fill="rgba(7,9,14,0.8)" stroke={site === 'A' ? '#f59e0b' : '#38bdf8'} strokeWidth={0.5} />
            <text x={x} y={y + 1.4}>{site}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function HomeV2({ onCareer, onUltimateTeam, onShowcase, onClassic }: Props) {
  const [map, setMap] = useState<MapId>('mirage');
  const ranking = useMemo(() => realTeams().slice(0, 10), []);
  const ladder = useMemo(() => {
    const teams = realTeams();
    return [80, 60, 40, 24, 12, 6, 3, 1].flatMap((rank) => teams.find((team) => team.worldRank === rank) ?? []);
  }, []);
  const save = useMemo(() => {
    const slot = listSaveSlots()[0];
    const career = slot ? loadCareerFromSlot(slot.slotId) : null;
    return career ? { career, team: userTeam(career), match: prepareMatch(career) } : null;
  }, []);
  const ut = useMemo(() => {
    const state = loadUTState();
    return { state, chem: calculateUTChemistry(state.lineup), cards: UT_SLOTS.map((slot) => ({ slot, card: getUTCardById(state.lineup[slot] ?? '') })) };
  }, []);
  const weekly = useMemo(() => {
    const seed = weeklyChallengeSeed(new Date());
    const career = createNewCareer({ scenarioId: 'weekly_challenge', managerName: 'Técnico', seed });
    return { code: encodeSeed(seed), team: userTeam(career), twist: career.twist ? TWIST_LABELS[career.twist] : null };
  }, []);

  const rival = save?.match?.squads[1].team;

  return (
    <div className="rtm-root">
      <TopBar>
        <span className="rtm-coins" title="Moedas do Ultimate Team"><Coins size={16} aria-hidden="true" />{ut.state.coins.toLocaleString('pt-BR')}</span>
        {save && (
          <button type="button" className="rtm-link rtm-hide-sm" onClick={() => onCareer()}>
            {save.team.name}, semana {save.career.week} de {save.career.season}
          </button>
        )}
        <button type="button" className="rtm-link" onClick={onClassic}><span className="rtm-hide-sm">Modo </span>Clássico v1</button>
      </TopBar>

      <section className="hv-hero">
        <img className="hv-hero-bg" src="/brand/rtm-v2-arena-hero.jpg" alt="" fetchPriority="high" />
        <div className="hv-hero-grid">
          <div className="hv-hero-copy">
            <h1>Do qualifier ao palco do Major</h1>
            <p>Monte o elenco, segure o vestiário e leia o adversário. Depois assista a cada round no radar ou na arena 3D, com os 80 times de 2026.</p>
            <div className="hv-actions">
              <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={() => onCareer(save ? undefined : 'new')}>
                {save ? `Continuar com ${save.team.name}` : 'Começar carreira'}
              </button>
              <button type="button" className="rtm-btn rtm-btn-lg" onClick={() => onShowcase('mirage')}><Play size={17} aria-hidden="true" />Ver um round em 3D</button>
            </div>
          </div>
          <div className="hv-emblem">
            <TacticalOverlay />
            <img src="/brand/rtm-v2-logo.jpg" alt="Emblema do Road to Major v2" />
          </div>
        </div>
        <div className="hv-ticker" tabIndex={0} role="region" aria-label="Ranking VRS de 2026">
          <div className="hv-ticker-title">Ranking VRS<small>início de 2026</small></div>
          <ol>
            {ranking.map((team) => (
              <li key={team.id}>
                <b>{team.worldRank}</b>
                <TeamLogo team={team} size={30} />
                <strong>{team.name}</strong>
                <small>{team.vrsPoints.toLocaleString('pt-BR')} pts</small>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <main className="hv-main">
        <div className="hv-pair">
          <section className="hv-card">
            <div className="hv-card-body">
              <h2>Carreira</h2>
              {save && rival ? (
                <div className="hv-fixture">
                  <div><TeamLogo team={save.team} size={60} />{save.team.name}</div>
                  <span><b>{Math.round((save.match?.mapOdds ?? 0) * 100)}%</b>{save.match?.fixture.label}<br />MD{save.match?.bestOf}</span>
                  <div><TeamLogo team={rival} size={60} />{rival.name}</div>
                </div>
              ) : (
                <p>{save
                  ? `${save.team.name} está em #${save.team.worldRank} do mundo e não tem jogo nesta semana.`
                  : 'Assuma um dos 80 clubes de 2026 ou funde o seu e suba do zero até o Major.'}</p>
              )}
              {!rival && (
                <ol className="hv-ladder" aria-label="Clubes do fim ao topo do ranking">
                  {ladder.map((team) => <li key={team.id} title={team.name}><TeamLogo team={team} size={36} /><b>#{team.worldRank}</b></li>)}
                </ol>
              )}
              <dl className="hv-facts">
                <div><dt>Drama Engine</dt><dd>Ego, panelinha e vazamento. O que você promete na semana 4 é cobrado na 7.</dd></div>
                <div><dt>Anti-strat</dt><dd>Estude o livro do rival, anule a estrela dele e gaste bem suas pausas.</dd></div>
                <div><dt>VRS 2026</dt><dd>Cada série move pontos de verdade na tabela dos 80 times.</dd></div>
                <div><dt>Universo persistente</dt><dd>Transferências, idades e rivalidades seguem de uma temporada para a outra.</dd></div>
              </dl>
              <div className="hv-actions">
                {save && <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={() => onCareer()}>Continuar carreira</button>}
                <button type="button" className={save ? 'rtm-btn rtm-btn-lg' : 'rtm-btn rtm-btn-lime rtm-btn-lg'} onClick={() => onCareer('new')}>Nova carreira</button>
              </div>
            </div>
          </section>

          <section className="hv-card hv-ut">
            <div className="hv-card-body">
              <h2>Ultimate Team</h2>
              <div className="hv-ut-stats">
                <div><b>{ut.chem.teamOvr}</b><span>Overall</span></div>
                <div><b>{ut.chem.score}<small className="rtm-dim" style={{ fontSize: 22 }}>/100</small></b><span>Química</span></div>
                <div><b style={{ color: 'var(--rtm-gold)' }}>{ut.state.coins.toLocaleString('pt-BR')}</b><span>Moedas</span></div>
              </div>
              <ul className="hv-five">
                {ut.cards.map(({ slot, card }) => (
                  <li key={slot}>
                    <PlayerPhoto player={{ nick: card?.nick ?? slot, photoUrl: card?.photoUrl ?? null }} size="fill" />
                    <strong>{card?.nick ?? 'Vaga'}</strong>
                    <small>{card ? card.ovr + card.liveBoost : slot}</small>
                  </li>
                ))}
              </ul>
              <p>Química por função, região e clube. Sem vantagem paga: a Weekend League pareia por overall.</p>
              <div className="hv-actions">
                <button type="button" className="rtm-btn rtm-btn-amber rtm-btn-lg" onClick={() => onUltimateTeam('packs')}><PackageOpen size={18} aria-hidden="true" />Abrir packs</button>
                <button type="button" className="rtm-btn rtm-btn-lg" onClick={() => onUltimateTeam()}>Abrir Ultimate Team</button>
              </div>
            </div>
          </section>
        </div>

        <section className="hv-card">
          <div className="hv-card-body">
            <div className="hv-arena-top">
              <div>
                <h2>Arena 3D</h2>
                <p className="hv-lead">Escolha um dos sete mapas. A engine joga uma partida entre {ranking[0].name} e {ranking[1].name} e abre no round que decidiu.</p>
              </div>
              <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={() => onShowcase(map)}><Play size={17} aria-hidden="true" />Assistir round na {mapLabel(map)}</button>
            </div>
            <div className="hv-maps" role="group" aria-label="Mapa do round 3D">
              {MAPS.map((id) => (
                <button key={id} type="button" className="hv-map" aria-pressed={id === map} onClick={() => setMap(id)}>
                  <img src={MAP_IMAGES[id]} alt="" loading="lazy" />
                  <span>{mapLabel(id)}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="hv-card hv-weekly">
          <img src="/brand/rtm-v2-trophy-stage.jpg" alt="" loading="lazy" />
          <div className="hv-card-body">
            <h2>Desafio da semana</h2>
            <div className="hv-weekly-club">
              <TeamLogo team={weekly.team} size={56} />
              <div>
                <strong>{weekly.team.name}, #{weekly.team.worldRank} do mundo</strong>
                {weekly.twist && <span>{weekly.twist.title}. {weekly.twist.description}</span>}
              </div>
            </div>
            <p>Mesmo time, mesma regra e mesma seed (<span className="rtm-num">{weekly.code}</span>) para todo mundo até segunda-feira. Jogue a temporada e compare a pontuação.</p>
            <div className="hv-actions">
              <button type="button" className="rtm-btn rtm-btn-amber rtm-btn-lg" onClick={() => onCareer('weekly')}>Jogar o desafio</button>
            </div>
          </div>
        </section>
      </main>
      <footer className="hv-foot">
        <span>Projeto de fã, sem vínculo com Valve, HLTV ou organizadores de torneio.</span>
        <span>Fotos: bo3.gg e Liquipedia (CC BY-SA).</span>
      </footer>
    </div>
  );
}
