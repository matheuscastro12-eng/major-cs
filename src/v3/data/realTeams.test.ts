import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bo3 from '../../data/bo3-2026.json' with { type: 'json' };
import photos from '../../data/bo3-photos.json' with { type: 'json' };
import driveLocal from './driveLocal.ts';
import liquipediaLocal from './liquipediaLocal.ts';
import { getUtTemplate, UT_CARD_CATALOG } from '../engine/ut/cards.ts';
import { tierForRank } from '../engine/career/shared.ts';
import { FEATURED_SQUADS } from '../engine/ut/featuredBattles.ts';
import { isEventPhoto, playerPhoto } from './playerPhotos.ts';
import { ACADEMY_PROSPECTS_POOL, ageText, FORMER_CLUBS, FORMER_PLAYERS, FREE_AGENTS, getAllRealPlayers, getClubById, isRealPlayer, PLAYER_RATINGS, PLAYER_ROLES, REAL_CLUBS, STAND_INS, VRS_2026_12_07 } from './realTeams.ts';

const repeated = (values: string[]) => values.filter((v, i) => values.indexOf(v) !== i);
const nickOf = (p: { nick: string }) => p.nick.toLowerCase();

describe('elencos reais', () => {
  it('cada jogador do bo3 está em um time só, e todo time tem cinco', () => {
    // O elenco de clube que acabou fica como era, para a carta antiga: quem saiu de lá já aparece no clube novo.
    const gone = new Set(FORMER_CLUBS.map((c) => c.name));
    const players = bo3.filter((t) => !gone.has(t.team)).flatMap((t) => t.players);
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

describe('elencos de 24/12/2026', () => {
  const five = (id: string) => getClubById(id)!.players.filter((p) => p.isStarter).map((p) => p.nick).sort();

  it('as trocas depois do Major estão no jogo, e quem trocou de clube tem uma ficha só', () => {
    expect(five('legacy')).toEqual(['HUASOPEEK', 'arT', 'dumau', 'latto', 'try']);
    expect(five('9z')).toEqual(['dav1deuS', 'dgt', 'ivz', 'luchov', 'max']);
    expect(five('genone')).toContain('Ex3rcice');
    for (const nick of ['HooXi', 'Snax', 'history', 'ksloks', 'Keoz']) expect(FREE_AGENTS.map((p) => p.nick)).toContain(nick);
    for (const id of ['nrg', 'jijiehao', 'alliance']) expect(getClubById(id)!.coach).toBeUndefined();
  });

  it('idade que a ficha pública não traz aparece como estimativa', () => {
    const known = getClubById('legacy')!.players.find((p) => p.nick === 'latto')!;
    expect(ageText(known)).toBe(String(known.age));
    expect(ageText({ age: 22, ageGuess: true })).toBe('~22');
    expect(REAL_CLUBS.slice(0, 30).flatMap((c) => c.players).filter((p) => p.ageGuess && p.isStarter).map((p) => p.nick)).toEqual([]);
  });
});

describe('quem saiu do jogo', () => {
  it('não joga, não está à venda e não sai em pack, mas a carta e o save antigos sabem quem é', () => {
    const now = new Set([...REAL_CLUBS.map((c) => c.id), ...getAllRealPlayers().map((p) => p.id)]);
    expect([...FORMER_CLUBS.map((c) => c.id), ...FORMER_PLAYERS.map((p) => p.id)].filter((id) => now.has(id))).toEqual([]);
    expect(FORMER_CLUBS.filter((c) => getClubById(c.id) !== c)).toEqual([]);
    for (const p of FORMER_PLAYERS) {
      const id = `base-${p.id}`;
      expect(UT_CARD_CATALOG.some((t) => t.templateId === id)).toBe(false);
      expect(getUtTemplate(id)).toMatchObject({ nick: p.nick, overall: p.overall, realClubName: expect.not.stringMatching('undefined') });
      expect(getUtTemplate(`totw-${p.id}`)).toMatchObject({ edition: 'TOTW' });
    }
    expect(getUtTemplate('base-redcanids-ninguem')).toBeUndefined();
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

  it('o ranking começa igual ao oficial da Valve, e a divisão acompanha a posição', () => {
    expect(REAL_CLUBS.slice(0, 7).map((c) => c.id)).toEqual(['mouz', 'furia', 'vitality', 'betboom', 'spirit', 'aurora', 'navi']);
    expect(REAL_CLUBS.map((c) => c.id)).toEqual(Object.entries(VRS_2026_12_07).sort(([, a], [, b]) => a[0] - b[0]).map(([id]) => id));
    expect(REAL_CLUBS.map((c) => c.tier)).toEqual(REAL_CLUBS.map((c) => tierForRank(c.vrsRank)));
    expect(REAL_CLUBS.map((c) => c.vrsRank)).toEqual(REAL_CLUBS.map((_, i) => i + 1));
    // Quem está atrás na lista começa com menos pontos, ou os mesmos quando a Valve também empata.
    for (const [i, c] of REAL_CLUBS.entries()) if (i) expect([c.id, c.vrsPoints <= REAL_CLUBS[i - 1].vrsPoints]).toEqual([c.id, true]);
  });

  it('nenhum titular real é menor de idade, e quem é tem um jovem fictício no lugar', () => {
    expect(starters.filter((p) => p.age < 18).map((p) => p.nick)).toEqual([]);
    const nicks = getAllRealPlayers().map((p) => p.nick);
    for (const nick of ['mazay', 'gtw', 'Rkzinho', 'xeedo', 'qw1nk1']) expect(nicks).not.toContain(nick);
    // Carta de antes da troca continua valendo, já com o jovem fictício.
    for (const [old, now] of Object.entries(STAND_INS)) {
      const { nick, overall } = getAllRealPlayers().find((p) => p.id === now)!;
      expect(getUtTemplate(`base-${old}`)).toMatchObject({ templateId: `base-${old}`, playerId: now, nick, overall });
    }
  });

  it('quem é criação do jogo nunca passa por pessoa de verdade, que sem foto aparece sem rosto', () => {
    const youths = [...REAL_CLUBS.flatMap((c) => c.players.filter((p) => p.academy)), ...ACADEMY_PROSPECTS_POOL].map((p) => p.nick);
    expect(youths.filter(isRealPlayer)).toEqual([]);
    expect(['halvorn', 'taioba', 'sagui7', 'lesavik', 'taiga11', 'bozdag'].filter(isRealPlayer)).toEqual([]);
    expect(['poiii', 'DEV1CE', 'n1ssim', FORMER_PLAYERS[0].nick].filter((nick) => !isRealPlayer(nick))).toEqual([]);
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

  it('a foto da Liquipedia entra quando o bo3 não tem', () => {
    expect(playerPhoto('coldzera')).toBe(liquipediaLocal.coldzera);
  });

  it('só sai foto que está no pacote: endereço antigo do bo3 não vira pedido à rede', () => {
    for (const nick of Object.keys(photos)) expect(playerPhoto(nick) ?? '/players/').toMatch(/^\/players\//);
    expect(playerPhoto('910', [driveLocal['910']])).toBeUndefined();
  });

  it('o recorte guardado pelo nick vale mesmo com endereço morto na lista do bo3', () => {
    for (const nick of ['Ax1Le', 'nafany', 'destiny', 'Tomate']) expect(playerPhoto(nick)).toBe(`/players/bo3-${nick.toLowerCase()}.webp`);
    expect(isEventPhoto(playerPhoto('dev1ce')!)).toBe(true);
  });

  it('o recorte de estúdio do bo3 continua na frente', () => {
    expect(isEventPhoto(playerPhoto('ZywOo')!)).toBe(false);
  });
});
