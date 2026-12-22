import { useEffect, useMemo, useState } from 'react';
import { Shuffle, X } from 'lucide-react';
import { MAP_IMAGES } from '../data/media';
import { Broadcast3DViewer, type ArenaTheme } from '../fm/arena3d/Broadcast3DViewer';
import { createShowcaseRound } from '../fm/arena3d/showcase';
import { mapLabel } from '../fm/matchEngine';
import type { RoundEndReason } from '../fm/types';
import type { MapId } from '../types';
import { Segmented, TeamLogo, TopBar } from './kit';

interface Props {
  initialMap?: MapId;
  onClose: () => void;
}

const MAPS: MapId[] = ['mirage', 'dust2', 'inferno', 'nuke', 'ancient', 'anubis', 'train'];
const THEMES: { value: ArenaTheme; label: string }[] = [
  { value: 'default', label: 'Major' }, { value: 'rio_gold', label: 'Rio Gold' },
  { value: 'katowice_ice', label: 'Katowice Ice' }, { value: 'major_obsidian', label: 'Obsidian' },
];
const REASONS: Record<RoundEndReason, string> = {
  elimination: 'Eliminação', bomb_exploded: 'C4 explodiu', bomb_defused: 'C4 desarmada', time_expired: 'Tempo esgotado',
};

/** Palco 3D: um round de uma partida simulada entre times do topo de 2026, em qualquer um dos sete mapas. */
export function Showcase3DModal({ initialMap = 'mirage', onClose }: Props) {
  const [map, setMap] = useState<MapId>(initialMap);
  const [take, setTake] = useState(0);
  const [theme, setTheme] = useState<ArenaTheme>('default');
  const { teams: [home, away], round, highlight } = useMemo(() => createShowcaseRound(map, take), [map, take]);

  const nickOf = (id: string) => round.frames[0].players.find((p) => p.playerId === id)?.nick ?? '';
  const slotOf = (id: string) => round.frames[0].players.find((p) => p.playerId === id)?.slot;
  const pickMap = (next: MapId) => { setMap(next); setTake(0); };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="rtm-root">
      <TopBar onLogo={onClose} section="Arena 3D">
        <button type="button" className="rtm-btn rtm-btn-sm" onClick={onClose}><X size={16} aria-hidden="true" />Fechar</button>
      </TopBar>
      <main className="sc-main">
        <div className="sc-bug">
          <div className="sc-side"><TeamLogo team={home} size={48} /><div><strong>{home.name}</strong><span>#{home.worldRank} do mundo</span></div></div>
          <div className="sc-score"><b>{round.score[0]}</b><span>Round {round.number}</span><b>{round.score[1]}</b></div>
          <div className="sc-side"><TeamLogo team={away} size={48} /><div><strong>{away.name}</strong><span>#{away.worldRank} do mundo</span></div></div>
        </div>

        <Broadcast3DViewer
          mapId={map}
          round={round}
          teamAName={home.name}
          teamBName={away.name}
          teamATag={home.tag}
          teamBTag={away.tag}
          arenaTheme={theme}
          hideThemeSelect
          height="clamp(480px, 66vh, 780px)"
          highlightLabel={highlight?.badge}
        />

        <div className="sc-controls">
          <div className="sc-maps" role="group" aria-label="Mapa">
            {MAPS.map((id) => (
              <button key={id} type="button" className="hv-map" aria-pressed={id === map} onClick={() => pickMap(id)}>
                <img src={MAP_IMAGES[id]} alt="" /><span>{mapLabel(id)}</span>
              </button>
            ))}
          </div>
          <Segmented label="Tema da arena" options={THEMES} value={theme} onChange={setTheme} />
          <button type="button" className="rtm-btn rtm-btn-lime rtm-btn-lg" onClick={() => setTake((n) => n + 1)}><Shuffle size={17} aria-hidden="true" />Outro round</button>
        </div>

        <section className="sc-story">
          <div>
            <h2>{highlight?.title ?? round.narration}</h2>
            <p>{round.narration}</p>
            <p className="rtm-dim">{REASONS[round.reason]}. Partida simulada pela engine com os elencos de 2026, não é um jogo real.</p>
          </div>
          <ol>
            {round.kills.map((kill, i) => (
              <li key={`${kill.killerId}-${kill.victimId}-${i}`}>
                <strong data-slot={slotOf(kill.killerId)}>{nickOf(kill.killerId)}</strong>
                <span>{kill.weapon.toUpperCase()}{kill.headshot ? ' na cabeça' : ''}</span>
                <strong data-slot={slotOf(kill.victimId)}>{nickOf(kill.victimId)}</strong>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
