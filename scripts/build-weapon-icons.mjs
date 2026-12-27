// Tira só o desenho dos SVGs de arma do CS2 (viewBox e curva) e grava em src/v3/components/weaponArt.ts, sem nada mais do arquivo original.
//   node scripts/build-weapon-icons.mjs <pasta com os weapon_*.svg e item_*.svg>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FROM = {
  'AK-47': 'weapon_ak47', M4A4: 'weapon_m4a1', 'M4A1-S': 'weapon_m4a1_silencer', AWP: 'weapon_awp', 'SSG 08': 'weapon_ssg08', 'Desert Eagle': 'weapon_deagle',
  'Glock-18': 'weapon_glock', 'USP-S': 'weapon_usp_silencer', MP9: 'weapon_mp9', FAMAS: 'weapon_famas', Galil: 'weapon_galilar',
  smoke: 'weapon_smokegrenade', flash: 'weapon_flashbang', molotov: 'weapon_molotov', he: 'weapon_hegrenade',
  kevlar: 'item_kevlar', helmet: 'item_assaultsuit', c4: 'weapon_c4', kit: 'item_defuser',
};
const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Curva em coordenadas absolutas com uma casa: relativa, o arredondamento se soma e entorta o desenho. */
function flat(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+)(?:e-?\d+)?/g);
  const out = [];
  let [x, y, sx, sy, cmd, i] = [0, 0, 0, 0, '', 0];
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const n = (v) => String(Math.round(v * 10) / 10);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const low = cmd.toLowerCase();
    const rel = cmd === low;
    const a = tokens.slice(i, i + ARGS[low]).map(Number);
    if (a.length < ARGS[low] || a.some(Number.isNaN)) throw new Error(`curva quebrada em ${cmd}`);
    i += ARGS[low];
    if (low === 'z') { out.push('Z'); [x, y] = [sx, sy]; continue; }
    if (low === 'h') { x = rel ? x + a[0] : a[0]; out.push(`H${n(x)}`); }
    else if (low === 'v') { y = rel ? y + a[0] : a[0]; out.push(`V${n(y)}`); }
    else {
      const p = low === 'a' ? [...a.slice(0, 5), rel ? a[5] + x : a[5], rel ? a[6] + y : a[6]] : a.map((v, k) => (rel ? v + (k % 2 ? y : x) : v));
      [x, y] = p.slice(-2);
      out.push(low.toUpperCase() + p.map(n).join(' '));
      if (low === 'm') { [sx, sy] = [x, y]; cmd = rel ? 'l' : 'L'; }
    }
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  return { d: out.join('').replace(/ -/g, '-'), box };
}

const dir = process.argv[2];
const rows = Object.entries(FROM).map(([id, file]) => {
  const svg = readFileSync(join(dir, `${file}.svg`), 'utf8');
  const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
  if (paths.length !== 1) throw new Error(`${file}: esperava uma curva, veio ${paths.length}`);
  const { d, box } = flat(paths[0].replace(/\s+/g, ' '));
  const [l, t, r, b] = [Math.floor(box[0] * 2) / 2 - 0.5, Math.floor(box[1] * 2) / 2 - 0.5, Math.ceil(box[2] * 2) / 2 + 0.5, Math.ceil(box[3] * 2) / 2 + 0.5];
  return `  ${JSON.stringify(id)}: [${l}, ${t}, ${r - l}, ${b - t}, ${JSON.stringify(d)}],`;
});
writeFileSync(new URL('../src/v3/components/weaponArt.ts', import.meta.url), `// Gerado por scripts/build-weapon-icons.mjs. Desenhos dos ícones de arma do CS2 (Valve): para tirar, apague este arquivo e GearIcons.tsx.
/** Por item: esquerda, topo, largura e altura do desenho, e a curva. */
export const ART: Record<string, readonly [number, number, number, number, string]> = {
${rows.join('\n')}
};
`);
console.log(rows.map((r) => r.slice(0, 60)).join('\n'));
