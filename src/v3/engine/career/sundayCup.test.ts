// A copa online de domingo: quem caiu no sábado escolhe entre descansar e jogar, com o time de sempre ou com o banco. Ninguém entra sozinho.
import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek, isCashCup, isSundayCup } from '../../data/tournaments.ts';
import { advance, atEvent, career, expectHealthy, lastWithBench, onSunday, pass, patch, playSeries, playWeek, quiet, ranked, setPlayers, starters } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

const active = getActiveTournamentForWeek;
const day = (s: FmCareerState) => F.getDiary(s).day;
const until = (s: FmCareerState, done: (x: FmCareerState) => boolean): FmCareerState => {
  let next = s;
  for (let i = 0; i < 30 && !done(next); i++) next = pass(next);
  expect(done(next)).toBe(true);
  return next;
};
const saturday = (s: FmCareerState) => until(s, (x) => day(x) === F.MATCH_DAY);
const start = lastWithBench(), ME = start.userClubId, out = onSunday(start), offer = F.sundayCup(out)!;
const delegate = (s: FmCareerState): FmCareerState => {
  const done = F.delegateRestOfWeek(s);
  expect(done).not.toBe(s);
  return done;
};
const week = (s: FmCareerState) => s.matchHistory.filter((m) => m.season === s.season && m.week === s.week);

describe('quem pode entrar', () => {
  it('quem caiu antes da final, no domingo, e só ele', () => {
    expect(isCashCup(offer.event)).toBe(true);
    expect(active(out)!.id).not.toBe(offer.event.id);
    // Antes do jogo, na noite de sábado e na segunda não há convite.
    for (const s of [start, saturday(start), playWeek(saturday(start), false), pass(out)]) expect(F.sundayCup(s)).toBeNull();
    // Campeão e vice já jogaram tudo que o sábado tinha.
    expect(F.sundayCup(onSunday(start, true))).toBeNull();
    let final = saturday(start);
    while (F.currentFixtureNode(final)!.node.round !== 'F') final = playSeries(final, true);
    expect(F.sundayCup(pass(playSeries(final, false)))).toBeNull();
  });

  it('não vale para quem já jogou a própria copa, para quem segue vivo em duas semanas nem para o topo do ranking', () => {
    const cup = F.weekEntry(start, start.week + 1)!.options.find((o) => o.event && isCashCup(o.event))!.event!;
    const inCup = quiet(F.advanceCareerWeek(F.chooseEntry(start, start.week + 1, cup.id)));
    expect(active(inCup)!.id).toBe(cup.id);
    expect(F.sundayCup(onSunday(inCup))).toBeNull();
    const katowice = atEvent('IEM Katowice', 2);
    expect(F.sundayCup(onSunday(katowice, true))).toBeNull();
    const leader = quiet(career(ranked(1)));
    expect(F.sundayCup(onSunday(leader))).toBeNull();
  });

  it('sem resposta o domingo é de descanso, e o relógio não para por causa disso', () => {
    const monday = until(out, (s) => s.week > out.week);
    expect(week({ ...monday, week: out.week })).toHaveLength(week(out).length);
    expect(monday.competitions!.some((c) => c.eventIds.includes(offer.event.id))).toBe(false);
  });
});

describe('jogar a copa', () => {
  const entered = F.playSundayCup(out), done = delegate(entered);

  it('abre o primeiro jogo no próprio domingo, contra gente mais fraca que nós ou perto disso', () => {
    expect([isSundayCup(entered), active(entered)!.id, F.getDayContext(entered).phase]).toEqual([true, offer.event.id, 'MATCH_DAY']);
    expect(F.getAdvanceStops(entered)[0].kind).toBe('FIXTURE');
    const cup = F.getCompetitionView(entered, F.competitionIdOf(entered.season, offer.event))!;
    expect(cup.field.map((f) => f.clubId)).toContain(ME);
    expect(new Set(cup.field.map((f) => f.clubId)).size).toBe(8);
    // A tela prometeu esta mesma chave.
    expect(F.forecastSunday(out, offer.event).rivals.map((r) => r.clubId).sort()).toEqual(cup.field.map((f) => f.clubId).filter((id) => id !== ME).sort());
  });

  it('os dois campeonatos ficam no registro da semana, cada um com o seu dia, e a copa não se repete', () => {
    const [last] = done.matchHistory;
    expect([last.day, last.tournamentId]).toEqual([F.CLOSING_DAY, offer.event.id]);
    expect(week(done).at(-1)!.day).toBe(F.MATCH_DAY);
    expect(F.weekCampaigns(done).map((c) => c.id).sort()).toEqual([F.competitionIdOf(1, active(out)!), F.competitionIdOf(1, offer.event)].sort());
    expect([F.sundayCup(done), F.playSundayCup(done)]).toEqual([null, done]);
    const monday = until(done, (s) => s.week > done.week);
    expect(isSundayCup(monday)).toBe(false);
    expect(monday.honours!.map((h) => h.id)).toEqual(expect.arrayContaining(F.weekCampaigns(done).map((c) => c.id)));
    expectHealthy(monday);
  });

  it('o segundo dia seguido cansa em dobro', () => {
    const one = playSeries(entered, false), [m] = one.matchHistory, maps = m.maps?.length ?? 1;
    const tired = (s: FmCareerState) => starters(s)[0].fatigue;
    expect(tired(one) - tired(entered)).toBe(Math.round(maps * 0.9 * 2));
  });

  it('o mercado fecha até segunda, e o nome marcado hoje não se perde', () => {
    const [name] = F.marketTargets(out).filter((x) => x.club).map((x) => x.player.id);
    expect(F.deskLock(out)).toBeNull();
    const told = patch(out, { deskQueue: [{ playerId: name, toldDay: F.absDay(out) }] }), playing = F.playSundayCup(told);
    expect(F.deskLock(playing)).toMatchObject({ name: offer.event.name });
    expect(F.getDepth(playing).deskQueue).toEqual([{ playerId: name }]);
    const over = delegate(playing);
    expect(F.deskLock(over)).not.toBeNull();
    expect(F.deskLock(until(over, (s) => s.week > over.week))).toBeNull();
  });

  it('contrato que venceria neste domingo ganha a semana', () => {
    // O mês fecha a cada quatro semanas: a primeira do mês seguinte cobra.
    let s = quiet(career(ME));
    while (s.week < 4) s = quiet(F.advanceCareerWeek(s));
    const [who] = starters(s), ending = setPlayers(s, (p) => (p.id === who.id ? { contractMonths: 1 } : {})), last = onSunday(ending);
    const has = (x: FmCareerState) => F.getUserClub(x).players.some((p) => p.id === who.id);
    expect(F.sundayCup(last)).not.toBeNull();
    const played = until(delegate(F.playSundayCup(last)), (x) => x.week > last.week);
    expect(has(played)).toBe(true);
    expect(has(until(played, (x) => x.week > played.week))).toBe(false);
  });
});

describe('com o banco em campo', () => {
  const { subs } = offer, [{ in: reserve, out: rested }] = subs;
  const entered = F.playSundayCup(out, true), done = delegate(entered);
  const starts = (s: FmCareerState, id: string) => F.getUserClub(s).players.find((p) => p.id === id)!.isStarter;

  it('o reserva entra no lugar do mais cansado da função, joga, e o titular volta no fim', () => {
    expect([starts(out, reserve.id), starts(out, rested.id)]).toEqual([false, true]);
    expect([starts(entered, reserve.id), starts(entered, rested.id), starters(entered).length]).toEqual([true, false, 5]);
    expect([starts(done, reserve.id), starts(done, rested.id), starters(done).length]).toEqual([false, true, 5]);
    // Quem descansou não cansou.
    const fatigue = (s: FmCareerState, id: string) => F.getUserClub(s).players.find((p) => p.id === id)!.fatigue;
    expect(fatigue(done, rested.id)).toBe(fatigue(out, rested.id));
    expect(fatigue(done, reserve.id)).toBeGreaterThan(fatigue(out, reserve.id));
  });

  it('a semana conta para ele como de titular: a chance de subir é a que a tela mostrou', () => {
    const young = setPlayers(out, (p) => (p.id === reserve.id ? { age: 19, overall: 60, potential: 80 } : {}));
    const odds = (s: FmCareerState) => F.growthOdds(s, F.getUserClub(s).players.find((p) => p.id === reserve.id)!, F.weekBlocks(s).map((d) => d.block)).chance;
    const promised = odds(F.fielded(young, F.sundayCup(young)!)), after = delegate(F.playSundayCup(young, true));
    expect(starts(after, reserve.id)).toBe(false);
    expect(odds(after)).toBeCloseTo(promised, 9);
    expect(odds(after)).toBeGreaterThan(odds(young) * 1.2);
  });

  it('se o técnico mexer na escalação no meio da copa, ela fica como ele deixou', () => {
    const other = starters(entered).find((p) => p.id !== reserve.id)!;
    const moved = setPlayers(entered, (p) => (p.id === other.id ? { isStarter: false } : p.id === rested.id ? { isStarter: true } : {}));
    const after = delegate(moved);
    expect([starts(after, reserve.id), starts(after, rested.id), starts(after, other.id)]).toEqual([true, true, false]);
  });

  it('clube sem reserva joga com os titulares ou descansa', () => {
    const alone = { ...out, clubs: out.clubs.map((c) => (c.id === out.userClubId ? { ...c, players: c.players.filter((p) => p.isStarter) } : c)) };
    expect(F.sundayCup(alone)!.subs).toEqual([]);
    expect(F.playSundayCup(alone, true)).toBe(alone);
    expect(isSundayCup(F.playSundayCup(alone))).toBe(true);
  });
});

it('a vaga do qualificatório de sábado segue com quem a ganhou, ainda que o clube jogue no domingo', () => {
  // Na semana 2 o qualificatório fechado é de quem ficou fora do Katowice, e há copa online.
  const at = [30, 28, 32, 27, 34].map((place) => quiet(advance(quiet(career(ranked(place)))))).find((s) => active(s)?.name.startsWith('Closed Qualifier'))!;
  const lost = onSunday(at), cup = F.sundayCup(lost);
  expect(cup).not.toBeNull();
  const from = active(lost)!, { prize } = F.weekQualifier(lost)!, played = delegate(F.playSundayCup(lost));
  expect(F.weekQualifier(played)!.prize).toEqual(prize);
  const monday = until(played, (s) => s.week > played.week || s.season > played.season), seat = F.lostSpot(monday, prize.event.id)!;
  expect(seat.spot.from.tournamentId).toBe(from.id);
  expect(seat.spot.clubId).not.toBe(lost.userClubId);
});

it('guardar no meio da copa e abrir de novo não muda nada', () => {
  const entered = F.playSundayCup(out, true), again = F.migrateFmCareer(JSON.parse(JSON.stringify(entered)) as FmCareerState);
  const plain = (s: FmCareerState) => JSON.parse(JSON.stringify(s)) as unknown;
  expect(plain(delegate(again))).toEqual(plain(delegate(entered)));
});
