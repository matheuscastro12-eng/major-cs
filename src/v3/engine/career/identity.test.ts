// O escudo da pessoa e a história da carreira: o que o save guarda, e o que ele não pode mexer.
import { describe, expect, it } from 'vitest';
import { CREST_FIGURES, CREST_SHAPES, crestArt, crestLook } from '../../data/crest';
import type { CrestLook } from '../../data/crest';
import { getClubById } from '../../data/realTeams';
import * as F from './fmCareer';
import { advance, atDesk, career } from './depth/testKit';
import { noteHistory } from './history';
import { migrateFmCareer } from './living';
import type { FmCareerState, FmChapter } from './types';

const look: CrestLook = { shape: 'hexa', part: 'banda', figure: 'galo', tone: 'escuro' };
const dress: F.ClubDress = { primaryColor: '#e04848', secondaryColor: '#101010', accentColor: '#ffffff', crest: look };
const start = atDesk(career('mibr'));
/** Clube criado pela pessoa: é ele que ganha o escudo desenhado. */
const created = F.createFmCareer('custom', { customClub: { name: 'Teste', tag: 'TST', region: 'BR/SA', primaryColor: '#123456', secondaryColor: '#101010' } });

describe('escudo e cores', () => {
  const worn = F.dressClub(created, dress), club = F.getUserClub(worn);
  it('veste só o clube da pessoa, e o arquivo sai', () => {
    expect(club).toMatchObject({ ...dress, logoUrl: undefined });
    expect(worn.clubs.filter((c, i) => c !== created.clubs[i]).map((c) => c.id)).toEqual([created.userClubId]);
    expect(F.toClubInfo(club).crest).toEqual(look);
    expect(crestArt(club)).not.toEqual(crestArt({ ...club, crest: undefined }));
    expect(crestLook(club)).toEqual(look);
  });
  it('não muda jogo nenhum: a semana é a mesma com os dois escudos', () => {
    const facts = (s: FmCareerState) => ({ games: s.matchHistory, points: s.clubs.map((c) => [c.id, c.vrsPoints, c.balanceK]), board: s.board });
    expect(facts(advance(worn))).toEqual(facts(advance(created)));
  });
  it('sobrevive a guardar e abrir', () => {
    const again = F.getUserClub(migrateFmCareer(JSON.parse(JSON.stringify(worn))));
    expect(again.crest).toEqual(look);
    expect(again.logoUrl).toBeUndefined();
  });
  it('volta ao escudo e às cores de sempre', () => {
    const { primaryColor, secondaryColor, accentColor, logoUrl } = getClubById('mibr')!;
    expect(F.getUserClub(F.undressClub(F.dressClub(start, dress)))).toMatchObject({ primaryColor, secondaryColor, accentColor, logoUrl, crest: undefined });
    expect(F.getUserClub(F.undressClub(worn)).crest).toBeUndefined();
  });
  it('toda combinação desenha, e escolha que não existe cai no escudo de sempre', () => {
    for (const shape of CREST_SHAPES) for (const figure of [null, ...CREST_FIGURES]) expect(crestArt({ ...club, crest: { ...look, shape, figure } }).layers.length).toBeGreaterThan(0);
    const odd = { ...club, crest: { ...look, figure: 'nada' } as unknown as CrestLook };
    expect(crestArt(odd)).toEqual(crestArt({ ...club, crest: undefined }));
  });
});

describe('história', () => {
  let s = start;
  for (let i = 0; i < 40 && (s.cupRuns ?? []).filter((r) => r.done && !r.side).length < 2; i++) s = advance(s);
  const done = s.cupRuns!.filter((r) => r.done && !r.side);
  it('todo campeonato fechado vira um capítulo, com o mesmo resultado do balanço', () => {
    expect(done.length).toBeGreaterThanOrEqual(2);
    expect(s.history!.map((c) => c.id)).toEqual(done.map((r) => r.id));
    for (const c of s.history!) {
      const v = F.getCompetitionView(s, c.id)!;
      expect(c.place).toEqual(v.place);
      expect(c.series[0] + c.series[1]).toBe(v.matches.length);
      expect(c.five.length).toBeLessThanOrEqual(5);
    }
  });
  it('não repete, e save de antes ganha os que o balanço ainda tem', () => {
    expect(noteHistory(s)).toBe(s);
    expect(migrateFmCareer({ ...s, history: undefined }).history).toEqual(s.history);
  });
  it('soma títulos, clubes e quem jogou', () => {
    const one: FmChapter = { ...s.history![0], place: [1, 1], series: [3, 0], maps: [6, 1], five: [{ id: 'a', nick: 'a', maps: 4, rating: 1.2, kills: 80 }] };
    const h = F.historyOf({ history: [one, { ...one, id: 'z', clubName: 'Outro', place: [3, 4], series: [1, 1], maps: [2, 3], five: [{ id: 'a', nick: 'a', maps: 1, rating: 0.7, kills: 9 }] }] });
    expect(h).toMatchObject({ titles: 1, finals: 1, series: [4, 1], maps: [8, 4], clubs: ['Outro', one.clubName], best: { nick: 'a', rating: 1.2 } });
    expect(h.veterans).toEqual([{ id: 'a', nick: 'a', cups: 2, titles: 1, maps: 5, rating: 1.1, kills: 89 }]);
  });
});

describe('a logo de quem já existia', () => {
  it('não sai: clube real muda só as cores, e o criado pela pessoa ganha o escudo', () => {
    const real = F.getUserClub(F.dressClub(start, dress));
    expect(real).toMatchObject({ primaryColor: dress.primaryColor, logoUrl: getClubById('mibr')!.logoUrl });
    expect(real.crest).toBeUndefined();
    expect(F.getUserClub(F.dressClub(created, dress))).toMatchObject({ ...dress, logoUrl: undefined });
  });
});
