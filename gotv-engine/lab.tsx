// Só no `vite dev`: uma partida sozinha na tela, para comparar os dois renderizadores com a mesma câmera.
// /gotv-engine/lab.html?map=de_dust2&view=GOTV_FPS&gotv=engine
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MatchViewport3D } from '../src/v3/components/MatchViewport3D.tsx';
import { createInitialCareerState } from '../src/v3/data/initialState.ts';
import { createLiveMatch, tickLiveMatch } from '../src/v3/engine/liveMatch.ts';
import { startEngine } from '../src/v3/engine/gotvEngine/engine.ts';
import { loadMapFile } from '../src/v3/engine/gotvEngine/mapFile.ts';
import { mapTextures } from '../src/v3/engine/gotvEngine/images.ts';
import type { CameraView } from '../src/v3/engine/render3d/broadcast.ts';
import type { ViewportHandle } from '../src/v3/engine/render3d/matchScene.ts';
import type { MapId, MapMeta } from '../src/v3/types.ts';

const q = new URLSearchParams(location.search);
const map = (q.get('map') ?? 'de_dust2') as MapId;
const view = (q.get('view') ?? 'GOTV_FPS') as CameraView;

/** ?t=12: a partida já começa nesse segundo e parada, para as duas capturas mostrarem o mesmo instante. */
const at = Number(q.get('t') ?? 0);
const meta = (await (await fetch(`/maps3d/${map}_meta.json`)).json()) as MapMeta;
function opening() {
  let m = createLiveMatch(createInitialCareerState(), map, { startRound: 1, seed: Number(q.get('seed') ?? 7) });
  for (let s = 0; s < at; s += 1 / 15) m = tickLiveMatch(m, 1 / 15, meta);
  return at ? { ...m, paused: true } : m;
}

// eslint-disable-next-line react-refresh/only-export-components -- página de teste, sem recarga a quente
function Lab() {
  const [match, setMatch] = useState(opening);
  const paused = useRef(at > 0);
  const screen = useRef<ViewportHandle>(null);
  const [round, setRound] = useState(0);
  const [camera, setCamera] = useState(view);
  // No console: lab.pause(false), lab.look('BROADCAST'), lab.again() monta a cena outra vez na mesma aba.
  const pause = (on: boolean) => { paused.current = on; setMatch((m) => ({ ...m, paused: on })); };
  useEffect(() => { Object.assign(window, { lab: { pause, look: setCamera, again: () => setRound((n) => n + 1), screen, match } }); }, [match]);
  return <MatchViewport3D key={round} ref={screen} match={match} view={camera} povPlayerId={match.units[Number(q.get('pov') ?? 0)]?.id} onAdvance={(dt, meta) => { if (!paused.current) setMatch((m) => tickLiveMatch(m, dt, meta)); }} />;
}
// ?solo: só a engine, com o console dela em window.lines.
async function solo() {
  const canvas = document.createElement('canvas');
  canvas.id = 'canvas';
  [canvas.width, canvas.height] = [innerWidth, innerHeight];
  document.getElementById('root')!.append(canvas);
  const lines: string[] = [];
  Object.assign(window, { lines });
  const files = [{ path: `maps/${map}.bsp`, data: await loadMapFile(`/gotv-engine/maps/${map}.bin`) }, ...await mapTextures(map, 512)];
  const engine = await startEngine(canvas, map, files, (l) => lines.push(l));
  Object.assign(window, { engine, __RTM_READY: true });
  const frame = (now: number) => { engine.flush(); engine.step(now); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
}
if (q.has('solo')) void solo();
else createRoot(document.getElementById('root')!).render(<Lab />);
