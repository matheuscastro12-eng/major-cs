// O calendário: cada campeonato com o nome da edição dele, no palco certo, e com o id que já mora nos saves.
import { describe, expect, it } from 'vitest';
import ptBR from '../i18n/locales/pt-BR.ts';
import { SEASON_CALENDAR, seriesOf, VENUE_THEMES } from './tournaments.ts';

const all = SEASON_CALENDAR.flatMap(({ week, tournaments }) => tournaments.map((t) => ({ ...t, week }))).filter((t) => t.kind !== 'PAUSA');

describe('nome da edição', () => {
  it('cada nome aparece uma vez na temporada, e a segunda semana tem o da primeira', () => {
    const opening = all.filter((t) => !t.opensAt && t.majorStage !== 'LEGENDS').map((t) => t.name);
    expect(opening.filter((name, i) => opening.indexOf(name) !== i)).toEqual([]);
    const second = all.filter((t) => t.opensAt);
    expect(second.length).toBeGreaterThan(2);
    for (const t of second) expect([t.name, seriesOf(t.id)]).toEqual([all.find((x) => x.id === t.opensAt)!.name, seriesOf(t.opensAt!)]);
  });

  // O save guarda o id do campeonato em jogo e o de cada taça, e ele nasceu do nome de antes das edições. O nome muda, o id não.
  it('o id continua o dos saves em andamento', () => {
    const weeks = (series: string) => all.filter((t) => seriesOf(t.id) === series).map((t) => t.week);
    const saved: Record<string, number[]> = {
      'blast-open-copenhagen': [1, 13],
      'blast-rivals-copenhagen': [4, 22],
      'esl-pro-league-malta': [5, 7, 11, 24],
      'pgl-masters': [6, 14, 23],
      'thunderpick-world-championship': [1, 8, 15, 21],
      'elisa-masters': [4, 11, 17, 24],
      'cct-global-finals': [6, 14, 23],
      'esl-challenger-lan-malta': [3, 12, 20],
      'esl-challenger-lan-copenhagen': [7, 16, 25],
      'closed-qualifier': [2, 5, 9, 13, 18, 22, 26],
      'open-qualifier': [5, 6, 13, 14, 22, 23],
      'cct-south-america': [1, 6, 7, 14, 16, 23, 25],
      'cct-europe': [1, 3, 6, 7, 9, 12, 14, 16, 18, 21, 23, 25],
      'esl-challenger-league-sa': [4, 17, 26],
      'esl-challenger-league-eu': [2, 4, 8, 11, 15, 17, 20, 24],
      'esl-challenger-league-na': [1, 4, 6, 11, 14, 15, 20, 23, 26],
      'esl-challenger-league-ap': [1, 4, 6, 11, 14, 15, 20, 23, 26],
      'cash-cup': [1, 2, 3, 4, 7, 8, 9, 11, 12, 15, 16, 17, 18, 20, 21, 24, 25, 26],
      'gc-se-rie-a': [2, 11, 18],
      'liga-dust2-brasil': [3, 15, 24],
      cbcs: [8, 9, 20],
      fireleague: [12, 21],
    };
    expect(Object.fromEntries(Object.keys(saved).map((series) => [series, weeks(series)]))).toEqual(saved);
    expect(all.filter((t) => t.id !== `w${String(t.week).padStart(2, '0')}-${seriesOf(t.id)}`)).toEqual([]);
  });
});

describe('palco', () => {
  it('final presencial tem arena e torcida, e só o que é online joga no estúdio', () => {
    expect(all.filter((t) => (t.venue === 'bootcamp') === t.lan || t.lan !== t.crowdSize > 0).map((t) => t.name)).toEqual([]);
  });

  it('a frase de cada sede está no catálogo: fora dele, ela sai em português em todo idioma', () => {
    const said = new Set<string>(Object.values(ptBR));
    expect(Object.values(VENUE_THEMES).filter((v) => !said.has(v.atmosphere)).map((v) => v.id)).toEqual([]);
  });
});
