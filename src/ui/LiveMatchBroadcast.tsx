import { useMemo, useState } from 'react';
import { Box, FastForward, Play, Radio, Shield, Timer } from 'lucide-react';
import { MAP_IMAGES } from '../data/media';
import { Broadcast3DViewer, type ArenaTheme } from '../fm/arena3d/Broadcast3DViewer';
import { selectKeyRounds } from '../fm/arena3d/mapLayouts3d';
import {
  MAP_GEOMETRY,
  applyVetoStep,
  autoCompleteVeto,
  buildSeriesResult,
  callTacticalTimeout,
  createLiveMatch,
  createVeto,
  mapLabel,
  simulateNextRound,
  simulateToEnd,
} from '../fm/matchEngine';
import { createRng, hashSeed } from '../fm/rng';
import type { MatchBriefing } from '../fm/careerStore';
import { FOCUS_LABELS, PACE_LABELS } from './labels';
import type {
  LiveMatchState,
  MapId,
  MatchResult,
  RoundLog,
  TacticalPlan,
  TimeoutCallType,
  VetoState,
} from '../fm/types';

interface Props {
  briefing: MatchBriefing;
  initialPlan: TacticalPlan;
  arenaTheme?: ArenaTheme;
  /** Seed da carreira: a mesma partida com as mesmas decisões dá o mesmo resultado. */
  seed?: number;
  onFinishSeries: (result: MatchResult) => void;
  onCancel?: () => void;
}

const TIMEOUT_CALLS: { type: TimeoutCallType; title: string; desc: string }[] = [
  { type: 'calm_tilt', title: 'Acalmar Vestiário', desc: 'Reduz tilt imediato e recupera moral para os próximos 3 rounds.' },
  { type: 'anti_strat', title: 'Anti-Strat Estrela', desc: 'Anula a estrela adversária e aumenta leitura de bombsite.' },
  { type: 'pace_switch', title: 'Quebrar Ritmo', desc: 'Muda velocidade de execução para confundir a defesa inimiga.' },
  { type: 'force_gamble', title: 'Call de Force Ousada', desc: 'Bônus de impacto em rounds de economia apertada.' },
];

export function LiveMatchBroadcast({ briefing, initialPlan, arenaTheme = 'default', seed, onFinishSeries, onCancel }: Props) {
  const [phase, setPhase] = useState<'veto' | 'live'>('veto');
  const [plan, setPlan] = useState<TacticalPlan>(initialPlan);
  const [veto, setVeto] = useState<VetoState>(() =>
    createVeto(briefing.bestOf, [briefing.squads[0].team.id, briefing.squads[1].team.id])
  );
  const [baseSeed] = useState(() => seed ?? Date.now() >>> 0);
  const picked = veto.maps.map((m) => m.map);
  const banned = veto.steps.flatMap((s) => (s.action === 'ban' && s.map ? [s.map] : []));
  const [mapIdx, setMapIdx] = useState(0);
  const [completedMaps, setCompletedMaps] = useState<LiveMatchState[]>([]);
  const [live, setLive] = useState<LiveMatchState | null>(null);
  const [viewMode, setViewMode] = useState<'radar2d' | 'arena3d'>('radar2d');
  const [selectedRoundFor3D, setSelectedRoundFor3D] = useState<RoundLog | null>(null);
  const [showTimeoutMenu, setShowTimeoutMenu] = useState(false);
  const [timeoutFeedback, setTimeoutFeedback] = useState<string | null>(null);

  const [own, rival] = briefing.squads;
  const oppStar = useMemo(() => [...rival.players].sort((a, b) => b.ovr - a.ovr)[0], [rival.players]);

  const startMap = (mapsList: MapId[], index: number, prevMaps: LiveMatchState[]) => {
    const mapId = mapsList[index]!;
    const match = createLiveMatch(
      briefing.squads[0],
      briefing.squads[1],
      mapId,
      plan,
      createRng(hashSeed(baseSeed, briefing.fixture.id, index)),
      briefing.isLan,
      briefing.opponentPlan
    );
    setMapIdx(index);
    setCompletedMaps(prevMaps);
    setLive(match);
    setSelectedRoundFor3D(null);
    setPhase('live');
  };

  const handleVetoPick = (mapId: MapId) => {
    if (veto.done) return;
    // O rival responde na hora, até a vez voltar para o usuário.
    setVeto(autoCompleteVeto(applyVetoStep(veto, mapId), briefing.squads, 1));
  };

  const handleStartSeries = () => {
    const finalVeto = veto.done ? veto : autoCompleteVeto(veto, briefing.squads);
    setVeto(finalVeto);
    startMap(finalVeto.maps.map((m) => m.map), 0, []);
  };

  const handleSimRound = () => {
    if (!live || live.status === 'finished') return;
    const next = simulateNextRound(live);
    setLive(next);
    setSelectedRoundFor3D(next.rounds[next.rounds.length - 1] ?? null);
  };

  /** Antes do pistol ainda não há round gravado: abrir o 3D já joga o primeiro. */
  const handleOpen3D = () => {
    if (live && live.rounds.length === 0) handleSimRound();
    setViewMode('arena3d');
  };

  const handleSimMap = () => {
    if (!live || live.status === 'finished') return;
    const done = simulateToEnd(live);
    setLive(done);
    const keys = selectKeyRounds(done.rounds, 1);
    setSelectedRoundFor3D(keys[0]?.round ?? done.rounds[done.rounds.length - 1] ?? null);
  };

  const handleTimeout = (callType: TimeoutCallType) => {
    if (!live || live.status === 'finished') return;
    const res = callTacticalTimeout(live, callType, 0);
    setLive(res.match);
    setTimeoutFeedback(res.message);
    setShowTimeoutMenu(false);
    setTimeout(() => setTimeoutFeedback(null), 4000);
  };

  const handleAdvanceSeries = () => {
    if (!live || live.status !== 'finished') return;
    const allMaps = [...completedMaps, live];
    const winsA = allMaps.filter((m) => m.winner === 0).length;
    const winsB = allMaps.filter((m) => m.winner === 1).length;
    const needed = Math.ceil(briefing.bestOf / 2);

    if (winsA >= needed || winsB >= needed || mapIdx + 1 >= picked.length) {
      const result = buildSeriesResult(briefing.fixture.id, briefing.bestOf, allMaps);
      onFinishSeries(result);
    } else {
      startMap(picked, mapIdx + 1, allMaps);
    }
  };

  // ═══════════════ PHASE 1: VETO & ANTI-STRAT DOSSIER ═══════════════
  if (phase === 'veto') {
    const currentStep = veto.steps[veto.current];
    return (
      <div style={{ display: 'grid', gap: 18 }}>
        <div className="rtm-panel" style={{ padding: 20, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
          <div>
            <span className="rtm-pill" style={{ borderColor: '#C8FF2E', color: '#C8FF2E' }}>
              MD{briefing.bestOf} · {briefing.isLan ? 'PALCO DE LAN' : 'ONLINE'} · CHANCE EST. {Math.round(briefing.mapOdds * 100)}%
            </span>
            <div className="rtm-display" style={{ fontSize: 32, fontWeight: 900, marginTop: 6 }}>
              {own.team.name} <span style={{ color: '#F59E0B' }}>VS</span> {rival.team.name}
            </div>
            <div style={{ fontSize: 13, color: '#94A3B8' }}>
              Veto de Mapas + Dossiê Anti-Strat Pré-Série
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {onCancel && (
              <button type="button" className="rtm-btn" onClick={onCancel}>
                Voltar
              </button>
            )}
            <button
              type="button"
              className="rtm-btn"
              onClick={() => setVeto(autoCompleteVeto(veto, briefing.squads))}
            >
              Auto-Veto
            </button>
            <button type="button" className="rtm-btn rtm-btn-lime" onClick={handleStartSeries}>
              <Play size={15} /> Entrar no Servidor
            </button>
          </div>
        </div>

        {/* Anti-Strat Dossier */}
        <div className="rtm-panel-2" style={{ padding: 16, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <div className="rtm-mono" style={{ fontSize: 10, color: '#F59E0B', fontWeight: 800 }}>DOSSIÊ DO ADVERSÁRIO</div>
            <div style={{ fontSize: 13, marginTop: 4 }}>
              Estrela: <strong>{oppStar?.nick}</strong> ({oppStar?.role})
            </div>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
              Ritmo: <strong>{PACE_LABELS[briefing.opponentPlan.pace]}</strong> · Foco: <strong>{FOCUS_LABELS[briefing.opponentPlan.siteFocus]}</strong>
            </div>
          </div>
          <div>
            <div className="rtm-mono" style={{ fontSize: 10, color: '#38BDF8', fontWeight: 800 }}>SEU PLANO TÁTICO</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              {(['slow', 'default', 'explosive'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={plan.pace === p ? 'rtm-btn rtm-btn-cyan' : 'rtm-btn'}
                  style={{ padding: '4px 10px', fontSize: 11 }}
                  onClick={() => setPlan({ ...plan, pace: p })}
                >
                  {PACE_LABELS[p]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="rtm-mono" style={{ fontSize: 10, color: '#C8FF2E', fontWeight: 800 }}>ANTI-STRAT</div>
            <button
              type="button"
              className={plan.antiStratTargetId === oppStar?.id ? 'rtm-btn rtm-btn-lime' : 'rtm-btn'}
              style={{ marginTop: 6, padding: '5px 10px', fontSize: 11 }}
              onClick={() =>
                setPlan({
                  ...plan,
                  antiStratTargetId: plan.antiStratTargetId === oppStar?.id ? null : (oppStar?.id ?? null),
                })
              }
            >
              <Shield size={13} /> {plan.antiStratTargetId === oppStar?.id ? `Anulando ${oppStar?.nick} ✓` : `Marcar ${oppStar?.nick}`}
            </button>
          </div>
        </div>

        {/* Interactive Map Pool */}
        <div className="rtm-panel" style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div className="rtm-display" style={{ fontSize: 22, fontWeight: 900 }}>
              {veto.done
                ? `MAPAS DEFINIDOS: ${picked.map((m) => mapLabel(m)).join(' → ')}`
                : `SUA VEZ: ${currentStep?.action === 'ban' ? 'BANIR UM MAPA' : 'ESCOLHER MAPA'}`}
            </div>
            <span className="rtm-mono" style={{ fontSize: 11, color: '#94A3B8' }}>
              Banidos: {banned.length} · Escolhidos: {picked.length}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 12 }}>
            {(['mirage', 'dust2', 'inferno', 'nuke', 'ancient', 'anubis', 'train'] as MapId[]).map((m) => {
              const isBanned = banned.includes(m);
              const isPicked = picked.includes(m);
              const myMastery = Math.round(own.team.mapMastery[m]);
              const oppMastery = Math.round(rival.team.mapMastery[m]);
              return (
                <button
                  key={m}
                  type="button"
                  disabled={isBanned || isPicked || veto.done}
                  onClick={() => handleVetoPick(m)}
                  style={{
                    position: 'relative',
                    height: 128,
                    borderRadius: 10,
                    overflow: 'hidden',
                    border: isPicked ? '2px solid #C8FF2E' : isBanned ? '1px solid rgba(255,59,92,0.5)' : '1px solid rgba(255,255,255,0.16)',
                    background: `linear-gradient(180deg, rgba(7,9,14,0.25), rgba(7,9,14,0.92)), url(${MAP_IMAGES[m]}) center/cover`,
                    color: '#FFFFFF',
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    textAlign: 'left',
                    cursor: isBanned || isPicked || veto.done ? 'default' : 'pointer',
                    opacity: isBanned ? 0.42 : 1,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="rtm-display" style={{ fontSize: 20, fontWeight: 900 }}>{mapLabel(m)}</span>
                    {isPicked && <span className="rtm-mono" style={{ fontSize: 10, background: '#C8FF2E', color: '#07090E', padding: '2px 5px', borderRadius: 4, fontWeight: 800 }}>PICK</span>}
                    {isBanned && <span className="rtm-mono" style={{ fontSize: 10, background: '#FF3B5C', color: '#FFF', padding: '2px 5px', borderRadius: 4, fontWeight: 800 }}>BAN</span>}
                  </div>
                  <div className="rtm-mono" style={{ fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#C8FF2E' }}>VOCÊ {myMastery}%</span>
                    <span style={{ color: '#F59E0B' }}>RIVAL {oppMastery}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (!live) return null;

  // ═══════════════ PHASE 2: LIVE BROADCAST (2D RADAR + 3D VIEWER + TIMEOUTS + HLTV SCOREBOARD) ═══════════════
  const latestRound = live.rounds[live.rounds.length - 1] ?? null;
  const active3DRound = selectedRoundFor3D ?? latestRound;
  const keyRounds = selectKeyRounds(live.rounds, 5);
  const geom = MAP_GEOMETRY[live.mapId];
  const latestFrame = latestRound?.frames[latestRound.frames.length - 1] ?? null;
  const seriesMaps = [...completedMaps, live];
  const seriesDecided = [0, 1].some((slot) => seriesMaps.filter((m) => m.winner === slot).length >= Math.ceil(briefing.bestOf / 2));
  const avgTilt = Math.round(
    live.teams[0].players.reduce((s, p) => s + p.tilt, 0) / Math.max(1, live.teams[0].players.length)
  );
  const avgMoney = Math.round(
    live.teams[0].players.reduce((s, p) => s + p.money, 0) / Math.max(1, live.teams[0].players.length)
  );

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Broadcast Scoreboard Header */}
      <div
        className="rtm-panel"
        style={{
          padding: '14px 20px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          borderTop: '3px solid #C8FF2E',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div>
            <span className="rtm-mono" style={{ fontSize: 10, color: '#C8FF2E', fontWeight: 800 }}>
              MAPA {mapIdx + 1}/{picked.length} · {mapLabel(live.mapId).toUpperCase()} · {live.currentSide}
            </span>
            <div className="rtm-display" style={{ fontSize: 34, fontWeight: 900, lineHeight: 1 }}>
              {live.teams[0].tag} <span style={{ color: '#C8FF2E' }}>{live.score[0]}</span>
              <span style={{ color: '#64748B', margin: '0 8px' }}>:</span>
              <span style={{ color: '#F59E0B' }}>{live.score[1]}</span> {live.teams[1].tag}
            </div>
          </div>
          <div className="rtm-mono" style={{ fontSize: 11, color: '#94A3B8', display: 'grid', gap: 2 }}>
            <span>ECON MÉDIA: <strong style={{ color: '#4ADE80' }}>${avgMoney.toLocaleString('en-US')}</strong></span>
            <span>TILT ELENCO: <strong style={{ color: avgTilt > 55 ? '#FF3B5C' : '#38BDF8' }}>{avgTilt}%</strong></span>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className={viewMode === 'radar2d' ? 'rtm-btn rtm-btn-cyan' : 'rtm-btn'}
            onClick={() => setViewMode('radar2d')}
          >
            <Radio size={14} /> Radar 2D
          </button>
          <button
            type="button"
            className={viewMode === 'arena3d' ? 'rtm-btn rtm-btn-amber' : 'rtm-btn'}
            style={viewMode === 'arena3d' ? undefined : { borderColor: '#F59E0B', color: '#FBBF24' }}
            onClick={handleOpen3D}
          >
            <Box size={14} /> 3D Broadcast
          </button>

          {live.status === 'live' ? (
            <>
              <button
                type="button"
                className="rtm-btn rtm-btn-crimson"
                disabled={live.teams[0].timeoutsLeft <= 0}
                onClick={() => setShowTimeoutMenu((s) => !s)}
              >
                <Timer size={14} /> Timeout ({live.teams[0].timeoutsLeft})
              </button>
              <button type="button" className="rtm-btn rtm-btn-lime" onClick={handleSimRound}>
                <Play size={14} /> Próximo Round
              </button>
              <button type="button" className="rtm-btn" onClick={handleSimMap}>
                <FastForward size={14} /> Simular Mapa
              </button>
            </>
          ) : (
            <button type="button" className="rtm-btn rtm-btn-lime" onClick={handleAdvanceSeries}>
              {seriesDecided ? 'Encerrar série e salvar' : 'Próximo mapa'}
            </button>
          )}
        </div>
      </div>

      {/* Tactical Timeout Picker */}
      {showTimeoutMenu && (
        <div className="rtm-panel" style={{ padding: 16, borderColor: '#FF3B5C' }}>
          <div className="rtm-display" style={{ fontSize: 20, fontWeight: 900, color: '#FF6B81', marginBottom: 10 }}>
            PAUSE TÁTICO · ESCOLHA A CALL DO TÉCNICO (IMPACTO NOS PRÓXIMOS 3 ROUNDS)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
            {TIMEOUT_CALLS.map((tc) => (
              <button
                key={tc.type}
                type="button"
                className="rtm-panel-2"
                style={{ padding: 12, textAlign: 'left', cursor: 'pointer' }}
                onClick={() => handleTimeout(tc.type)}
              >
                <strong style={{ color: '#F8FAFC', fontSize: 13 }}>{tc.title}</strong>
                <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 4 }}>{tc.desc}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {timeoutFeedback && (
        <div className="rtm-panel-2" style={{ padding: '10px 14px', borderColor: '#C8FF2E', color: '#C8FF2E', fontSize: 13, fontWeight: 700 }}>
          Pausa técnica: {timeoutFeedback}
        </div>
      )}

      {/* Main Tactical Viewport: 3D Broadcast Viewer OR 2D Tactical SVG Radar */}
      {viewMode === 'arena3d' && active3DRound ? (
        <Broadcast3DViewer
          mapId={live.mapId}
          round={active3DRound}
          teamAName={live.teams[0].name}
          teamBName={live.teams[1].name}
          teamATag={live.teams[0].tag}
          teamBTag={live.teams[1].tag}
          arenaTheme={arenaTheme}
          highlightLabel={keyRounds.find((k) => k.round.number === active3DRound.number)?.title ?? `Round ${active3DRound.number}`}
        />
      ) : (
        <div className="rtm-live-grid">
          {/* 2D Animated Tactical Radar */}
          <div className="rtm-panel" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span className="rtm-display" style={{ fontSize: 20, fontWeight: 900 }}>
                RADAR TÁTICO 2D · {mapLabel(live.mapId).toUpperCase()}
              </span>
              {latestRound && (
                <button
                  type="button"
                  className="rtm-btn rtm-btn-amber"
                  style={{ padding: '4px 10px', fontSize: 11 }}
                  onClick={() => {
                    setSelectedRoundFor3D(latestRound);
                    setViewMode('arena3d');
                  }}
                >
                  Ver round {latestRound.number} em 3D
                </button>
              )}
            </div>
            <svg
              viewBox="0 0 100 100"
              style={{
                width: '100%',
                maxHeight: 380,
                background: 'radial-gradient(circle at 50% 50%, #131D2E 0%, #070A10 100%)',
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.1)',
              }}
            >
              {/* Map Lanes */}
              {geom.links.map((lk, idx) => {
                const a = geom.nodes[lk.from];
                const b = geom.nodes[lk.to];
                if (!a || !b) return null;
                return (
                  <line
                    key={idx}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="rgba(148,163,184,0.22)"
                    strokeWidth={Math.max(1.8, (lk.width ?? 6) * 0.45)}
                    strokeLinecap="round"
                  />
                );
              })}
              {/* Callouts & Sites */}
              {Object.values(geom.nodes).map((node) => {
                const isSite = node.kind === 'site';
                const isA = node.id === geom.sites.A;
                return (
                  <g key={node.id}>
                    {isSite && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={5.8}
                        fill={isA ? 'rgba(245,158,11,0.2)' : 'rgba(56,189,248,0.2)'}
                        stroke={isA ? '#F59E0B' : '#38BDF8'}
                        strokeWidth={0.5}
                      />
                    )}
                    <text
                      x={node.x}
                      y={node.y + (isSite ? 1 : 0.6)}
                      textAnchor="middle"
                      fill={isSite ? '#FFFFFF' : 'rgba(148,163,184,0.65)'}
                      fontSize={isSite ? 3.2 : 2.2}
                      fontWeight={isSite ? 800 : 600}
                    >
                      {node.label}
                    </text>
                  </g>
                );
              })}
              {/* Live 10 Operators */}
              {latestFrame?.players.map((p) => (
                <g key={p.playerId} opacity={p.alive ? 1 : 0.3}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={2.1}
                    fill={p.side === 'CT' ? '#38BDF8' : '#F59E0B'}
                    stroke="#07090E"
                    strokeWidth={0.5}
                  />
                  {p.alive && (
                    <text x={p.x} y={p.y - 2.8} textAnchor="middle" fill="#F8FAFC" fontSize={2.3} fontWeight={700}>
                      {p.nick}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>

          {/* Round Feed & Key 3D Highlights */}
          <div className="rtm-panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 455, overflowY: 'auto' }}>
            <div className="rtm-display" style={{ fontSize: 20, fontWeight: 900 }}>
              MELHORES ROUNDS & FEED AO VIVO
            </div>
            {keyRounds.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {keyRounds.map((kr) => (
                  <button
                    key={kr.round.number}
                    type="button"
                    className="rtm-btn rtm-btn-amber"
                    style={{ padding: '5px 9px', fontSize: 12 }}
                    onClick={() => {
                      setSelectedRoundFor3D(kr.round);
                      setViewMode('arena3d');
                    }}
                  >
                    R{kr.round.number} em 3D: {kr.title}
                  </button>
                ))}
              </div>
            )}
            {live.rounds.length === 0 ? (
              <div style={{ fontSize: 13, color: '#94A3B8' }}>
                Os times estão no servidor. Use "Próximo Round" para o pistol ou "3D Broadcast" para assistir direto na arena.
              </div>
            ) : (
              [...live.rounds].reverse().slice(0, 10).map((r) => (
                <div key={r.number} className="rtm-panel-2" style={{ padding: '8px 10px', fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong className="rtm-mono" style={{ color: r.winner === 0 ? '#C8FF2E' : '#F59E0B' }}>
                      R{r.number} · {r.score[0]}:{r.score[1]} ({r.buys[0].toUpperCase()} vs {r.buys[1].toUpperCase()})
                    </strong>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRoundFor3D(r);
                        setViewMode('arena3d');
                      }}
                      style={{
                        background: 'transparent',
                        border: '1px solid rgba(56,189,248,0.4)',
                        color: '#38BDF8',
                        borderRadius: 4,
                        padding: '1px 6px',
                        fontSize: 10,
                        cursor: 'pointer',
                      }}
                    >
                      Ver em 3D
                    </button>
                  </div>
                  <div style={{ color: '#CBD5E1', marginTop: 3 }}>{r.narration}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* HLTV Rating 2.1 Live Scoreboard */}
      <div className="rtm-panel" style={{ padding: 16, overflowX: 'auto' }}>
        <div className="rtm-display" style={{ fontSize: 20, fontWeight: 900, marginBottom: 10 }}>
          PLACAR HLTV · RATING 2.1
        </div>
        <table style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse', fontSize: 12 }} className="rtm-mono">
          <thead>
            <tr style={{ color: '#94A3B8', borderBottom: '1px solid rgba(255,255,255,0.1)', textAlign: 'left' }}>
              <th style={{ padding: '6px 8px' }}>JOGADOR</th>
              <th>FUNÇÃO</th>
              <th>K-D</th>
              <th>ADR</th>
              <th>KAST</th>
              <th>HS%</th>
              <th>CLUTCH</th>
              <th>RATING 2.1</th>
            </tr>
          </thead>
          <tbody>
            {live.scoreboard.map((row) => (
              <tr key={row.playerId} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <td style={{ padding: '7px 8px', fontWeight: 700, color: row.slot === 0 ? '#C8FF2E' : '#F8FAFC' }}>
                  {row.nick} {live.mvpId === row.playerId ? '★ MVP' : ''}
                </td>
                <td style={{ color: '#94A3B8' }}>{row.role}</td>
                <td>{row.kills}-{row.deaths}</td>
                <td>{row.adr.toFixed(1)}</td>
                <td>{Math.round(row.kast)}%</td>
                <td>{Math.round(row.hsPct)}%</td>
                <td>{row.clutches}</td>
                <td style={{ fontWeight: 800, color: row.rating >= 1.15 ? '#4ADE80' : row.rating < 0.85 ? '#FF3B5C' : '#F8FAFC' }}>
                  {row.rating.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
