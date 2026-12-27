import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// No Windows (D3D11), ler um mapa de sombra no estágio de vértice derruba o processo de vídeo do Chrome no primeiro desenho:
// a cena 3D não abre e o navegador bloqueia o WebGL da página por uns minutos. No Mac nada disso aparece.
const SHADOW = /sampler(2D|Cube|2DArray)Shadow|texture\w*\(\s*u\w*Shadow\b/;

const sources = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.ts') && !name.includes('.test'))
  .map((name) => ({ name, text: readFileSync(join(import.meta.dirname, name), 'utf8') }));
/** Textos de shader que escrevem a posição do vértice. */
const vertices = sources.flatMap(({ name, text }) => (text.match(/`(?:\\[\s\S]|[^`\\])*`/g) ?? []).filter((s) => s.includes('gl_Position')).map((shader) => ({ name, shader })));

describe('estágio de vértice', () => {
  it('acha os shaders próprios da cena', () => {
    expect(vertices.map((v) => v.name)).toEqual(expect.arrayContaining([join('fx', 'particles.ts'), join('fx', 'debris.ts'), join('fx', 'bodyHit.ts')]));
  });
  it('nenhum lê o mapa de sombra ali: a placa do Windows cai', () => {
    expect(vertices.filter((v) => SHADOW.test(v.shader)).map((v) => v.name)).toEqual([]);
  });
});
