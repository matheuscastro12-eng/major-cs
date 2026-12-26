// Os números do campeonato: a conta fecha com o que foi jogado, e o balanço espera na hora certa.
import { describe, expect, it } from 'vitest';
import { SEASON_CALENDAR } from '../../data/tournaments.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { CUP_RUNS, fileCupWeek, nodeLines } from './cupRun.ts';
import { advance, atEvent, career, lastWithBench, onSunday, playSeries, playWeek, quiet, ranked } from './depth/testKit.ts';

const arrived = atEvent('ESL Pro League') as FmCareerState;
// O caminho até aqui já pode ter deixado outro balanço esperando.
const start = F.cupWaits(arrived) ? F.seeCup(arrived, F.cupWaits(arrived)!) : arrived;
const idOf = (s: FmCareerState) => F.currentCompetitionId(s)!;
/** Joga até o evento acabar, com o mesmo resultado sempre. */
function run(s: FmCareerState, won: boolean): FmCareerState {
  const id = idOf(s);
  let next = s;
  for (let i = 0; i < 8 && !F.cupRunOf(next, id)?.done; i++) {
    if (F.getDayContext(next).fixture && !F.hasPlayedThisWeek(next)) next = playWeek(next, won);
    if (!F.cupRunOf(next, id)?.done) next = quiet(advance(next));
  }
  return next;
}
const id = idOf(start), champion = run(start, true), out = run(start, false);
const mapsIn = (s: FmCareerState, event = id) => F.getCompetitionView(s, event)!.stages.flatMap((x) => x.nodes).filter((n) => n.winnerId && n.slots.every(Boolean))
  .reduce((sum, n) => sum + ((n.bestOf ?? 1) > 1 && n.score ? n.score[0] + n.score[1] : 1), 0);

describe('a conta do campeonato', () => {
  it('campeão ou eliminado, cada mapa do evento soma dez jogadores, uma vez', () => {
    expect(F.getCompetitionView(champion, id)!.status).toBe('CHAMPION');
    expect(F.getCompetitionView(out, id)!.championId).not.toBe(out.userClubId);
    for (const s of [champion, out]) {
      const lines = Object.entries(F.cupRunOf(s, id)!.rows).map(([p, r]) => F.cupLine(p, r));
      expect(lines.reduce((sum, l) => sum + l.maps, 0)).toBe(mapsIn(s) * 10);
    }
  });

  it('o balanço abre assim que há campeão, e nunca antes: na taça e na queda', () => {
    let s = start;
    while (!F.cupRunOf(s, id)?.done) {
      expect(F.cupWaits(s)).toBeNull();
      s = F.hasPlayedThisWeek(s) ? quiet(advance(s)) : playSeries(s, true);
    }
    expect([F.cupWaits(s), s.matchHistory[0].place]).toEqual([id, [1, 1]]);
    // A semana que fecha depois não soma de novo.
    expect(fileCupWeek(s)).toBe(s);
    expect(F.cupRunOf(advance(s), id)!.rows).toEqual(F.cupRunOf(s, id)!.rows);
    // Em qualquer evento, a cada passo: balanço esperando e campeão conhecido andam juntos.
    const major = SEASON_CALENDAR.flatMap((w) => w.tournaments).find((e) => e.kind === 'MAJOR')!.name;
    for (const name of ['IEM', 'BLAST', major, 'ESL Pro League']) {
      let next = atEvent(name);
      const event = idOf(next);
      for (let i = 0; i < 6 && !F.cupRunOf(next, event)?.done; i++) {
        next = F.getDayContext(next).fixture && !F.hasPlayedThisWeek(next) ? playWeek(next, false) : quiet(advance(next));
        const known = F.getCompetitionView(next, event)!.championId;
        expect([name, F.cupWaits(next) === event]).toEqual([name, !!known]);
      }
      expect([name, F.cupRunOf(next, event)!.done]).toEqual([name, true]);
    }
  });

  it('quem leu não recebe de novo, e a página do torneio continua com os números', () => {
    const seen = F.seeCup(out, id);
    expect([F.cupWaits(seen), F.cupRunOf(seen, id)!.done, F.seeCup(seen, id) === seen]).toEqual([null, true, true]);
  });

  it('o melhor do campeonato é de um dos finalistas, e os jogos dos rivais dão sempre os mesmos números', () => {
    for (const s of [champion, out]) {
      const r = F.cupRunOf(s, id)!, v = F.getCompetitionView(s, id)!, final = v.stages.flatMap((x) => x.nodes).find((n) => n.round === 'F')!;
      expect(final.slots).toContain(r.rows[r.mvpId!][1]);
      expect(nodeLines(s, { node: final })).toEqual(nodeLines(s, { node: final }));
    }
  });

  it('o melhor mapa de cada jogador do clube não passa da soma dele', () => {
    const r = F.cupRunOf(champion, id)!;
    const mine = Object.entries(r.rows).filter(([, x]) => x[1] === champion.userClubId);
    expect(Object.keys(r.best).sort()).toEqual(mine.map(([p]) => p).sort());
    for (const [p, row] of mine) expect(r.best[p].rating).toBeGreaterThanOrEqual(F.cupLine(p, row).rating - 0.011);
  });
});

describe('dois campeonatos na mesma semana', () => {
  const linesOf = (s: FmCareerState, event: string) => Object.entries(F.cupRunOf(s, event)!.rows).map(([p, r]) => F.cupLine(p, r));

  it('a copa de domingo fecha a própria conta e não toma o lugar do balanço do sábado', () => {
    const sunday = onSunday(lastWithBench()), main = idOf(sunday), entered = F.playSundayCup(sunday), cup = idOf(entered), over = F.delegateRestOfWeek(entered);
    expect(cup).not.toBe(main);
    for (const s of [sunday, entered, over, advance(over)]) expect(F.cupWaits(s)).toBe(main);
    expect([F.cupRunOf(over, main)!.side, F.cupRunOf(over, cup)!.side, F.cupRunOf(over, cup)!.done]).toEqual([undefined, true, true]);
    // Cada mapa na conta do seu evento, e a virada da semana não soma de novo em nenhum dos dois.
    for (const s of [over, advance(over)]) for (const event of [main, cup]) expect(linesOf(s, event).reduce((sum, l) => sum + l.maps, 0)).toBe(mapsIn(s, event) * 10);
    // Lido o do sábado, a copa não abre sozinha.
    expect(F.cupWaits(F.seeCup(over, main))).toBeNull();
    expect(F.cupWaits(F.seeCup(sunday, main))).toBeNull();
  });

  it('com o evento do sábado ainda aberto, a conta dele segue inteira até a taça', () => {
    // Quem cai na primeira semana de um evento de duas pode jogar a copa antes de ele acabar.
    const sunday = [24, 23, 22, 21, 20, 19, 18, 17].map((place) => onSunday(quiet(advance(quiet(career(ranked(place))), 1)))).find((s) => F.sundayCup(s) && !F.cupRunOf(s, idOf(s))?.done)!;
    const main = idOf(sunday), over = F.delegateRestOfWeek(F.playSundayCup(sunday));
    expect(F.cupWaits(over)).not.toBe(main);
    let next = over;
    for (let i = 0; i < 3 && !F.cupRunOf(next, main)?.done; i++) next = quiet(advance(next));
    const run = F.cupRunOf(next, main)!;
    expect([run.done, linesOf(next, main).reduce((sum, l) => sum + l.maps, 0)]).toEqual([true, mapsIn(next, main) * 10]);
  });
});

describe('o save', () => {
  it('atualizado no meio do evento avisa que faltam jogos; de antes, não abre nada', () => {
    const middle = playSeries(start, true), old = { ...middle };
    delete old.cupRuns;
    expect(F.cupWaits(old)).toBeNull();
    const later = playSeries(old, true);
    expect([F.cupRunOf(later, id)!.partial, F.cupRunOf(playSeries(middle, true), id)!.partial]).toEqual([true, undefined]);
  });

  it('em duas temporadas a conta continua curta: só os dois últimos eventos ficam inteiros', () => {
    let s = quiet(career());
    for (let i = 0; i < 40; i++) {
      s = quiet(advance(s));
      while (F.getDayContext(s).fixture && !F.hasPlayedThisWeek(s)) {
        const next = F.delegateCurrentFixture(s, F.getDayContext(s).fixture!.key);
        if (next === s) break;
        s = next;
      }
    }
    const runs = s.cupRuns!, done = runs.filter((r) => r.done);
    expect(done.length).toBeGreaterThan(4);
    expect(runs.length).toBeLessThanOrEqual(CUP_RUNS);
    expect(done.filter((r) => !r.slim).length).toBeLessThanOrEqual(3);
    for (const r of done) {
      expect(F.getCompetitionView(s, r.id)).not.toBeNull();
      expect(F.leadersOf(r, 'rating').length).toBeGreaterThanOrEqual(10);
      for (const [p, row] of Object.entries(r.rows)) {
        const l = F.cupLine(p, row);
        expect([l.nick, l.rating > 0.2 && l.rating < 2.5, l.hs >= 0 && l.hs <= 100, l.kast <= 100, l.kills > 0]).toEqual([l.nick, true, true, true, true]);
      }
    }
    const kb = JSON.stringify(runs).length / 1024;
    console.log(`cupRuns ${kb.toFixed(0)} KB, ${runs.length} eventos`);
    expect(kb).toBeLessThan(90);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
