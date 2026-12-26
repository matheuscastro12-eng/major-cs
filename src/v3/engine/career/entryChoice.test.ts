// A inscrição da semana: quem não mexe joga o de sempre, a troca muda quem está lá e o que rende, e ficar em casa vira treino.
import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek, getEntryEventsForWeek, planFor, SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { advance, atChoice, career, expectHealthy, pass, playWeek, quiet, ranked, setPlayers } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

const active = getActiveTournamentForWeek;
const day = (s: FmCareerState) => F.getDiary(s).day;
const LAST = ranked(-1);
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const save = (s: FmCareerState) => JSON.stringify(s);
const middle = atChoice();
const next = middle.week + 1;
const options = F.weekEntry(middle, next)!.options;
const usual = options[0].event!;
const lower = options.find((o) => o.event?.tier === 3 && o.event.kind === 'LIGA')!.event!;
const choose = (s: FmCareerState, week: number, event: Tournament | null) => F.chooseEntry(s, week, event?.id ?? null);
const rivals = (s: FmCareerState, t: Tournament) => {
  const { field } = F.getCompetitionView(s, F.competitionIdOf(s.season, t))!;
  return field.filter((f) => f.clubId !== s.userClubId);
};
/** Semanas seguidas em que dá para ficar em casa, a partir desta. */
const homeWeeks = (s: FmCareerState, count: number): FmCareerState => {
  let out = s;
  for (let i = 0; i < count; i++) {
    const planned = choose(out, out.week + 1, null);
    expect(planFor(planned, out.week + 1)?.tournamentId).toBeNull();
    out = quiet(advance(planned));
  }
  return out;
};

describe('sem escolha', () => {
  it('o padrão vem marcado, ficar em casa é a última linha, e nada entra no save', () => {
    expect(options[0]).toMatchObject({ usual: true, chosen: true });
    expect(options.at(-1)).toEqual({ event: null, usual: false, chosen: false });
    expect(options.filter((o) => o.chosen)).toHaveLength(1);
    // Do mais forte ao mais fraco.
    expect(options.slice(0, -1).map((o) => o.event!.tier)).toEqual(options.slice(0, -1).map((o) => o.event!.tier).sort());
    expect(choose(middle, next, usual)).toBe(middle);
    expect(middle.plans).toBeUndefined();
  });

  it('trocar e voltar ao padrão deixa o save como o de quem nunca mexeu', () => {
    const swapped = choose(middle, next, lower);
    expect(swapped.plans).toEqual([{ season: middle.season, week: next, tournamentId: lower.id }]);
    expect(F.likelyEvent(swapped, next)?.id).toBe(lower.id);
    expect(save(choose(swapped, next, usual))).toBe(save(middle));
    expect(save(choose(choose(swapped, next, null), next, usual))).toBe(save(middle));
  });

  it('só dá para escolher o que ainda vem e está aberto', () => {
    const shut = SEASON_CALENDAR[next - 1].tournaments.find((t) => !options.some((o) => o.event === t))!;
    for (const [week, id] of [[middle.week, usual.id], [next, shut.id], [next, 'nada'], [27, null], [0, null]] as const) expect(F.chooseEntry(middle, week, id)).toBe(middle);
    const pause = SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.kind === 'PAUSA'))!.week;
    expect(F.weekEntry(middle, pause)).toBeNull();
  });

  it('a previsão não muda o save nem o sorteio que ele vai usar', () => {
    const before = save(middle);
    for (const o of options) if (o.event) F.forecastEvent(middle, o.event, { season: middle.season, week: next });
    expect(save(middle)).toBe(before);
    expect(save(advance(middle))).toBe(save(advance(JSON.parse(before) as FmCareerState)));
  });
});

describe('trocar de evento', () => {
  const swapped = choose(middle, next, lower), there = advance(swapped), stayed = advance(middle);

  it('na segunda o clube está no escolhido, e o save guarda o que o padrão daria', () => {
    expect([active(stayed)?.id, active(there)?.id]).toEqual([usual.id, lower.id]);
    expect(rivals(there, lower)).toHaveLength(F.FORMATS[lower.format!].size - 1);
    expect(planFor(there, next)!.usual).toMatchObject({ tournamentId: usual.id });
  });

  it('evento menor tem inscritos mais fracos, e o resto da semana não muda', () => {
    expect(mean(rivals(there, lower).map((f) => f.points))).toBeLessThan(mean(rivals(stayed, usual).map((f) => f.points)) - 60);
    for (const t of SEASON_CALENDAR[next - 1].tournaments.filter((x) => x.tier === 1 && x.format)) {
      const field = (s: FmCareerState) => F.getCompetitionView(s, F.competitionIdOf(s.season, t))!.field;
      expect(field(there)).toEqual(field(stayed));
    }
  });

  it('a previsão diz a diferença: mais chance de título e rivais mais fracos, por uma taça menor', () => {
    const read = (t: Tournament) => F.forecastEvent(middle, t, { season: middle.season, week: next });
    const [big, small] = [read(usual), read(lower)];
    expect(small.title).toBeGreaterThan(big.title + 0.05);
    expect(mean(small.rivals.map((r) => r.chance))).toBeGreaterThan(mean(big.rivals.map((r) => r.chance)) + 0.05);
    expect(small.titlePrizeK).toBeLessThan(big.titlePrizeK);
    for (const x of [big, small]) {
      expect(x.title + x.early).toBeLessThanOrEqual(1 + 1e-9);
      expect(x.earlyPoints).toBeLessThan(x.titlePoints);
      expect(x.mean.points).toBeGreaterThan(x.earlyPoints);
      expect(x.mean.points).toBeLessThan(x.titlePoints);
      expect([x.series.win > 0, x.series.loss < 0, x.mean.fatigue > 0]).toEqual([true, true, true]);
      // Do mais difícil ao mais fácil.
      expect(x.rivals.map((r) => r.chance)).toEqual(x.rivals.map((r) => r.chance).sort((a, b) => a - b));
    }
    expect(read(lower)).toBe(small);
  });

  it('no fim da campanha a conta sai ao lado do que o padrão daria', () => {
    expect(F.entryResult(there)).toBeNull();
    const done = playWeek(quiet(there), true), run = F.campaignOf(done, F.competitionIdOf(done.season, lower))!, r = F.entryResult(done)!;
    expect(r).toMatchObject({ event: { id: lower.id }, usual: { id: usual.id }, prizeK: run.prizeK, points: run.vrs });
    expect([r.usualPrizeK, r.usualPoints]).toEqual([planFor(done, next)!.usual!.prizeK, planFor(done, next)!.usual!.points]);
    // Continua à vista no calendário depois que a semana passa.
    expect(F.entryResult(advance(done), next)).toEqual(r);
    expect(F.entryResult(playWeek(quiet(stayed), true))).toBeNull();
    expectHealthy(advance(done));
  });

  it('quem joga em cima do nível ouve o aviso, e quem joga muito abaixo também', () => {
    const option = { event: usual, usual: false, chosen: true }, read = F.forecastEvent(middle, usual, { season: middle.season, week: next });
    const says = (title: number, early: number) => F.entryAdvice(middle, option, { ...read, title, early })?.code ?? null;
    expect([says(0.02, 0.7), says(0.6, 0.1), says(0.2, 0.4)]).toEqual(['ABOVE', 'BELOW', null]);
    // Com a vaga de assistente aberta, quem fala é gente do time.
    const alone = F.entryAdvice({ ...middle, staff: [] }, option, { ...read, title: 0.6, early: 0.1 })!;
    expect(F.getUserClub(middle).players.some((p) => p.id === alone.playerId && p.nick === alone.name)).toBe(true);
  });
});

describe('a escolha que não vale mais', () => {
  it('o ranking fechou a porta: volta o padrão, e uma carta conta', () => {
    // O clube amanhece perto do #12: a base não o aceita mais.
    const swapped = choose(middle, next, lower), { vrsPoints } = middle.clubs.find((c) => c.vrsRank === 12)!;
    const risen = { ...swapped, clubs: swapped.clubs.map((c) => (c.id === swapped.userClubId ? { ...c, vrsPoints } : c)) };
    const monday = advance(risen);
    expect(F.getUserClub(monday).vrsRank).toBeLessThan(lower.minVrsRank);
    expect(active(monday)?.id).toBe(getEntryEventsForWeek(monday, next)[0].id);
    expect(monday.plans).toBeUndefined();
    expect(monday.inbox.some((m) => m.subject === `A inscrição no ${lower.name} caiu` && m.week === monday.week)).toBe(true);
  });

  it('convite do Major e playoffs garantidos passam na frente, e a semana nem abre para escolha', () => {
    // Segunda do Krakow, de quem tem outro evento aberto na semana dos playoffs.
    const start = [20, 19, 21, 18, 22].map((place) => quiet(advance(quiet(career(ranked(place)))))).find((s) => active(s)?.name === 'IEM Kraków')!;
    expect(F.weekEntry(start, start.week + 1)!.pending?.id).toBe(active(start)!.id);
    const planned = choose(start, start.week + 1, null), alive = playWeek(planned, true), second = advance(alive);
    expect(F.weekEntry(alive, alive.week + 1)).toBeNull();
    expect(active(second)?.opensAt).toBe(active(start)!.id);
    expect(second.plans).toBeUndefined();
    // Quem cai na primeira semana fica com a escolha.
    const out = advance(playWeek(planned, false));
    expect([active(out), planFor(out, out.week)?.tournamentId]).toEqual([null, null]);
    const major = SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.majorStage === 'CHALLENGERS'))!.week;
    expect(F.weekEntry(start, major)).toBeNull();
  });
});

describe('ficar em casa', () => {
  const start = quiet(career(LAST)), planned = choose(start, start.week + 1, null);

  it('ninguém joga no sábado, e o dia vira um bloco de treino a mais', () => {
    let s = quiet(advance(planned));
    expect([active(s), F.getDayContext(s).fixture]).toEqual([null, null]);
    const played = s.matchHistory.length, week = s.week;
    while (day(s) < F.CLOSING_DAY) s = pass(s);
    expect(F.getDiary(s).weekTraining!.applied).toHaveLength(6);
    expect(F.getDiary(s).log.some((n) => n.code === 'BLOCK_BOOTCAMP' && n.at === F.absDay(s) - 1)).toBe(true);
    expect(planFor(s, week)!.work?.kind).toBe('BOOTCAMP');
    while (s.week === week) s = pass(s);
    expect(s.matchHistory).toHaveLength(played);
    // A virada em lote treina o mesmo sábado.
    expect(planFor(advance(quiet(advance(planned))), week)!.work).toEqual(planFor(s, week)!.work);
    expectHealthy(s);
  });

  it('o sábado em casa chega ao jogo seguinte, e a tela promete o que ele vale', () => {
    const at = quiet(advance(advance(planned)));
    expect(F.getNextFmOpponent(at)).not.toBeNull();
    const without = { ...at, plans: at.plans!.map((x) => ({ ...x, work: undefined })) };
    const prep = (s: FmCareerState) => F.explainFmChance(s)!.parts.PREP;
    expect(prep(at)).toBeGreaterThan(prep(without) + 1);
    const usualRead = F.forecastEvent(start, F.weekEntry(start, start.week + 1)!.options[0].event!, { season: 1, week: start.week + 1 });
    const home = F.forecastHome(start, usualRead);
    expect(home.block.kind).toBe('BOOTCAMP');
    expect(home.lift).toBeGreaterThan(0.01);
    expect(home.lift).toBeLessThan(0.08);
  });

  it('com o time gasto o sábado é de folga', () => {
    const tired = setPlayers(start, () => ({ fatigue: 80 })), usualRead = F.forecastEvent(tired, F.weekEntry(tired, tired.week + 1)!.options[0].event!, { season: 1, week: tired.week + 1 });
    const home = F.forecastHome(tired, usualRead);
    expect(home.block.kind).toBe('DESCANSO');
    expect(home.fatigue).toBeLessThan(0);
    expect(F.entryAdvice(tired, { event: null, usual: false, chosen: true }, null)?.code).toBe('TIRED');
    expect(F.entryAdvice(start, { event: null, usual: false, chosen: true }, null)?.code).toBe('FRESH');
  });

  it('uma vez é livre; virando costume, o conselho cobra o que a tela avisou', () => {
    const letters = (s: FmCareerState) => s.inbox.filter((m) => m.subject === 'De novo sem jogar');
    const one = homeWeeks(start, 1);
    expect([letters(one).length, F.homeToll(start, start.week + 1)]).toEqual([0, { count: 1, loss: 0 }]);
    const toll = F.homeToll(one, one.week + 1);
    expect(toll).toEqual({ count: 2, loss: F.HOME_HABIT.loss });
    const two = homeWeeks(one, 1), plays = quiet(advance(one));
    expect(letters(two)).toHaveLength(1);
    expect(letters(two)[0].body).toContain(`caiu ${toll.loss}`);
    expect(two.board.confidence).toBeLessThan(plays.board.confidence);
    // Fora do prazo a conta recomeça, e a escolha velha sai do save na temporada seguinte.
    const later = quiet(advance(one, F.HOME_HABIT.weeks));
    expect(F.homeToll(later, later.week + 1).loss).toBe(0);
  });
});

describe('para que serve a semana', () => {
  const read = (title: number, points: number) => ({ title, mean: { points } }) as F.EventForecast;
  it('com a taça longe, aponta o evento que mais soma; quando todos tiram ponto, ficar em casa; com taça ao alcance, não diz nada', () => {
    expect(F.bestUse([read(0.09, 4), read(0.13, 9), null])).toBe(1);
    expect(F.bestUse([read(0.09, -6), read(0.13, 0.2), null])).toBe(2);
    expect(F.bestUse([read(0.09, 4), read(0.3, 9), null])).toBeNull();
  });

  it('o caminho curto só aparece quando há mais de um evento, e perto de hoje', () => {
    const ahead = F.nextChoice(middle)!;
    expect(ahead.week).toBeGreaterThan(middle.week);
    expect(ahead.week).toBeLessThanOrEqual(middle.week + 3);
    expect(ahead.count).toBe(F.weekEntry(middle, ahead.week)!.options.filter((o) => o.event).length);
    expect(ahead.count).toBeGreaterThan(1);
    // O topo do ranking joga um evento só na maior parte das semanas.
    const leader = quiet(career(ranked(1))), found = F.nextChoice(leader);
    if (found) expect(found.count).toBeGreaterThan(1);
  });

  it('uma vitória vale hoje o que o motor vai pagar no evento que vem', () => {
    const worth = F.nextStakes(middle)!;
    expect(worth.win).toBeGreaterThan(0);
    expect(worth.loss).toBeLessThan(0);
    const now = F.fixturePoints(middle)!, played = playWeek(middle, false).matchHistory.filter((m) => m.season === middle.season && m.week === middle.week).at(-1)!;
    expect(played.vrsDelta).toBe(now.loss);
  });
});

describe('jogar abaixo do nível', () => {
  const at = (s: FmCareerState, week: number) => F.weekEntry(s, week)!.options.filter((o) => o.event?.tier === 3);
  /** A primeira semana, depois da próxima e ainda no prazo, com evento da base à escolha. */
  const later = [next + 1, next + 2, next + 3].find((week) => F.weekEntry(middle, week)?.options.some((o) => o.event?.tier === 3))!;

  it('marcar um fecha os outros da base por perto, dos dois lados, e desmarcar abre de novo', () => {
    const first = choose(middle, next, lower);
    expect(at(middle, later).some((o) => o.shut)).toBe(false);
    expect(at(first, later).every((o) => o.shut === next)).toBe(true);
    expect(choose(first, later, at(first, later)[0].event)).toBe(first);
    const after = choose(middle, later, at(middle, later)[0].event);
    expect(choose(after, next, lower)).toBe(after);
    expect(at(choose(first, next, usual), later).some((o) => o.shut)).toBe(false);
  });

  it('o padrão, o evento de cima e a semana em casa nunca fecham', () => {
    const first = choose(middle, next, lower);
    for (const o of F.weekEntry(first, later)!.options.filter((x) => x.usual || x.event?.tier !== 3)) expect(o.shut).toBeUndefined();
  });

  it('jogado, ele conta pelas semanas seguintes e depois a porta abre', () => {
    const played = advance(choose(middle, next, lower));
    expect(played.dips).toEqual([F.absWeek(played)]);
    const shut = Array.from({ length: F.DIP_WEEKS }, (_, i) => played.week + 1 + i)
      .flatMap((week) => (F.weekEntry(played, week)?.options ?? []).filter((o) => o.event?.tier === 3 && !o.usual).map((o) => [week, o.shut]));
    expect(shut.length).toBeGreaterThan(0);
    for (const [week, by] of shut) expect(by).toBe(week! - played.week < F.DIP_WEEKS ? played.week : undefined);
  });
});

it('save antigo, sem nenhum campo novo, abre e anda igual', () => {
  const old = JSON.parse(save(quiet(advance(career(LAST), 3)))) as FmCareerState;
  expect(old.plans).toBeUndefined();
  expect(F.weekEntry(F.migrateFmCareer(old), old.week + 1)).not.toBeNull();
  expectHealthy(advance(F.migrateFmCareer(old), 2));
});
