/**
 * Baixa fotos de superfície da Poly Haven (CC0) e empacota cada uma em duas imagens de 1024 px:
 *   public/textures/pbr/<id>/diff.webp  cor, já com a oclusão dos vãos
 *   public/textures/pbr/<id>/nra.webp   R e G = normal x e y (OpenGL), B = rugosidade
 * Conjuntos antigos com nor.webp e rough.webp no lugar são reempacotados sem baixar nada.
 *
 * Rode com: node scripts/build-surface-textures.mjs [id ...]. No fim ele imprime as linhas de PBR_INFO (textures.ts).
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';

const OUT = new URL('../public/textures/pbr/', import.meta.url).pathname;
const SIZE = 1024;
const IDS = [
  'factory_brick', 'corrugated_iron', 'box_profile_metal_sheet', 'painted_plaster_wall', 'dirty_concrete', 'concrete_floor_02',
  'asphalt_02', 'gravel_floor_02', 'forest_ground_04', 'mossy_stone_wall', 'mossy_sandstone', 'gravelly_sand', 'sandstone_blocks_08',
  'sandstone_blocks_05', 'white_sandstone_blocks_02', 'clay_roof_tiles_02', 'cobblestone_pavement', 'terracotta_floor_tiles',
  'interior_tiles', 'metal_plate', 'pavement_02',
  'brick_4', 'wood_planks', 'rusty_metal_02',
];
const LOCAL = { brick_4: 1.35, wood_planks: 1.3, rusty_metal_02: 1.6 };
const HEADERS = { 'User-Agent': 'Mozilla/5.0' };

const get = async (url) => {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
};
const raw = (input, channels) => sharp(input).resize(SIZE, SIZE, { fit: 'fill' }).removeAlpha().toColourspace(channels === 1 ? 'b-w' : 'srgb').raw().toBuffer();
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

async function build(id) {
  const dir = `${OUT}${id}/`;
  mkdirSync(dir, { recursive: true });
  let [diff, nor, rough, ao, metres] = [null, null, null, null, LOCAL[id]];
  if (id in LOCAL) {
    [diff, nor, rough] = ['diff', 'nor', 'rough'].map((m) => readFileSync(`${dir}${m}.webp`));
    if (existsSync(`${dir}ao.webp`)) ao = readFileSync(`${dir}ao.webp`);
  } else {
    const [files, info] = await Promise.all([get(`https://api.polyhaven.com/files/${id}`), get(`https://api.polyhaven.com/info/${id}`)].map(async (r) => (await r).json()));
    metres = Math.round(info.dimensions[0] / 10) / 100;
    const map = async (...names) => {
      const name = names.find((n) => files[n]?.['1k']?.jpg);
      return name ? Buffer.from(await (await get(files[name]['1k'].jpg.url)).arrayBuffer()) : null;
    };
    [diff, nor, rough, ao] = await Promise.all([map('Diffuse', 'diff', 'col_01', 'coll1'), map('nor_gl'), map('Rough', 'rough'), map('AO', 'ao')]);
  }
  const [d, n, r, a] = await Promise.all([raw(diff, 3), raw(nor, 3), raw(rough, 3), ao ? raw(ao, 3) : null]);
  const sum = [0, 0, 0, 0];
  const packed = Buffer.alloc(SIZE * SIZE * 3);
  for (let i = 0; i < SIZE * SIZE * 3; i += 3) {
    const shade = a ? 0.45 + 0.55 * (a[i] / 255) : 1;
    for (let k = 0; k < 3; k++) {
      d[i + k] = Math.round(d[i + k] * shade);
      sum[k] += linear(d[i + k] / 255);
    }
    packed[i] = n[i];
    packed[i + 1] = n[i + 1];
    packed[i + 2] = r[i];
    sum[3] += r[i] / 255;
  }
  const shape = { raw: { width: SIZE, height: SIZE, channels: 3 } };
  if (!(id in LOCAL)) await sharp(d, shape).webp({ quality: 74, effort: 6 }).toFile(`${dir}diff.webp`);
  await sharp(packed, shape).webp({ quality: 78, effort: 6, smartSubsample: true }).toFile(`${dir}nra.webp`);
  const [cr, cg, cb, cw] = sum.map((s) => Number((s / (SIZE * SIZE)).toFixed(3)));
  return `  ${id}: { mean: [${cr}, ${cg}, ${cb}], rough: ${Number(cw.toFixed(2))}, metres: ${metres} },`;
}

const wanted = process.argv.slice(2);
for (const line of await Promise.all((wanted.length ? wanted : IDS).map(build))) console.log(line);
