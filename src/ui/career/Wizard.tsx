import { useMemo, useState } from 'react';
import { Lock, Trash2 } from 'lucide-react';
import { realTeams } from '../../fm/arena3d/showcase';
import { SCENARIOS, createNewCareer, deleteSaveSlot, listSaveSlots } from '../../fm/careerStore';
import { REGION_NAMES, money, userRoster, userTeam } from '../../fm/dynamics';
import { featuresFor, isScenarioUnlocked } from '../../fm/monetization';
import { GOAL_LABELS } from '../../fm/season';
import { TWIST_LABELS, scenarioById } from '../../fm/worldGen';
import type { CareerState, ProTierState, Region, ScenarioId } from '../../fm/types';
import { PanelHead, TeamLogo } from '../kit';

interface Props {
  initialScenario: ScenarioId;
  tier: ProTierState;
  onCreate: (career: CareerState) => void;
  onLoad: (slotId: string) => void;
  /** Uma carreira foi apagada: quem estiver com ela aberta precisa saber. */
  onDeleted: (slotId: string) => void;
}

const DIFFICULTY = ['', 'Tranquilo', 'Leve', 'Equilibrado', 'Difícil', 'Brutal'];
const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Wizard({ initialScenario, tier, onCreate, onLoad, onDeleted }: Props) {
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initialScenario);
  const [clubId, setClubId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState<Region | 'all'>('all');
  const [manager, setManager] = useState('');
  const [orgName, setOrgName] = useState('');
  const [orgTag, setOrgTag] = useState('');
  const [slots, setSlots] = useState(() => listSaveSlots());
  const [deleting, setDeleting] = useState<string | null>(null);

  const scenario = scenarioById(scenarioId);
  const clubs = useMemo(() => realTeams(), []);
  const club = clubs.find((c) => c.id === clubId) ?? null;
  const visible = clubs.filter((c) =>
    (region === 'all' || c.region === region) && normalize(`${c.name} ${c.tag}`).includes(normalize(query.trim())));
  const slotLimit = featuresFor(tier).maxSaveSlots;
  const full = slots.length >= slotLimit;

  // Cenários de time fixo: mostra quem o jogador vai comandar antes de confirmar.
  const preset = useMemo(
    () => (scenario.pickClub || scenario.customOrg ? null : createNewCareer({ scenarioId, managerName: 'Técnico', seed: scenarioId === 'weekly_challenge' ? undefined : 2026 })),
    [scenario, scenarioId],
  );
  const presetTeam = preset ? userTeam(preset) : null;
  const team = scenario.pickClub ? club : presetTeam;
  const ready = !full && (!scenario.pickClub || club !== null);

  const remove = (slotId: string) => {
    deleteSaveSlot(slotId);
    setSlots(listSaveSlots());
    setDeleting(null);
    onDeleted(slotId);
  };

  const submit = () => {
    if (!ready) return;
    onCreate(createNewCareer({
      scenarioId, managerName: manager, customOrgName: orgName, customOrgTag: orgTag,
      teamId: scenario.pickClub ? club?.id : undefined,
    }));
  };

  return (
    <main className="wz-main">
      <div className="wz-steps">
        <header className="wz-intro">
          <h1>Nova carreira</h1>
          <p>Escolha a história, o clube e o nome na porta da sala. O resto é com você.</p>
        </header>

        {slots.length > 0 && (
          <section>
            <PanelHead title="Carreiras salvas" note={slotLimit > 99 ? undefined : `${slots.length} de ${slotLimit} espaços usados neste navegador.`} />
            <ul className="wz-slots">
              {slots.map((slot) => (
                <li key={slot.slotId}>
                  <div>
                    <strong>{slot.teamName}</strong>
                    <span>{slot.managerName} · semana {slot.week} de {slot.season} · #{slot.worldRank} do mundo</span>
                  </div>
                  {deleting === slot.slotId ? (
                    <div className="rtm-head-actions">
                      <button type="button" className="rtm-btn rtm-btn-sm rtm-btn-crimson" onClick={() => remove(slot.slotId)}>Apagar de vez</button>
                      <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => setDeleting(null)}>Manter</button>
                    </div>
                  ) : (
                    <div className="rtm-head-actions">
                      <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => onLoad(slot.slotId)}>Continuar</button>
                      <button type="button" className="rtm-btn rtm-btn-sm" aria-label={`Apagar carreira de ${slot.teamName}`} onClick={() => setDeleting(slot.slotId)}><Trash2 size={15} aria-hidden="true" /></button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <PanelHead title="1. Cenário" />
          <div className="wz-scenarios" role="group" aria-label="Cenário">
            {SCENARIOS.map((item) => {
              const locked = !isScenarioUnlocked(tier, item.id);
              return (
                <button key={item.id} type="button" className="wz-scenario" aria-pressed={item.id === scenarioId} disabled={locked} onClick={() => setScenarioId(item.id)}>
                  <strong>{item.title}</strong>
                  <span>{item.tagline}</span>
                  <small>{locked ? <><Lock size={13} aria-hidden="true" /> Cenário do Pro Manager</> : `${DIFFICULTY[item.difficulty]} · ${money(item.startingBudget)}`}</small>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <PanelHead title="2. Clube" note={scenario.pickClub ? 'Os 80 times de 2026, pela posição no ranking VRS.' : undefined} />
          {scenario.pickClub && (
            <>
              <div className="wz-filters">
                <input className="rtm-input" type="search" aria-label="Buscar clube" placeholder="Buscar por nome ou tag" value={query} onChange={(e) => setQuery(e.target.value)} />
                <select className="rtm-input" aria-label="Região" value={region} onChange={(e) => setRegion(e.target.value as Region | 'all')}>
                  <option value="all">Todas as regiões</option>
                  {(Object.keys(REGION_NAMES) as Region[]).map((r) => <option key={r} value={r}>{REGION_NAMES[r]}</option>)}
                </select>
              </div>
              {visible.length === 0
                ? <p className="rtm-empty">Nenhum clube com esse nome nessa região. Limpe a busca ou troque o filtro.</p>
                : (
                  <div className="wz-clubs" role="group" aria-label="Clube">
                    {visible.map((c) => (
                      <button key={c.id} type="button" className="wz-club" aria-pressed={c.id === clubId} onClick={() => setClubId(c.id)}>
                        <b>{c.worldRank}</b><TeamLogo team={c} size={36} /><strong>{c.name}</strong>
                      </button>
                    ))}
                  </div>
                )}
            </>
          )}
          {scenario.customOrg && (
            <div className="wz-filters">
              <div className="rtm-field"><label htmlFor="wz-org">Nome da organização</label>
                <input id="wz-org" className="rtm-input" maxLength={28} placeholder={scenario.defaultOrgName} value={orgName} onChange={(e) => setOrgName(e.target.value)} /></div>
              <div className="rtm-field"><label htmlFor="wz-tag">Tag</label>
                <input id="wz-tag" className="rtm-input" maxLength={6} placeholder={scenario.defaultOrgTag} value={orgTag} onChange={(e) => setOrgTag(e.target.value.toUpperCase())} /></div>
            </div>
          )}
          {preset && presetTeam && (
            <div className="wz-preset">
              <TeamLogo team={presetTeam} size={64} />
              <div>
                <strong>{presetTeam.name}, #{presetTeam.worldRank} do mundo</strong>
                <span>{userRoster(preset).map((p) => p.nick).join(', ')}</span>
                {preset.twist && <span>Regra da semana: {TWIST_LABELS[preset.twist].title}. {TWIST_LABELS[preset.twist].description}</span>}
              </div>
            </div>
          )}
        </section>

        <section>
          <PanelHead title="3. Técnico" />
          <div className="rtm-field wz-manager"><label htmlFor="wz-manager">Seu nome no comando</label>
            <input id="wz-manager" className="rtm-input" maxLength={24} placeholder="Técnico" autoComplete="nickname" value={manager} onChange={(e) => setManager(e.target.value)} /></div>
        </section>
      </div>

      <aside className="wz-summary">
        <div className="wz-summary-team">
          {team ? <TeamLogo team={team} size={72} /> : <img src="/brand/rtm-v2-logo.jpg" alt="" width={72} height={72} />}
          <h2>{team?.name ?? (scenario.customOrg ? orgName.trim() || scenario.defaultOrgName : 'Escolha um clube')}</h2>
        </div>
        <p>{scenario.description}</p>
        <dl>
          <div><dt>Meta da diretoria</dt><dd>{GOAL_LABELS[scenario.goal]}</dd></div>
          <div><dt>Caixa inicial</dt><dd className="rtm-num">{money(preset ? userTeam(preset).budget : scenario.startingBudget)}</dd></div>
          <div><dt>Dificuldade</dt><dd>{DIFFICULTY[scenario.difficulty]}</dd></div>
        </dl>
        {full && <p className="rtm-notice" data-tone="bad">Seus {slotLimit} espaços estão cheios. Apague uma carreira para começar outra.</p>}
        <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" disabled={!ready} onClick={submit}>
          {scenario.pickClub && !club ? 'Escolha um clube' : 'Assumir o comando'}
        </button>
      </aside>
    </main>
  );
}
