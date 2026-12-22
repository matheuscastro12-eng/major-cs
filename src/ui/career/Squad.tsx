import { useState } from 'react';
import { MAP_IMAGES } from '../../data/media';
import { BOOTCAMP_COOLDOWN, bootcampCost, prepareMatch, runBootcamp, setPlayerRole, updateTacticalPlan, updateTraining } from '../../fm/careerStore';
import { PLAYER_ROLES, ROLE_LABELS, dressingRoom, money, seasonRating, userTeam } from '../../fm/dynamics';
import { releasePlayer, startNegotiation, swapStarter } from '../../fm/market';
import { mapLabel } from '../../fm/matchEngine';
import { Flag } from '../../components/ui';
import { MAP_POOL, type MapId } from '../../types';
import type { BootcampOptions, FMPlayer, PlayerRole, TacticalPlan, TrainingPlan } from '../../fm/types';
import { CT_LABELS, ECO_LABELS, FOCUS_LABELS, PACE_LABELS, TRAINING_LABELS } from '../labels';
import { Meter, PanelHead, PlayerPhoto, Segmented } from '../kit';
import type { TabProps } from './shared';

const options = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

interface RowProps extends TabProps {
  player: FMPlayer;
  starters: FMPlayer[];
  bench: boolean;
}

function PlayerRow({ career, run, goTo, player, starters, bench }: RowProps) {
  const [releasing, setReleasing] = useState(false);
  const rating = seasonRating(player);
  const canRelease = userTeam(career).rosterIds.length > 5;
  const expiring = player.contract.endSeason <= career.season;
  const renew = () => { if (run(startNegotiation(career, player.id))) goTo('mercado'); };
  return (
    <li className="sq-row">
      <PlayerPhoto player={player} size={84} />
      <div className="sq-id">
        <strong>{player.nick}</strong>
        <span><Flag cc={player.country} /> {player.age} anos{rating > 0 && `, rating ${rating.toFixed(2)}`}</span>
        {player.traits.length > 0 && <small>{player.traits.slice(0, 2).join(', ')}</small>}
      </div>
      <div className="sq-ovr"><b>{player.ovr}</b><span>overall</span></div>
      <div className="rtm-field sq-role">
        <label htmlFor={`role-${player.id}`}>Função</label>
        <select id={`role-${player.id}`} className="rtm-input" value={player.role} onChange={(e) => run(setPlayerRole(career, player.id, e.target.value as PlayerRole))}>
          {PLAYER_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}{role === player.contract.promisedRole ? ' *' : ''}</option>)}
        </select>
      </div>
      <div className="sq-meters">
        <Meter label="Moral" value={player.morale} />
        <Meter label="Forma" value={player.form} />
        <Meter label="Fadiga" value={player.fatigue} invert />
      </div>
      <div className="sq-contract">
        <span className="rtm-num">{money(player.contract.salary)}/mês</span>
        <small data-warn={expiring}>{expiring ? `Contrato acaba em ${player.contract.endSeason}` : `Contrato até ${player.contract.endSeason}`}</small>
        <div className="rtm-head-actions">
          <button type="button" className="rtm-btn rtm-btn-sm" onClick={renew}>Renovar</button>
          {canRelease && (releasing
            ? <><button type="button" className="rtm-btn rtm-btn-sm rtm-btn-crimson" onClick={() => run(releasePlayer(career, player.id))}>Dispensar por {money(player.contract.salary * 2)}</button>
              <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => setReleasing(false)}>Manter</button></>
            : <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => setReleasing(true)}>Dispensar</button>)}
        </div>
        {bench && (
          <select className="rtm-input" aria-label={`Escalar ${player.nick} no lugar de`} value="" onChange={(e) => run(swapStarter(career, e.target.value, player.id))}>
            <option value="" disabled>Escalar no lugar de</option>
            {starters.map((s) => <option key={s.id} value={s.id}>{s.nick}</option>)}
          </select>
        )}
      </div>
    </li>
  );
}

export function Squad(props: TabProps) {
  const { career, commit, run, goTo } = props;
  const team = userTeam(career);
  const roster = team.rosterIds.map((id) => career.players[id]);
  const starters = roster.slice(0, 5);
  const bench = roster.slice(5);
  const [camp, setCamp] = useState<BootcampOptions>({ location: 'home', intensity: 'balanced', mapFocus: career.training.mapFocus ?? 'mirage' });
  const plan = (changes: Partial<TacticalPlan>) => commit(updateTacticalPlan(career, changes));
  const train = (changes: Partial<TrainingPlan>) => commit(updateTraining(career, changes));
  const rivals = prepareMatch(career)?.squads[1].players ?? [];
  const room = dressingRoom(roster);
  const nick = (id: string) => career.players[id].nick;
  const cost = bootcampCost(career, camp);
  const wait = career.lastBootcampWeek === null ? 0 : BOOTCAMP_COOLDOWN - (career.week - career.lastBootcampWeek);
  const campBlock = career.status !== 'active' ? 'A temporada não está em andamento.' : career.pendingFixture ? 'Tem jogo oficial nesta semana. Jogue antes de viajar.'
    : wait > 0 ? `O elenco se recupera do último bootcamp por mais ${wait} semana(s).` : team.budget < cost ? 'Falta caixa para viajar.' : null;

  return (
    <div className="ch-stack">
      <section className="rtm-panel ch-pad">
        <PanelHead title="Titulares" note="O asterisco marca a função prometida em contrato. Tirar alguém dela derruba a moral e a química." />
        <ul className="sq-list">{starters.map((p) => <PlayerRow key={p.id} {...props} player={p} starters={starters} bench={false} />)}</ul>
      </section>
      <section className="rtm-panel ch-pad">
        <PanelHead title="Banco" note="Até dois reservas.">
          {bench.length < 2 && <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => goTo('mercado')}>Buscar reforço</button>}
        </PanelHead>
        {bench.length === 0 ? <p className="rtm-empty">Sem reservas. Se alguém cansar demais ou sair, não há quem entre.</p>
          : <ul className="sq-list">{bench.map((p) => <PlayerRow key={p.id} {...props} player={p} starters={starters} bench />)}</ul>}
      </section>

      <div className="ch-cols ch-cols-even">
        <div className="ch-stack">
          <section className="rtm-panel ch-pad ch-form">
            <PanelHead title="Plano tático" note="Vale para as próximas partidas. Dá para ajustar no veto e nas pausas." />
            <Segmented label="Ritmo no lado T" options={options(PACE_LABELS)} value={career.plan.pace} onChange={(pace) => plan({ pace })} />
            <Segmented label="Foco de ataque" options={options(FOCUS_LABELS)} value={career.plan.siteFocus} onChange={(siteFocus) => plan({ siteFocus })} />
            <Segmented label="Agressividade no lado CT" options={options(CT_LABELS)} value={career.plan.ctSetup} onChange={(ctSetup) => plan({ ctSetup })} />
            <Segmented label="Economia" options={options(ECO_LABELS)} value={career.plan.ecoPolicy} onChange={(ecoPolicy) => plan({ ecoPolicy })} />
            <div className="rtm-field">
              <label htmlFor="sq-util">Investimento em granadas: <b className="rtm-num">{career.plan.utilityUsage}%</b></label>
              <input id="sq-util" type="range" min={0} max={100} step={5} value={career.plan.utilityUsage} onChange={(e) => plan({ utilityUsage: Number(e.target.value) })} />
            </div>
            <div className="rtm-field">
              <label htmlFor="sq-anti">Anti-strat</label>
              <select id="sq-anti" className="rtm-input" value={rivals.some((p) => p.id === career.plan.antiStratTargetId) ? career.plan.antiStratTargetId ?? '' : ''} disabled={rivals.length === 0} onChange={(e) => plan({ antiStratTargetId: e.target.value || null })}>
                <option value="">{rivals.length === 0 ? 'Sem adversário definido' : 'Ninguém marcado'}</option>
                {rivals.map((p) => <option key={p.id} value={p.id}>{p.nick}, {ROLE_LABELS[p.role]}</option>)}
              </select>
            </div>
          </section>
          <section className="rtm-panel ch-pad">
            <PanelHead title="Vestiário" />
            <ul className="sq-room">
              {room.duos.slice(0, 3).map((d) => <li key={`${d.a}${d.b}`}><b>Dupla</b> {nick(d.a)} e {nick(d.b)}</li>)}
              {room.cliques.map((c) => <li key={c.join()}><b>Panelinha</b> {c.map(nick).join(', ')}</li>)}
              {room.feuds.slice(0, 3).map((d) => <li key={`${d.a}${d.b}`} data-bad><b>Conflito</b> {nick(d.a)} e {nick(d.b)}</li>)}
              {room.isolatedIds.map((id) => <li key={id} data-bad><b>Isolado</b> {nick(id)}</li>)}
              {room.duos.length + room.cliques.length + room.feuds.length + room.isolatedIds.length === 0 && <li>Relações mornas: sem dupla forte e sem briga.</li>}
            </ul>
          </section>
        </div>

        <div className="ch-stack">
          <section className="rtm-panel ch-pad ch-form">
            <PanelHead title="Treino da semana" note="Escolha o mapa em foco. Os outros enferrujam devagar." />
            <Segmented label="Carga" options={options(TRAINING_LABELS)} value={career.training.intensity} onChange={(intensity) => train({ intensity })} />
            <div className="sq-maps" role="group" aria-label="Mapa em foco">
              {MAP_POOL.map((map) => (
                <button key={map} type="button" aria-pressed={career.training.mapFocus === map} onClick={() => train({ mapFocus: career.training.mapFocus === map ? null : map })}>
                  <img src={MAP_IMAGES[map]} alt="" loading="lazy" /><Meter label={mapLabel(map)} value={team.mapMastery[map]} />
                </button>
              ))}
            </div>
          </section>
          <section className="rtm-panel ch-pad ch-form">
            <PanelHead title="Bootcamp" note={`Imersão com ganho de mapa e química. Custa ${money(cost)}.`} />
            <Segmented label="Local" options={[{ value: 'home', label: 'Em casa' }, { value: 'europe', label: 'Europa' }]} value={camp.location} onChange={(location) => setCamp({ ...camp, location })} />
            <Segmented label="Intensidade" options={[{ value: 'light', label: 'Leve' }, { value: 'balanced', label: 'Equilibrada' }, { value: 'brutal', label: 'Brutal' }]} value={camp.intensity} onChange={(intensity) => setCamp({ ...camp, intensity })} />
            <div className="rtm-field"><label htmlFor="sq-camp">Mapa em foco</label>
              <select id="sq-camp" className="rtm-input" value={camp.mapFocus} onChange={(e) => setCamp({ ...camp, mapFocus: e.target.value as MapId })}>
                {MAP_POOL.map((m) => <option key={m} value={m}>{mapLabel(m)}</option>)}
              </select></div>
            {campBlock && <p className="rtm-dim">{campBlock}</p>}
            <button type="button" className="rtm-btn rtm-btn-lime" disabled={campBlock !== null} onClick={() => run(runBootcamp(career, camp))}>Fazer bootcamp</button>
          </section>
        </div>
      </div>
    </div>
  );
}
