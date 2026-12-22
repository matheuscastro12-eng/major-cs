import { useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import { Flag } from '../../components/ui';
import { MAX_ROSTER, PLAYER_ROLES, REGION_NAMES, ROLE_LABELS, money, userTeam } from '../../fm/dynamics';
import { ACADEMY_LIMIT, TRYOUT_COST, assignScout, finalizeSigning, holdTryouts, promoteProspect, startNegotiation, submitOffer, visibleOvr } from '../../fm/market';
import type { CareerState, ContractOffer, NegotiationSession, PlayerRole, Range, Region } from '../../fm/types';
import { Meter, PanelHead, PlayerPhoto } from '../kit';
import type { TabProps } from './shared';

const REGIONS = Object.keys(REGION_NAMES) as Region[];
const PAGE = 24;
const rangeText = ([low, high]: Range) => (low === high ? String(low) : `${low}–${high}`);
const known = (career: CareerState, id: string) => Math.round((1 - (career.reports[id]?.uncertainty ?? 1)) * 100);

function Negotiation({ career, run, session }: TabProps & { session: NegotiationSession }) {
  const player = career.players[session.playerId];
  const team = userTeam(career);
  const [offer, setOffer] = useState<ContractOffer>(session.lastOffer ?? session.demand);
  const [replaceId, setReplaceId] = useState('');
  const number = (key: 'salary' | 'buyout' | 'majorBonus', label: string, step: number) => (
    <div className="rtm-field"><label htmlFor={`ng-${key}`}>{label}</label>
      <input id={`ng-${key}`} className="rtm-input rtm-num" type="number" min={0} step={step} value={offer[key]} onChange={(e) => setOffer({ ...offer, [key]: Math.max(0, Number(e.target.value)) })} /></div>
  );
  return (
    <section className="rtm-panel ch-pad mk-deal" aria-label={`Negociação com ${player.nick}`}>
      <PanelHead title={session.kind === 'renewal' ? `Renovar com ${player.nick}` : `Negociar com ${player.nick}`}
        note={session.transferFee > 0 ? `Multa para ${career.teams[session.fromTeamId ?? '']?.name ?? 'o clube'}: ${money(session.transferFee)}. Seu caixa: ${money(team.budget)}.` : `Sem multa. Seu caixa: ${money(team.budget)}.`} />
      <div className="mk-deal-grid">
        <div>
          <div className="mk-deal-head"><PlayerPhoto player={player} size={72} /><div><Meter label="Interesse" value={session.interest} /><Meter label="Paciência do agente" value={session.patience} /></div></div>
          <ol className="mk-log">{session.log.map((line, i) => <li key={i} data-speaker={line.speaker}>{line.text}</li>)}</ol>
        </div>
        {session.status === 'open' && (
          <form className="ch-form" onSubmit={(e) => { e.preventDefault(); run(submitOffer(career, session.id, offer)); }}>
            <div className="mk-fields">
              {number('salary', 'Salário mensal (US$)', 100)}
              {number('buyout', 'Multa rescisória (US$)', 1000)}
              {number('majorBonus', 'Bônus por Major (US$)', 500)}
              <div className="rtm-field"><label htmlFor="ng-seasons">Duração</label>
                <select id="ng-seasons" className="rtm-input" value={offer.seasons} onChange={(e) => setOffer({ ...offer, seasons: Number(e.target.value) })}>
                  <option value={1}>1 temporada</option><option value={2}>2 temporadas</option><option value={3}>3 temporadas</option>
                </select></div>
              <div className="rtm-field"><label htmlFor="ng-role">Função prometida</label>
                <select id="ng-role" className="rtm-input" value={offer.promisedRole} onChange={(e) => setOffer({ ...offer, promisedRole: e.target.value as PlayerRole })}>
                  {PLAYER_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </select></div>
            </div>
            <div className="rtm-head-actions">
              <button type="submit" className="rtm-btn rtm-btn-lime">Enviar proposta</button>
              <button type="button" className="rtm-btn" onClick={() => setOffer(session.demand)}>Usar o pedido do agente</button>
            </div>
          </form>
        )}
        {session.status === 'accepted' && (
          <div className="ch-form">
            <p>Acordo fechado. Falta assinar.</p>
            {session.kind !== 'renewal' && (
              <div className="rtm-field"><label htmlFor="ng-replace">Entra como</label>
                <select id="ng-replace" className="rtm-input" value={replaceId} onChange={(e) => setReplaceId(e.target.value)}>
                  <option value="">Reserva</option>
                  {team.rosterIds.slice(0, 5).map((id) => <option key={id} value={id}>Titular no lugar de {career.players[id].nick}</option>)}
                </select></div>
            )}
            <button type="button" className="rtm-btn rtm-btn-lime" onClick={() => run(finalizeSigning(career, session.id, replaceId || undefined))}>Assinar contrato</button>
          </div>
        )}
      </div>
    </section>
  );
}

export function Market(props: TabProps) {
  const { career, run } = props;
  const team = userTeam(career);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<PlayerRole | 'all'>('all');
  const [region, setRegion] = useState<Region | 'all'>('all');
  const [status, setStatus] = useState<'all' | 'free' | 'club' | 'scouted'>('all');
  const [shown, setShown] = useState(PAGE);
  const [tryoutRegion, setTryoutRegion] = useState<Region>(team.region);
  const [slotFor, setSlotFor] = useState<Record<string, string>>({});
  const deals = career.negotiations.filter((n) => n.status === 'open' || n.status === 'accepted').reverse();
  const freeScout = career.scouts.find((s) => s.assignment === null);

  const pool = useMemo(() => {
    const clubOf = new Map(Object.values(career.teams).flatMap((t) => t.rosterIds.map((id) => [id, t] as const)));
    const youth = new Set(career.academy.map((a) => a.playerId));
    // Ordena pelo meio da faixa visível: ordenar pelo overall real entregaria o que a névoa esconde.
    return Object.values(career.players)
      .filter((p) => !youth.has(p.id) && clubOf.get(p.id)?.id !== career.userTeamId)
      .map((player) => { const range = visibleOvr(career, player.id); return { player, club: clubOf.get(player.id) ?? null, range, mid: range[0] + range[1] }; })
      .sort((a, b) => b.mid - a.mid);
  }, [career]);
  const found = pool.filter(({ player, club }) =>
    (role === 'all' || player.role === role) && (region === 'all' || player.region === region)
    && (status === 'all' || (status === 'free' ? club === null : status === 'club' ? club !== null : career.reports[player.id] !== undefined))
    && `${player.nick} ${player.realName} ${club?.name ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="ch-stack">
      {deals.map((session) => <Negotiation key={`${session.id}-${session.status}`} {...props} session={session} />)}

      <section className="rtm-panel ch-pad">
        <PanelHead title="Jogadores" note="O overall aparece em faixa até um olheiro acompanhar de perto." />
        <div className="mk-filters">
          <input className="rtm-input" type="search" aria-label="Buscar jogador ou time" placeholder="Buscar jogador ou time" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} />
          <select className="rtm-input" aria-label="Função" value={role} onChange={(e) => { setRole(e.target.value as PlayerRole | 'all'); setShown(PAGE); }}>
            <option value="all">Todas as funções</option>{PLAYER_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <select className="rtm-input" aria-label="Região" value={region} onChange={(e) => { setRegion(e.target.value as Region | 'all'); setShown(PAGE); }}>
            <option value="all">Todas as regiões</option>{REGIONS.map((r) => <option key={r} value={r}>{REGION_NAMES[r]}</option>)}
          </select>
          <select className="rtm-input" aria-label="Situação" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setShown(PAGE); }}>
            <option value="all">Qualquer situação</option><option value="free">Sem clube</option><option value="club">Com contrato</option><option value="scouted">Já observados</option>
          </select>
        </div>
        {found.length === 0 ? <p className="rtm-empty">Ninguém com esses filtros. Tente outra função ou região.</p> : (
          <ul className="mk-list">
            {found.slice(0, shown).map(({ player, club, range }) => {
              const watching = career.scouts.some((s) => s.assignment?.kind === 'player' && s.assignment.playerId === player.id);
              return (
                <li key={player.id}>
                  <PlayerPhoto player={player} size={52} />
                  <div className="mk-who"><strong>{player.nick}</strong><span><Flag cc={player.country} /> {player.age} anos, {ROLE_LABELS[player.role]}</span></div>
                  <div className="mk-club"><strong>{club?.name ?? 'Sem clube'}</strong><span>{club ? `multa ${money(player.contract.buyout)}` : 'livre no mercado'}</span></div>
                  <div className="mk-ovr"><b className="rtm-num">{rangeText(range)}</b><span>{known(career, player.id)}% conhecido</span></div>
                  <div className="rtm-head-actions">
                    <button type="button" className="rtm-btn rtm-btn-sm" disabled={watching || !freeScout} title={!freeScout && !watching ? 'Todos os olheiros estão ocupados' : undefined}
                      onClick={() => freeScout && run(assignScout(career, freeScout.id, { kind: 'player', playerId: player.id }))}>
                      <Eye size={15} aria-hidden="true" />{watching ? 'Observando' : 'Observar'}
                    </button>
                    <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => { if (run(startNegotiation(career, player.id))) window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Negociar</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {found.length > shown && <button type="button" className="rtm-btn mk-more" onClick={() => setShown(shown + PAGE)}>Mostrar mais ({found.length - shown})</button>}
      </section>

      <div className="ch-cols ch-cols-even">
        <section className="rtm-panel ch-pad">
          <PanelHead title="Olheiros" note="Cada semana em campo estreita a faixa e revela personalidade." />
          <ul className="mk-staff">
            {career.scouts.map((scout) => {
              const job = scout.assignment;
              return (
                <li key={scout.id}>
                  <div><strong>{scout.name}</strong><span>{REGION_NAMES[scout.region]}, nota {scout.skill}, {money(scout.weeklyCost)} por semana</span></div>
                  <select className="rtm-input" aria-label={`Tarefa de ${scout.name}`} value={job === null ? '' : job.kind === 'region' ? job.region : 'player'}
                    onChange={(e) => run(assignScout(career, scout.id, e.target.value === '' ? null : { kind: 'region', region: e.target.value as Region }))}>
                    <option value="">De folga</option>
                    {job?.kind === 'player' && <option value="player">Na cola de {career.players[job.playerId].nick}</option>}
                    {REGIONS.map((r) => <option key={r} value={r}>Rodar {REGION_NAMES[r]}</option>)}
                  </select>
                </li>
              );
            })}
          </ul>
          <h3 className="mk-sub">Relatórios</h3>
          {Object.keys(career.reports).length === 0 ? <p className="rtm-empty">Nenhum relatório. Mande um olheiro para uma região ou para um jogador.</p> : (
            <ul className="mk-reports">
              {Object.values(career.reports).sort((a, b) => a.uncertainty - b.uncertainty).slice(0, 8).map((report) => (
                <li key={report.playerId}>
                  <strong>{career.players[report.playerId].nick}</strong>
                  <span>overall <b className="rtm-num">{rangeText(report.ovrRange)}</b>, potencial <b className="rtm-num">{rangeText(report.potentialRange)}</b></span>
                  <p>{report.verdict}{report.revealedTraits.length > 0 && ` ${report.revealedTraits.join(', ')}.`}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rtm-panel ch-pad">
          <PanelHead title="Academy" note={`${career.academy.length} de ${ACADEMY_LIMIT} vagas. Subir cedo demais custa forma e moral.`} />
          <ul className="mk-staff">
            {career.academy.map((prospect) => {
              const player = career.players[prospect.playerId];
              return (
                <li key={prospect.playerId} className="mk-kid">
                  <div className="rtm-team"><PlayerPhoto player={player} size={48} /><div><strong>{player.nick}</strong><span>{player.age} anos, {ROLE_LABELS[player.role]}, potencial {rangeText(prospect.potentialRange)}</span></div></div>
                  <Meter label="Pronto para subir" value={prospect.readiness} />
                  <div className="rtm-head-actions">
                    <select className="rtm-input" aria-label={`Vaga para ${player.nick}`} value={slotFor[player.id] ?? ''} onChange={(e) => setSlotFor({ ...slotFor, [player.id]: e.target.value })}>
                      <option value="">Vai para o banco</option>
                      {team.rosterIds.slice(0, 5).map((id) => <option key={id} value={id}>No lugar de {career.players[id].nick}</option>)}
                    </select>
                    <button type="button" className="rtm-btn rtm-btn-sm" disabled={team.rosterIds.length >= MAX_ROSTER} onClick={() => run(promoteProspect(career, player.id, slotFor[player.id] || undefined))}>Promover</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {career.academy.length === 0 && <p className="rtm-empty">Base vazia. Uma peneira traz até três garotos.</p>}
          <div className="mk-tryout">
            <select className="rtm-input" aria-label="Região da peneira" value={tryoutRegion} onChange={(e) => setTryoutRegion(e.target.value as Region)}>
              {REGIONS.map((r) => <option key={r} value={r}>{REGION_NAMES[r]}</option>)}
            </select>
            <button type="button" className="rtm-btn" disabled={career.academy.length >= ACADEMY_LIMIT || team.budget < TRYOUT_COST} onClick={() => run(holdTryouts(career, tryoutRegion))}>Fazer peneira ({money(TRYOUT_COST)})</button>
          </div>
        </section>
      </div>
    </div>
  );
}
