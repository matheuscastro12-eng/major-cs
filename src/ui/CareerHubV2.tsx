import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Home, Inbox as InboxIcon, LayoutDashboard, Newspaper, Plus, Repeat2, Users } from 'lucide-react';
import {
  advanceWeek, completeMatchAndUpdateCareer, createNewCareer, listSaveSlots, loadCareerFromSlot, prepareMatch, saveCareerToSlot, simulatePendingMatch,
} from '../fm/careerStore';
import { userTeam } from '../fm/dynamics';
import type { ActionResult } from '../fm/market';
import { loadTier, saveTier, togglePreview } from '../fm/monetization';
import { openEvents } from '../fm/narrative';
import { STAGE_LABELS } from '../fm/season';
import type { CareerState, MatchResult, ProTierState } from '../fm/types';
import { loadUTState } from '../fm/ultimateTeam';
import { Central } from './career/Central';
import { Inbox } from './career/Inbox';
import { Market } from './career/Market';
import { Media } from './career/Media';
import { Season } from './career/Season';
import type { CareerStart, CareerTab, TabProps } from './career/shared';
import { Squad } from './career/Squad';
import { Wizard } from './career/Wizard';
import { TeamLogo, TopBar } from './kit';
import { LiveMatchBroadcast } from './LiveMatchBroadcast';

interface Props {
  start?: CareerStart;
  initialTab?: CareerTab;
  onHome: () => void;
  /** A carreira saiu do wizard: a URL pode voltar a apontar para a carreira em si. */
  onStarted: () => void;
}

const TABS: { id: CareerTab; label: string; Icon: typeof Users }[] = [
  { id: 'central', label: 'Central', Icon: LayoutDashboard }, { id: 'inbox', label: 'Inbox', Icon: InboxIcon },
  { id: 'elenco', label: 'Elenco e tática', Icon: Users }, { id: 'mercado', label: 'Mercado e base', Icon: Repeat2 },
  { id: 'temporada', label: 'Temporada', Icon: CalendarDays }, { id: 'midia', label: 'Mídia e finanças', Icon: Newspaper },
];

interface Session {
  career: CareerState;
  slotId: string;
  /** Demonstração aberta por link: só vira save quando o jogador faz a primeira ação. */
  demo: boolean;
}

const newSlotId = () => `carreira-${Date.now().toString(36)}`;

function openSession(): Session {
  for (const slot of listSaveSlots()) {
    const career = loadCareerFromSlot(slot.slotId);
    if (career) return { career, slotId: slot.slotId, demo: false };
  }
  return { career: createNewCareer({ scenarioId: 'fallen_giant', managerName: 'Técnico', seed: 2026 }), slotId: newSlotId(), demo: true };
}

/** No celular as abas rolam de lado: mantém a ativa à vista sem mexer na rolagem da página. */
const showInRow = (el: HTMLElement | null) => {
  if (el?.parentElement) el.parentElement.scrollLeft = el.offsetLeft - 24;
};

export function CareerHubV2({ start, initialTab = 'central', onHome, onStarted }: Props) {
  const [session, setSession] = useState<Session | null>(() => (start ? null : openSession()));
  const [wizard, setWizard] = useState(start !== undefined);
  const [tab, setTab] = useState<CareerTab>(initialTab);
  const [playing, setPlaying] = useState(false);
  const [lastResult, setLastResult] = useState<MatchResult | null>(null);
  const [tier, setTier] = useState<ProTierState>(() => loadTier());
  const [arenaTheme] = useState(() => loadUTState().equippedArenaTheme);
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const persist = (next: Session) => {
    const saved = saveCareerToSlot(next.slotId, next.career, { tier });
    setSaveError(saved.ok ? null : saved.message);
    setSession({ ...next, demo: false });
  };

  const goTo = (next: CareerTab) => {
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
    contentRef.current?.focus({ preventScroll: true });
  };

  const openCareer = (next: Session, save: boolean) => {
    if (save) persist(next); else setSession(next);
    setWizard(false);
    setLastResult(null);
    goTo('central');
    onStarted();
  };

  if (wizard || !session) {
    return (
      <div className="rtm-root">
        <TopBar onLogo={onHome} section="Carreira">
          {session && <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => setWizard(false)}>Voltar para {userTeam(session.career).name}</button>}
          <button type="button" className="rtm-btn rtm-btn-sm" onClick={onHome}><Home size={15} aria-hidden="true" />Início</button>
        </TopBar>
        <Wizard
          initialScenario={start === 'weekly' ? 'weekly_challenge' : 'open_qualifier'}
          tier={tier}
          onCreate={(career) => openCareer({ career, slotId: newSlotId(), demo: false }, true)}
          onLoad={(slotId) => {
            const career = loadCareerFromSlot(slotId);
            if (career) openCareer({ career, slotId, demo: false }, false);
            else setToast({ text: 'Este save está corrompido ou é de outra versão.', bad: true });
          }}
          onDeleted={(slotId) => { if (session?.slotId === slotId) setSession(null); }}
        />
        {toast && <div className="rtm-toast" role="status" data-tone={toast.bad ? 'bad' : undefined}>{toast.text}</div>}
      </div>
    );
  }

  const { career } = session;
  const team = userTeam(career);
  const pending = openEvents(career).length;
  const commit = (next: CareerState, message?: string) => {
    persist({ ...session, career: next });
    if (message) setToast({ text: message, bad: false });
  };
  const run = (result: ActionResult): boolean => {
    if (result.state !== career) persist({ ...session, career: result.state });
    setToast({ text: result.message, bad: !result.ok });
    return result.ok;
  };
  const showResult = (next: CareerState, result: MatchResult) => {
    commit(next);
    setLastResult(result);
    goTo('central');
  };
  const advance = () => {
    const next = advanceWeek(career);
    setLastResult(null);
    commit(next, next.status === 'active' ? `Semana ${next.week}: ${next.calendar[next.week - 1].title}` : undefined);
    goTo('central');
  };
  const simulate = () => {
    const { state, result } = simulatePendingMatch(career);
    if (result) showResult(state, result);
  };

  const briefing = playing ? prepareMatch(career) : null;
  if (briefing) {
    return (
      <div className="rtm-root">
        <TopBar section={`${STAGE_LABELS[briefing.fixture.stage]}, ${briefing.fixture.label.toLowerCase()}`} />
        <main className="ch-live">
          <LiveMatchBroadcast
            briefing={briefing}
            initialPlan={career.plan}
            arenaTheme={arenaTheme}
            seed={career.rngState}
            onCancel={() => setPlaying(false)}
            onFinishSeries={(result) => {
              setPlaying(false);
              showResult(completeMatchAndUpdateCareer(career, result), result);
            }}
          />
        </main>
      </div>
    );
  }

  const tabProps: TabProps = { career, commit, run, goTo };
  return (
    <div className="rtm-root">
      <TopBar onLogo={onHome} section="Carreira">
        <span className="rtm-dim rtm-hide-sm">{session.demo ? 'Demonstração, ainda não salva' : saveError ? 'Não salvo' : 'Salvo neste navegador'}</span>
        <button type="button" className="rtm-btn rtm-btn-sm" onClick={() => setWizard(true)}><Plus size={15} aria-hidden="true" />Nova carreira</button>
      </TopBar>
      <div className="ch-shell">
        <aside className="ch-side">
          <div className="ch-club">
            <TeamLogo team={team} size={56} />
            <div><strong>{team.name}</strong><span>#{team.worldRank} do mundo</span><span>{career.managerName}</span></div>
          </div>
          <nav aria-label="Carreira">
            {TABS.map(({ id, label, Icon }) => (
              <button key={id} type="button" ref={tab === id ? showInRow : undefined} aria-current={tab === id ? 'page' : undefined} onClick={() => goTo(id)}>
                <Icon size={18} aria-hidden="true" /><span>{label}</span>
                {id === 'inbox' && pending > 0 && <b aria-label={`${pending} pendentes`}>{pending}</b>}
              </button>
            ))}
          </nav>
        </aside>

        <main className="ch-main" ref={contentRef} tabIndex={-1}>
          <div className="ch-ruler">
            <div><strong>Temporada {career.season}, semana {career.week}</strong><span>{career.calendar[career.week - 1].title}</span></div>
            <ol aria-label="Semanas da temporada">
              {career.calendar.map((event) => (
                <li key={event.week} data-status={event.status} data-lan={event.isLan} title={`Semana ${event.week}: ${event.title}`} aria-current={event.status === 'current' ? 'step' : undefined}>{event.week}</li>
              ))}
            </ol>
          </div>
          {saveError && <p className="rtm-notice" data-tone="bad" role="alert">{saveError} Seu progresso está só na memória desta aba.</p>}
          {tab === 'central' && <Central {...tabProps} onPlay={() => { setPlaying(true); window.scrollTo({ top: 0 }); }} onSimulate={simulate} onAdvance={advance} onNewCareer={() => setWizard(true)} lastResult={lastResult} onDismissResult={() => setLastResult(null)} />}
          {tab === 'inbox' && <Inbox {...tabProps} />}
          {tab === 'elenco' && <Squad {...tabProps} />}
          {tab === 'mercado' && <Market {...tabProps} />}
          {tab === 'temporada' && <Season {...tabProps} />}
          {tab === 'midia' && <Media {...tabProps} tier={tier} onTogglePro={() => { const next = togglePreview(tier); saveTier(next); setTier(next); }} />}
        </main>
      </div>
      {toast && <div className="rtm-toast" role="status" data-tone={toast.bad ? 'bad' : undefined}>{toast.text}</div>}
    </div>
  );
}
