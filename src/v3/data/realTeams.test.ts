import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bo3 from '../../data/bo3-2026.json' with { type: 'json' };
import photos from '../../data/bo3-photos.json' with { type: 'json' };
import liquipediaLocal from './liquipediaLocal.ts';
import { getUtTemplate } from '../engine/ut/cards.ts';
import { FEATURED_SQUADS } from '../engine/ut/featuredBattles.ts';
import { isEventPhoto, playerPhoto } from './playerPhotos.ts';
import { getAllRealPlayers } from './realTeams.ts';

const repeated = (values: string[]) => values.filter((v, i) => values.indexOf(v) !== i);
const nickOf = (p: { nick: string }) => p.nick.toLowerCase();

describe('elencos reais', () => {
  it('cada jogador do bo3 está em um time só, e todo time tem cinco', () => {
    const players = bo3.flatMap((t) => t.players);
    expect(repeated(players.map((p) => p.id))).toEqual([]);
    expect(repeated(players.map(nickOf))).toEqual([]);
    expect(bo3.filter((t) => t.players.length !== 5).map((t) => t.team)).toEqual([]);
  });

  it('ninguém aparece duas vezes no Mercado (clubes, academias e agentes livres)', () => {
    expect(repeated(getAllRealPlayers().map(nickOf))).toEqual([]);
  });

  it('elenco em destaque do Ultimate não cita quem saiu do clube', () => {
    expect(FEATURED_SQUADS.flatMap((s) => s.templateIds).filter((id) => !getUtTemplate(id))).toEqual([]);
  });
});

describe('fotos dos jogadores', () => {
  it('todo arquivo do mapa da Liquipedia existe', () => {
    expect(Object.values(liquipediaLocal).filter((f) => !existsSync(`public${f}`))).toEqual([]);
  });

  it('o Manager usa a foto local da Liquipedia quando o bo3 não tem', () => {
    for (const ut of [true, false]) expect(playerPhoto('coldzera', ut)).toBe(liquipediaLocal.coldzera);
  });

  it('a foto local vence a URL remota, que só vale no Manager', () => {
    expect(playerPhoto('910', false)).toBe(liquipediaLocal['910']);
    expect(playerPhoto('910', false, [liquipediaLocal['910']])).toBe(photos['910']);
    expect(playerPhoto('910', true, [liquipediaLocal['910']])).toBeUndefined();
  });

  it('o recorte de estúdio do bo3 continua na frente', () => {
    expect(isEventPhoto(playerPhoto('ZywOo', false)!)).toBe(false);
  });
});
