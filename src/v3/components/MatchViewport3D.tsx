import { useI18n } from "../i18n";
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CSSProperties, Ref } from 'react';
import * as THREE from 'three';
import { loadMapAssets } from '../data/maps.ts';
import type { MapAssets } from '../data/maps.ts';
import { isReady, loadFailed, loadStep, readMatchLoad, sceneSignal } from '../engine/matchLoad.ts';
import { loadStagedMeta } from '../engine/cs/stage.ts';
import { canWatch, povIndexFromKey } from '../engine/render3d/broadcast.ts';
import type { CameraView } from '../engine/render3d/broadcast.ts';
import type { DirectorSnapshot } from '../engine/render3d/broadcastDirector.ts';
import { disposeTree } from '../engine/render3d/cs2Effects.ts';
import type { MapGraffiti } from '../engine/render3d/cs2Effects.ts';
import { deviceQuality } from '../engine/render3d/device.ts';
import type { Quality } from '../engine/render3d/environment.ts';
import { loadMapVisual } from '../engine/render3d/mapVisual.ts';
import { createMatchScene, WebGL2Unavailable } from '../engine/render3d/matchScene.ts';
import type { MatchScene, SceneProps, ViewportHandle } from '../engine/render3d/matchScene.ts';
import { loadOpenModel } from '../engine/render3d/openModels.ts';
import { takeScene } from '../engine/render3d/sceneAhead.ts';
import { preloadWeaponModels } from '../engine/render3d/weapons3d.ts';
import type { ViewmodelCosmetics, WeaponSticker } from '../engine/render3d/weapons3d.ts';
import type { HighlightClip, LiveMatchState, MapId, MapMeta } from '../types.ts';
import { useLoadAttempt, useStaged } from './useMatchLoad.ts';
import { fellLately } from './viewPrefs.ts';

export interface MatchViewport3DProps {
  /** Fonte única da verdade. O viewport só desenha; quem avança a partida é o pai. */
  match: LiveMatchState;
  resting?: SceneProps['resting'];
  /**
   * Chamado ~15x por segundo com o tempo real decorrido, nunca em pausa nem durante um replay. Uso típico:
   * `(dt, meta) => setMatch((m) => tickLiveMatch(m, dt, meta))`. A velocidade 1x/2x/4x já é
   * aplicada em tickLiveMatch, então não multiplique o dt.
   */
  onAdvance?: (dtSec: number, meta: MapMeta) => void;
  view?: CameraView;
  /** Jogador na câmera. Sem ele, o viewport escolhe e troca sozinho. */
  povPlayerId?: string;
  /** Teclas 1 a 0, e a troca automática quando o jogador da câmera morre. */
  onPovChange?: (unitId: string) => void;
  /** Tiros do jogador da câmera desde a última recarga. */
  onShots?: (fired: number) => void;
  /** A bala que tirou vida chegou na tela. null = a cena desistiu das que estavam no ar. */
  onImpact?: (victimId: string | null, hp: number) => void;
  /** A cena 3D está desenhando a partida. No radar de reserva não há bala para esperar. */
  onSceneChange?: (on: boolean) => void;
  /** Para trocar com a partida aberta, passe outra `key` junto. */
  quality?: Quality;
  /**
   * A cena não está de pé: a placa largou, ou o navegador recusou. `opening` = a tela de carregamento ainda está na frente.
   * Quem ouve decide o que entra no lugar; sem ninguém ouvindo, entra o radar de reserva.
   */
  onDown?: (why: 'FELL' | 'REFUSED', opening: boolean) => void;
  /** Travando há segundos, com a resolução já no chão. Uma vez por cena. */
  onDrowning?: () => void;
  /** A placa não dá conta desta qualidade, medido antes de a cena aparecer: a montagem para e espera outra `quality`. */
  onHeavy?: () => void;
  grafites?: readonly MapGraffiti[];
  /** Colado na arma em 1ª pessoa. */
  weaponSticker?: WeaponSticker | null;
  /** Adesivos que podem aparecer na partida, preparados antes do primeiro corte. */
  stickerPool?: readonly WeaponSticker[];
  /** Luvas e faca equipadas. Só visual. */
  cosmetics?: ViewmodelCosmetics | null;
  /** Os dois clubes em campo: a cor das faixas e o escudo no uniforme. */
  clubs?: SceneProps['clubs'];
  /** Acende a arena nesta cor (azarão virando o jogo). */
  arenaAccentColor?: string | null;
  /** 0..1: vinheta pulsante do clutch. */
  heartbeatIntensity?: number;
  /** Enquanto houver um clipe, ele toca no lugar da partida, que fica parada. */
  replay?: HighlightClip | null;
  onReplayEnd?: () => void;
  /** O lance que decide este round: a câmera chega antes e o tempo desacelera nele. */
  climax?: SceneProps['climax'];
  /** O lance aconteceu na tela. */
  onClimax?: () => void;
  /** Silhueta dos jogadores através da parede. Sem valor: ligada em Broadcast e Tática, desligada na 1ª pessoa e na livre. */
  xray?: boolean;
  /** O X-Ray mostra também os adversários. */
  xrayRivals?: boolean;
  /** Foto do jogador no cartão ao lado do boneco. */
  photoOf?: (nick: string) => string | undefined;
  /** Ordem da última chamada, no cartão do jogador na cena. */
  tagOf?: SceneProps['tagOf'];
  onPhotoError?: (url: string) => void;
  /** A cada corte do observador automático, com `view` em BROADCAST: quem está na tela, câmera e motivo. */
  onDirectorChange?: (snapshot: DirectorSnapshot) => void;
  /** Tira a mira da cena enquanto o mini-game está aberto. */
  hideCrosshair?: boolean;
  /** Radar e gravação de clipe. */
  ref?: Ref<ViewportHandle>;
  className?: string;
  style?: CSSProperties;
}

const MODELS_WAIT_MS = 2500;
const NO_GRAFFITI: readonly MapGraffiti[] = [];
const CSS_COLOR = { TR: '#E3B23C', CT: '#4C8DFF' } as const;

type ReadyWindow = { __RTM_READY?: boolean };
type Status = { mapId: MapId } & ({ kind: 'ready' | 'error' } | { kind: 'radar'; assets: MapAssets });

/** Sem WebGL2 a partida continua: radar 2D com os dez jogadores, no mesmo ritmo. */
function RadarFallback({ assets, match, onAdvance, replaying }: {
  assets: MapAssets; match: LiveMatchState; onAdvance?: MatchViewport3DProps['onAdvance']; replaying: boolean;
}) {
  const { t } = useI18n();
  const { meta, radarUrl } = assets;
  const running = !match.paused && !match.finished && !replaying;
  const advance = useRef(onAdvance);
  useEffect(() => { advance.current = onAdvance; });
  useEffect(() => {
    if (!running) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      advance.current?.(Math.min(0.25, (now - last) / 1000), meta);
      last = now;
    }, 66);
    return () => clearInterval(id);
  }, [running, meta]);
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', containerType: 'size' }}>
      <div style={{ position: 'relative', width: 'min(100cqw, 100cqh)', aspectRatio: '1' }}>
        <img src={radarUrl} alt={t("live.radarDe", { displayName: meta.displayName })} style={{ width: '100%', height: '100%', display: 'block' }} />
        {match.units.filter((u) => u.alive && !u.unseen).map((u) => {
          const [a, b] = [meta.landmarks[u.originLandmark], meta.landmarks[u.targetLandmark]];
          // Com a engine a posição é a do mapa; sem ela, a do corredor.
          const [x, y] = u.pos ? [0.5 + u.pos.x / 100, 0.5 + u.pos.z / 100] : [a.rx + (b.rx - a.rx) * u.progress, a.ry + (b.ry - a.ry) * u.progress];
          return (
            <span
              key={u.id}
              className="v3-label"
              style={{
                position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`,
                transform: 'translate(-50%,-50%)', padding: '1px 6px', whiteSpace: 'nowrap', color: CSS_COLOR[u.side],
                background: 'rgba(11,13,17,.86)', borderBottom: '2px solid ', font: "600 11px/16px 'Inter',Arial,sans-serif", fontVariantNumeric: 'lining-nums tabular-nums',
              }}
            >
              {u.nick} {u.hp}
            </span>
          );
        })}
      </div>
      <p role="status" style={{ position: 'absolute', bottom: 8, margin: 0, padding: '2px 8px', color: '#F2F0EA', background: 'rgba(11,13,17,.86)' }}>{t("live.radar2dACena3dNao")}</p>
    </div>
  );
}

export function MatchViewport3D({
  match, resting, onAdvance, view = 'GOTV_FPS', povPlayerId, onPovChange, onShots, onImpact, onSceneChange, quality, onDown, onDrowning, onHeavy, grafites = NO_GRAFFITI, weaponSticker = null, stickerPool, cosmetics = null, clubs = null, arenaAccentColor = null,
  heartbeatIntensity = 0, replay = null, onReplayEnd, climax = null, onClimax, xray, xrayRivals = false, photoOf, tagOf, onPhotoError, onDirectorChange, hideCrosshair, ref, className, style,
}: MatchViewport3DProps) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MatchScene | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [ownPov, setOwnPov] = useState<string | null>(null);
  const { mapId } = match;
  const attempt = useLoadAttempt();

  const changePov = (id: string) => {
    setOwnPov(id);
    onPovChange?.(id);
  };
  const props: SceneProps = {
    match, resting, onAdvance, view, povPlayerId: povPlayerId ?? ownPov, onPovChange: changePov, onShots, onImpact, grafites, weaponSticker, stickerPool, cosmetics, clubs, arenaAccentColor,
    heartbeatIntensity, replay, onReplayEnd, climax, onClimax, xray: xray ?? (view === 'BROADCAST' || view === 'TACTICAL'), xrayRivals, photoOf, tagOf, onPhotoError, onDirectorChange, hideCrosshair, onDrowning, onHeavy,
  };
  const latest = useRef(props);
  const tellDown = useRef(onDown);
  useEffect(() => {
    latest.current = props;
    tellDown.current = onDown;
  });

  useImperativeHandle(ref, () => ({
    radar: () => sceneRef.current?.radar() ?? null,
    clouds: () => sceneRef.current?.clouds() ?? null,
    way: (from, to) => sceneRef.current?.way(from, to) ?? [],
    clipSupport: () => sceneRef.current?.clipSupport() ?? 'photo',
    startClip: async () => (await sceneRef.current?.startClip()) ?? null,
    stopClip: async () => sceneRef.current?.stopClip(),
  }), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,dialog,[contenteditable]')) return;
      const index = povIndexFromKey(e.key);
      const { match: m, replay: clip } = latest.current;
      if (index !== null && m.units[index] && (clip || canWatch(m, index))) latest.current.onPovChange?.(m.units[index].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let assets: MapAssets | null = null;
    const flags = window as unknown as ReadyWindow;
    flags.__RTM_READY = false;

    const close = () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
    const isOpening = () => {
      const load = readMatchLoad();
      return !!load.id && !isReady(load);
    };
    const down = (why: 'FELL' | 'REFUSED', loaded: MapAssets) => {
      close();
      if (tellDown.current) {
        tellDown.current(why, isOpening());
        return;
      }
      flags.__RTM_READY = true;
      setStatus({ mapId, kind: 'radar', assets: loaded });
    };
    const signal = sceneSignal();
    async function start(target: HTMLDivElement) {
      // Armas e soldado vêm depois da malha crua (veja sceneAhead.ts), sem segurar a partida: atrasou, entra a geometria desenhada na hora, que é a mesma.
      const models = loadMapAssets(mapId).then(() => {
        signal.throwIfAborted();
        return Promise.race([Promise.all([preloadWeaponModels(), loadOpenModel('soldier')]), new Promise((done) => { setTimeout(done, MODELS_WAIT_MS); })]);
      });
      void models.then(() => loadStep('teams'), () => {});
      const [[loaded, parts], meta] = await Promise.all([takeScene(mapId, quality ?? deviceQuality()), loadStagedMeta(mapId, true), models]);
      assets = { ...loaded, meta };
      const [radar, visual] = await Promise.all([new THREE.TextureLoader().loadAsync(loaded.radarUrl), loadMapVisual(mapId, loaded.meta)]);
      if (cancelled) {
        radar.dispose();
        if (visual) disposeTree(visual);
        return;
      }
      loadStep('map');
      const scene = await createMatchScene(target, assets, parts, radar, mapId, () => latest.current, () => {
        flags.__RTM_READY = true;
        setStatus({ mapId, kind: 'ready' });
      }, () => { if (!cancelled) down('FELL', assets!); }, visual, fellLately());
      // Saiu da partida enquanto a cena montava, em fatias.
      if (cancelled) scene.dispose(); else sceneRef.current = scene;
    }
    start(host).catch((error: unknown) => {
      if (cancelled || signal.aborted) return;
      const refused = error instanceof WebGL2Unavailable;
      if (!refused) console.error('MatchViewport3D:', error);
      // Com o mapa baixado, qualquer falha da cena 3D ainda deixa a partida jogável.
      if (assets) {
        down(refused ? 'REFUSED' : 'FELL', assets);
        return;
      }
      setStatus({ mapId, kind: 'error' });
      // Com a partida na tela, a internet que caiu agora volta daqui a pouco.
      if (isOpening()) loadFailed(); else tellDown.current?.('REFUSED', false);
    });

    return () => {
      cancelled = true;
      close();
      flags.__RTM_READY = false;
    };
  }, [mapId, attempt, quality]);

  const current = status?.mapId === mapId ? status : null;
  const kind = current?.kind ?? 'loading';
  const drawing = kind === 'ready';
  useStaged(drawing || kind === 'radar', match);
  const sceneChange = useRef(onSceneChange);
  useEffect(() => { sceneChange.current = onSceneChange; });
  useEffect(() => { sceneChange.current?.(drawing); }, [drawing]);
  // Sem a cena 3D não há replay para tocar: devolve a tela à partida.
  const stuckReplay = replay !== null && (kind === 'radar' || kind === 'error');
  useEffect(() => {
    if (stuckReplay) latest.current.onReplayEnd?.();
  }, [stuckReplay]);

  return (
    <div
      ref={hostRef}
      className={className}
      data-status={kind}
      data-view={view}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', ...style }}
    >
      {current?.kind === 'radar' && <RadarFallback assets={current.assets} match={match} onAdvance={onAdvance} replaying={replay !== null} />}
      {(kind === 'loading' || kind === 'error') && (
        <p
          role="status"
          className="m-late"
          style={{ position: 'absolute', inset: 0, margin: 0, display: 'grid', placeItems: 'center', color: '#9AA3B2', pointerEvents: 'none' }}
        >
          {kind === 'error' ? t("live.mapa3dIndisponivelVerifiqueAConexao") : t("live.carregandoMapa3d")}
        </p>
      )}
    </div>
  );
}
