// De onde sai cada granada das jogadas da casa. A busca é de src/v3/engine/cs/rehearse.ts; aqui ela roda no catálogo e grava.
//   node scripts/bake-play-throws.ts [só estas jogadas: as outras ficam como estão no arquivo] [smoke, flash ou molotov: não grava, mostra o que cada um delas alcança]
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import { MAP_PLAYS, PLAY_ROLES } from '../src/v3/data/plays.ts';
import { Ground } from '../src/v3/engine/cs/ground.ts';
import { FAR_ASIDE_M, placeNade, POST_M, radarOf, rowOf, search } from '../src/v3/engine/cs/rehearse.ts';
import type { Stage } from '../src/v3/engine/cs/state.ts';
import { EngineWorld } from '../src/v3/engine/cs/world.ts';
import { trianglesOf, unpackWorld } from '../src/v3/engine/cs/worldFormat.ts';
import { ctHolds, trHolds } from '../src/v3/engine/tactics/demoPlaybooks.ts';
import type { Zone } from '../src/v3/engine/tactics/demoPlaybooks.ts';
import type { MapId, MapMeta, UtilityId } from '../src/v3/types.ts';

const MAPS = new URL('../public/maps3d/', import.meta.url).pathname;
const OUT = new URL('../src/v3/data/playThrows.ts', import.meta.url).pathname;

const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
/** Com um tipo no segundo argumento, mostra que callouts cada um da jogada alcança com ele: serve para escolher o que o catálogo promete. */
const table = process.argv[3] as UtilityId | undefined;
const baked: [id: string, row: string][] = [];
let [found, pros, missing] = [0, 0, 0];
for (const mapId of MAP_IDS as MapId[]) {
  const plays = MAP_PLAYS[mapId].filter((p) => !only || only.test(p.id));
  if (!plays.length) continue;
  const mesh = readFileSync(`${MAPS}${mapId}.bin`);
  const world = new EngineWorld(unpackWorld(gunzipSync(readFileSync(`${MAPS}${mapId}_engine.bin`))), trianglesOf(mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength) as ArrayBuffer));
  const st: Stage = { world, ground: new Ground(world, mapId) };
  const radar = radarOf(JSON.parse(readFileSync(`${MAPS}${mapId}_meta.json`, 'utf8')) as MapMeta, world.metre);
  for (const play of plays) {
    if (table) {
      // Só o que importa: onde o outro lado segura perto do bomb, e o meio.
      const zones: Zone[] = play.site ? [play.site, 'M'] : ['A', 'M', 'B'];
      const held = new Set(zones.flatMap((zone) => (play.side === 'TR' ? ctHolds(mapId, zone) : trHolds(mapId, zone)).filter((h) => h.share >= 0.03).map((h) => h.k)));
      const rows = [...held].flatMap((at) => {
        const who = [false, true].flatMap((early) => PLAY_ROLES.flatMap((by) => {
          const hit = search(st, play, { by, kind: table, at, ...(early && { early: true as const }) }, play.kind === 'STACK' ? POST_M : FAR_ASIDE_M);
          return hit && hit.score < 40 ? [`${by}${early ? '*' : ''} ${hit.score.toFixed(0)}`] : [];
        }));
        return who.length ? [`${at}: ${who.join(' ')}`] : [`${at}: -`];
      });
      console.log(`${play.id} ${table} | ${rows.join(' | ')}`);
      continue;
    }
    const places = new Map<string, number>();
    const row = play.nades.map((nade) => {
      const hand = `${nade.by}${nade.early ?? ''}`;
      const other = places.get(hand);
      const hit = placeNade(st, play, nade, other);
      if (!hit) {
        missing++;
        console.log(`SEM LUGAR ${play.id}: ${nade.by} ${nade.kind} ${nade.at}${nade.early ? ' early' : ''} (${play.men[nade.by].join('>')})`);
        return 'null';
      }
      found++;
      pros += Number(hit.pro);
      const { line } = hit;
      places.set(hand, line.cell);
      if (only) console.log(`${play.id}: ${nade.by} ${nade.kind} ${nade.at} ${hit.pro ? 'demo' : 'arco'}${line.air ? ' pulando' : ''} de ${world.landmarkOf(line.cell)}, custo ${hit.score.toFixed(1)}, cai a ${hit.off.toFixed(1)} m, voa ${line.fly.toFixed(1)} s`);
      return `[${rowOf(line, radar).join(', ')}]`;
    });
    baked.push([play.id, `  '${play.id}': [\n${row.map((r) => `    ${r},`).join('\n')}\n  ],`]);
  }
}
if (!table) console.log(`${found} com lugar (${pros} das demos), ${missing} sem`);
if (only && !table) writeFileSync(OUT, baked.reduce((file, [id, row]) => file.replace(new RegExp(`^  '${id}': \\[\\n(?:    .*\\n)*  \\],$`, 'm'), () => row), readFileSync(OUT, 'utf8')));
if (!only) writeFileSync(OUT, `// Gerado por scripts/bake-play-throws.ts a partir do chão da engine e dos arremessos das demos. Não edite à mão.

/** Um arremesso: os pés, o rumo e a altura da mira, a mão, a velocidade da saída, os segundos no ar, se é pulando, e os pés no radar em milésimos. */
export type PlayThrow = readonly [
  x: number, y: number, z: number, yaw: number, pitch: number, hx: number, hy: number, hz: number, vx: number, vy: number, vz: number, fly: number, air: number, rx: number, ry: number,
];

/** De onde sai cada granada da jogada, na ordem da lista dela. */
export const PLAY_THROWS: Record<string, readonly PlayThrow[]> = {
${baked.map(([, row]) => row).join('\n')}
};
`);
