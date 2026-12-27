import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_CLUBS, REAL_CLUBS, getClubById } from './realTeams';
import { CREST_READS, crestArt, crestContrast, drawnCrests, paintCrest } from './crest';
import type { CrestArt, CrestClub } from './crest';

const bare = ALL_CLUBS.filter((c) => !c.logoUrl);
/** Formato e figura (ou sigla), sem as cores: é o que distingue dois clubes da mesma cor. */
const shapeOf = (art: CrestArt) => [art.shape, art.layers.filter((l) => l.at).map((l) => l.d), art.text?.value].join('|');
const org: CrestClub = { tag: 'ZZT', primaryColor: '#3355ff', secondaryColor: '#0b0e14', accentColor: '#ffffff' };

describe('escudo desenhado', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('todo clube sem arquivo tem o seu, escolhido à mão', () => {
    expect(REAL_CLUBS.filter((c) => !c.logoUrl && !drawnCrests().includes(c.id)).map((c) => c.id)).toEqual([]);
    expect(drawnCrests().filter((id) => !getClubById(id))).toEqual([]);
  });

  it('dois clubes nunca têm o mesmo desenho', () => {
    const seen = new Map<string, string>();
    const twins = bare.flatMap((c) => {
      const key = shapeOf(crestArt(c)), other = seen.get(key);
      seen.set(key, c.id);
      return other ? [[other, c.id]] : [];
    });
    expect(twins).toEqual([]);
  });

  it('a figura e a sigla se leem no campo, e a conta fecha em número', () => {
    for (const c of [...bare, org]) {
      const { shape, layers, text } = crestArt(c);
      expect(JSON.stringify(layers), c.id).not.toMatch(/NaN|Infinity|undefined/);
      const field = shape ? layers[0].fill! : c.secondaryColor;
      // O vinco é na cor do campo: quem precisa se ler é o resto.
      const inks = text ? [text.fill] : layers.filter((l) => l.at).map((l) => l.fill ?? l.line!).filter((color) => color !== field);
      expect(inks.length, c.tag).toBeGreaterThan(0);
      for (const ink of inks) expect(crestContrast(ink, field), c.tag).toBeGreaterThanOrEqual(CREST_READS);
    }
  });

  it('a org fundada pela pessoa mantém o desenho, e cor inválida não derruba a tela', () => {
    expect(crestArt(org)).toEqual(crestArt({ ...org }));
    expect(crestArt(org).text?.value).toBe('ZZT');
    expect(() => crestArt({ tag: '', primaryColor: 'red', secondaryColor: '', accentColor: '#12' })).not.toThrow();
  });

  it('o uniforme pinta as mesmas camadas da tela', () => {
    vi.stubGlobal('Path2D', class { d: string; constructor(d: string) { this.d = d; } });
    const painted: string[] = [], noop = () => {};
    const ctx = { save: noop, restore: noop, translate: noop, scale: noop, clip: noop, fillText: (t: string) => painted.push(t), fill: (p: { d: string }) => painted.push(p.d), stroke: (p: { d: string }) => painted.push(p.d) };
    for (const id of ['saw', 'bbl', 'jogadeterno']) {
      painted.length = 0;
      const club = getClubById(id)!, { layers, text } = crestArt(club);
      paintCrest(ctx as unknown as CanvasRenderingContext2D, club, 64, 0, 108);
      expect(painted).toEqual([...layers.flatMap((l) => [...(l.fill ? [l.d] : []), ...(l.line ? [l.d] : [])]), ...(text ? [text.value] : [])]);
    }
  });
});
