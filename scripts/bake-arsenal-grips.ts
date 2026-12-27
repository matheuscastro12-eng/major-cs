// Fecha os dedos em volta de cada arma e grava as poses em arsenal/poses.ts.
// Uso: node scripts/bake-arsenal-grips.ts   (rode depois de mudar um desenho ou uma pegada)
import { writeFile } from 'node:fs/promises';
import { ARSENAL } from '../src/v3/engine/render3d/arsenal/draws.ts';
import { closeHand, GRIPS } from '../src/v3/engine/render3d/arsenal/grips.ts';
import type { Grips } from '../src/v3/engine/render3d/arsenal/grips.ts';
import type { HandPose } from '../src/v3/engine/render3d/arsenal/hand.ts';
import { Kit } from '../src/v3/engine/render3d/arsenal/kit.ts';
import type { Slot } from '../src/v3/engine/render3d/arsenal/kit.ts';

function triangles(id: keyof typeof ARSENAL, slots?: Slot[]): Float32Array {
  const kit = new Kit(true);
  ARSENAL[id](kit);
  const out: number[] = [];
  for (const { slot, geometry } of kit.build()) {
    if (slots && !slots.includes(slot)) continue;
    const p = geometry.getAttribute('position');
    const index = geometry.index!;
    for (let i = 0; i < index.count; i++) { const v = index.getX(i); out.push(p.getX(v) * 100, p.getY(v) * 100, p.getZ(v) * 100); }
  }
  return new Float32Array(out);
}

const round = (n: number) => Math.round(n * 100) / 100;
const lines: string[] = [];
for (const [id, grips] of Object.entries(GRIPS) as [keyof typeof GRIPS, Grips][]) {
  const all = triangles(id);
  const poses: string[] = [];
  for (const [name, hold] of Object.entries(grips) as [keyof Grips, NonNullable<Grips[keyof Grips]>][]) {
    // No carregador, a mão só conhece o carregador; o resto da arma vai embora quando ele sai.
    const mesh = name === 'mag' ? triangles(id, ['mag']) : all;
    const left = name !== 'right' && !(name === 'charge' && (id === 'AWP' || id === 'SSG 08'));
    const pose: HandPose = closeHand(mesh, hold, left);
    poses.push(`    ${name}: { fingers: [${pose.fingers.map((f) => `[${f.map(round).join(', ')}]`).join(', ')}], thumb: [${pose.thumb.map(round).join(', ')}] },`);
  }
  lines.push(`  '${id}': {\n${poses.join('\n')}\n  },`);
}
await writeFile(new URL('../src/v3/engine/render3d/arsenal/poses.ts', import.meta.url), `// Gerado por scripts/bake-arsenal-grips.ts. Não edite: mude a pegada em grips.ts e rode o script.
import type { Grips } from './grips.ts';
import type { HandPose } from './hand.ts';

export const POSES: Record<string, Partial<Record<keyof Grips, HandPose>>> = {
${lines.join('\n')}
};
`);
console.log(`${lines.length} armas`);
