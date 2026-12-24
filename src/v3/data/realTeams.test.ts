import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bo3 from '../../data/bo3-2026.json' with { type: 'json' };
import photos from '../../data/bo3-photos.json' with { type: 'json' };
import liquipediaLocal from './liquipediaLocal.ts';
import { getUtTemplate } from '../engine/ut/cards.ts';
import { FEATURED_SQUADS } from '../engine/ut/featuredBattles.ts';
import { isEventPhoto, playerPhoto } from './playerPhotos.ts';
import { getAllRealPlayers, getClubById, PLAYER_RATINGS, PLAYER_ROLES, REAL_CLUBS } from './realTeams.ts';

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

describe('nota e função por estatística de verdade', () => {
  const who = (id: string) => getAllRealPlayers().find((p) => p.id === id)!;
  const starters = REAL_CLUBS.flatMap((c) => c.players.filter((p) => p.isStarter));

  it('todo titular tem nota gerada pelo script, e cada clube cobre as cinco funções', () => {
    expect(starters.filter((p) => !PLAYER_RATINGS[p.id]).map((p) => p.id)).toEqual([]);
    for (const c of REAL_CLUBS) expect([c.id, c.players.filter((p) => p.isStarter).map((p) => p.role).sort()]).toEqual([c.id, [...PLAYER_ROLES].sort()]);
  });

  it('a AWP está com quem joga de AWP', () => {
    for (const id of ['mibr-nqz', 'legacy-try', 'imperial-saadzin', 'liquid-jorko', 'faze-jboen', 'furia-molodoy', 'vitality-zywoo']) expect([id, who(id).role]).toEqual([id, 'AWP']);
    for (const id of ['mibr-tomaszin', 'mibr-insani', 'legacy-dumau', 'liquid-naf', 'imperial-chelo']) expect([id, who(id).role]).not.toEqual([id, 'AWP']);
  });

  it('quem decide contra a elite vale mais que quem brilhou longe dela', () => {
    const [insani, tomaszin] = [who('mibr-insani'), who('mibr-tomaszin')];
    expect(insani.overall).toBeGreaterThanOrEqual(87);
    expect(insani.overall - tomaszin.overall).toBeGreaterThanOrEqual(10);
    expect(insani.potential).toBe(Math.max(...starters.filter((p) => p.nationality === 'BR').map((p) => p.potential)));
    const best = [...starters].sort((a, b) => b.overall - a.overall).slice(0, 3).map((p) => p.nick).sort();
    expect(best).toEqual(['ZywOo', 'donk', 'm0NESY']);
  });

  it('o ranking começa igual ao mundial, e a divisão acompanha a posição', () => {
    expect(REAL_CLUBS.slice(0, 7).map((c) => c.id)).toEqual(['vitality', 'spirit', 'falcons', 'navi', 'mouz', 'legacy', 'mongolz']);
    expect(REAL_CLUBS.map((c) => c.tier)).toEqual([...Array(15).fill(1), ...Array(12).fill(2), ...Array(13).fill(3)]);
    expect(REAL_CLUBS.map((c) => c.vrsRank)).toEqual(REAL_CLUBS.map((_, i) => i + 1));
  });

  it('o perfil de verdade muda o jeito do jogador, sem mudar a força', () => {
    for (const { d } of Object.values(PLAYER_RATINGS)) if (d) expect(Math.abs(d.reduce((s, v) => s + v, 0))).toBeLessThanOrEqual(3);
    expect(getClubById('mibr')!.players.find((p) => p.nick === 'insani')!.stats.adr).toBeGreaterThan(85);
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
