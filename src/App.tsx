import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { CareerStart, CareerTab } from './ui/career/shared';
import type { UTTab } from './ui/UltimateTeamHub';
import { MAP_POOL, type MapId } from './types';

// Hub e FinalScreen (v1) importam estes tipos daqui.
export type { CareerState, PickemState } from './ClassicApp';

const HomeV2 = lazy(() => import('./ui/HomeV2').then((m) => ({ default: m.HomeV2 })));
const CareerHubV2 = lazy(() => import('./ui/CareerHubV2').then((m) => ({ default: m.CareerHubV2 })));
const UltimateTeamScreen = lazy(() => import('./ui/UltimateTeamScreen').then((m) => ({ default: m.UltimateTeamScreen })));
const Showcase3D = lazy(() => import('./ui/Showcase3DModal').then((m) => ({ default: m.Showcase3DModal })));
const ClassicApp = lazy(() => import('./ClassicApp'));

export type Route =
  | { view: 'v2-home' }
  | { view: 'v2-career'; start?: CareerStart; tab?: CareerTab }
  | { view: 'v2-ut'; tab?: UTTab }
  | { view: 'v2-3d'; map?: MapId }
  | { view: 'classic' };

/** Links da v1 que já circulam por aí e precisam continuar abrindo a tela certa. */
const CLASSIC_HASHES = new Set(['#admin', '#hall', '#carreira', '#carreira-crm', '#carreira-acessos', '#banners']);
const CAREER_TABS: readonly CareerTab[] = ['central', 'inbox', 'elenco', 'mercado', 'temporada', 'midia'];

function readRoute(): Route {
  if (CLASSIC_HASHES.has(window.location.hash.toLowerCase())) return { view: 'classic' };
  const query = new URLSearchParams(window.location.search);
  switch (query.get('view')) {
    case 'career': {
      const start = query.get('start');
      return {
        view: 'v2-career', tab: CAREER_TABS.find((t) => t === query.get('tab')),
        start: start === 'new' || start === 'weekly' ? start : undefined,
      };
    }
    case 'ut': return { view: 'v2-ut' };
    case 'ut-packs': return { view: 'v2-ut', tab: 'packs' };
    case '3d': return { view: 'v2-3d', map: MAP_POOL.find((m) => m === query.get('map')) };
    case 'classic': return { view: 'classic' };
    default: return { view: 'v2-home' };
  }
}

function urlFor(route: Route): string {
  const base = window.location.pathname;
  switch (route.view) {
    case 'v2-home': return base;
    case 'v2-career': return `${base}?view=career${route.start ? `&start=${route.start}` : ''}${route.tab ? `&tab=${route.tab}` : ''}`;
    case 'v2-ut': return `${base}?view=${route.tab === 'packs' ? 'ut-packs' : 'ut'}`;
    case 'v2-3d': return `${base}?view=3d${route.map ? `&map=${route.map}` : ''}`;
    case 'classic': return `${base}?view=classic`;
  }
}

const TITLES: Record<Exclude<Route['view'], 'classic'>, string> = {
  'v2-home': 'Road to Major v2 · CS2 Manager, Ultimate Team e arena 3D',
  'v2-career': 'Carreira · Road to Major v2',
  'v2-ut': 'Ultimate Team · Road to Major v2',
  'v2-3d': 'Arena 3D · Road to Major v2',
};

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute);

  const go = useCallback((next: Route) => {
    window.history.pushState(null, '', urlFor(next));
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);
  const goHome = useCallback(() => go({ view: 'v2-home' }), [go]);

  useEffect(() => {
    const sync = () => setRoute(readRoute());
    // Na v1, o hash é navegação interna dela: só interessa quando chega de fora.
    const onHash = () => { if (CLASSIC_HASHES.has(window.location.hash.toLowerCase())) sync(); };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  useEffect(() => {
    // A v1 cuida do próprio título.
    if (route.view !== 'classic') document.title = TITLES[route.view];
  }, [route.view]);

  if (route.view === 'classic') {
    return (
      <>
        <div className="rtm-classic-bar">
          <span>Você está no Modo Clássico (v1)</span>
          <button type="button" onClick={goHome}>Voltar ao v2</button>
        </div>
        <Suspense fallback={null}><ClassicApp /></Suspense>
      </>
    );
  }

  return (
    <Suspense fallback={<div className="rtm-root rtm-boot" role="status">Carregando</div>}>
      {route.view === 'v2-home' && (
        <HomeV2
          onCareer={(start) => go({ view: 'v2-career', start })}
          onUltimateTeam={(tab) => go({ view: 'v2-ut', tab })}
          onShowcase={(map) => go({ view: 'v2-3d', map })}
          onClassic={() => go({ view: 'classic' })}
        />
      )}
      {route.view === 'v2-career' && (
        <CareerHubV2
          key={route.start ?? 'resume'}
          start={route.start}
          initialTab={route.tab}
          onHome={goHome}
          onStarted={() => window.history.replaceState(null, '', urlFor({ view: 'v2-career' }))}
        />
      )}
      {route.view === 'v2-ut' && <UltimateTeamScreen key={route.tab ?? 'squad'} initialTab={route.tab} onBackHome={goHome} />}
      {route.view === 'v2-3d' && <Showcase3D key={route.map ?? 'mirage'} initialMap={route.map} onClose={goHome} />}
    </Suspense>
  );
}
