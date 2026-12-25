// Vencer um qualificatório abre um evento que o ranking não abriria: a vaga aparece, o evento chega, paga, e quem perde lê o que ficou para trás.
import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek, SEASON_CALENDAR } from '../../data/tournaments.ts';
import { advance, career, expectHealthy, playSeries, playWeek, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

const active = (s: FmCareerState) => getActiveTournamentForWeek(s);
const rankOf = (s: FmCareerState) => F.getUserClub(s).vrsRank;
const mail = (s: FmCareerState, start: string) => s.inbox.find((m) => m.subject.startsWith(start));
/** O clube no meio do caminho de outro: posição trocada, com os pontos juntos. */
const atRank = (s: FmCareerState, vrsRank: number): FmCareerState => {
  const me = F.getUserClub(s), other = s.clubs.find((c) => c.vrsRank === vrsRank)!;
  return {
    ...s, clubs: s.clubs.map((c) => (c.id === me.id ? { ...c, vrsRank, vrsPoints: other.vrsPoints } : c.id === other.id ? { ...c, vrsRank: me.vrsRank, vrsPoints: me.vrsPoints } : c))
      .sort((a, b) => a.vrsRank - b.vrsRank),
  };
};
/** Segunda-feira da primeira semana em que o clube joga aquele qualificatório. */
function atQualifier(id: string, name: string): FmCareerState {
  let s = quiet(career(id));
  for (let i = 0; i < 26 && !active(s)?.name.startsWith(name); i++) s = quiet(advance(s));
  expect(active(s)?.name).toMatch(new RegExp(`^${name} \\d$`));
  return s;
}
/** Segunda-feira da semana em que a vaga vale. */
const atEvent = (s: FmCareerState, { spot }: F.HeldSpot) => advance(s, F.absWeek(spot) - F.absWeek(s));

describe('o título do qualificatório', () => {
  it.each([['liquid', 'Closed Qualifier'], ['virtuspro', 'Closed Qualifier'], ['pain', 'Open Qualifier'], ['galorys', 'Open Qualifier']])('%s vence o %s: a vaga aparece antes, na carta e no calendário, e o evento chega e paga', (id, name) => {
    const s = atQualifier(id, name), from = active(s)!, offer = F.weekQualifier(s)!;
    // Antes do jogo: o evento, a semana e quanto ele paga.
    expect(offer.won).toBeNull();
    expect(offer.prize.event.tier).toBe(from.tier - 1);
    expect(rankOf(s)).toBeGreaterThan(offer.prize.event.maxVrsRank);
    expect(F.entryBar(s, offer.prize.event)).toMatchObject({ why: 'RANK' });
    expect(offer.prize.feeK).toBeGreaterThan(0);
    const champion = playWeek(s, true), [held] = F.heldSpots(champion);
    expect(held.event.id).toBe(offer.prize.event.id);
    expect(F.weekQualifier(champion)!.won).toEqual(held);
    expect(mail(champion, `Vaga garantida: ${held.event.name}`)).toMatchObject({ link: 'CALENDARIO' });
    expect(mail(champion, 'Vaga garantida')!.body).toContain(`O título do ${from.name} valeu a vaga`);
    // Os três leitores do calendário concordam, mesmo que o ranking caia até lá.
    const eve = atEvent(champion, held), sunk = { ...eve, entry: null, clubs: atRank(eve, 38).clubs };
    if (held.spot.season === champion.season) {
      expect(F.entryBar(atRank(champion, 38), held.event)).toBeNull();
      expect(F.likelyEvent(atRank(champion, 38), held.spot.week)?.id).toBe(held.event.id);
    }
    expect(active(eve)?.id).toBe(held.event.id);
    expect(active(sunk)?.id).toBe(held.event.id);
    const cup = F.getCompetitionView(eve, F.competitionIdOf(eve.season, held.event))!;
    expect(cup.field.map((f) => f.clubId)).toContain(id);
    expect(new Set(cup.field.map((f) => f.clubId)).size).toBe(cup.field.length);
    // A cota que a tela prometeu entra na segunda, e a carta lembra de onde a vaga veio.
    expect(eve.finances.ledger.find((l) => l.label === `Cota de participação: ${held.event.name}`)).toMatchObject({ season: eve.season, week: eve.week, amountK: offer.prize.feeK });
    expect(mail(eve, `Chegou a semana do ${held.event.name}`)!.body).toContain(`Entramos pela vaga do ${from.name}, ganha na semana ${s.week}`);
    const out = playWeek(quiet(eve), false);
    expect(out.matchHistory[0].tournamentId).toBe(held.event.id);
    // Vaga usada sai do save.
    const after = advance(out);
    expect(F.heldSpots(after).some((x) => x.event.id === held.event.id)).toBe(false);
    expectHealthy(after);
  });

  it('o prêmio não muda no meio do qualificatório, ainda que o ranking ande', () => {
    const s = atQualifier('virtuspro', 'Closed Qualifier'), offer = F.weekQualifier(s)!.prize;
    expect(F.weekQualifier(atRank(s, 12))!.prize).toEqual(offer);
    const [held] = F.heldSpots(playWeek(atRank(s, 12), true));
    expect(held.event.id).toBe(offer.event.id);
  });

  it('quem já tem a vaga de um evento ganha a do seguinte', () => {
    const s = atQualifier('virtuspro', 'Closed Qualifier'), first = F.weekQualifier(s)!.prize;
    const spot = { clubId: 'virtuspro', season: first.season, week: first.week, tournamentId: first.event.id, from: { tournamentId: 'w01', name: 'Closed Qualifier', season: 1, week: 1, place: 1 as const } };
    const then = F.weekQualifier({ ...s, spots: [spot] })!.prize;
    expect([then.season, then.week]).not.toEqual([first.season, first.week]);
    expect(F.absWeek(then)).toBeGreaterThan(F.absWeek(first));
  });

  it('time do topo, que entra em tudo pelo ranking, disputa o lugar no evento dos oito melhores', () => {
    const s = atQualifier('virtuspro', 'Closed Qualifier'), top = { ...atRank(s, 12), entry: { ...s.entry!, rank: 12 } };
    expect(F.weekQualifier(top)!.prize.event).toMatchObject({ tier: 1, maxVrsRank: 8 });
    // Já entre os oito: garante o primeiro evento, ainda que caia.
    const best = { ...atRank(s, 8), entry: { ...s.entry!, rank: 8 } };
    expect(F.weekQualifier(best)!.prize.event.maxVrsRank).toBeGreaterThan(8);
  });

  it('a vaga ganha na última semana atravessa a virada da temporada', () => {
    // Quem chega à última semana no Closed muda com a temporada: vale o primeiro da lista que estiver lá.
    const eve = ['fnatic', 'liquid', 'imperial'].map((id) => quiet(advance(career(id), SEASON_CALENDAR.length - 1))).find((s) => active(s)?.name.startsWith('Closed Qualifier'));
    const s = playWeek(eve ?? expect.fail('ninguém da lista joga o Closed na última semana'), true), [held] = F.heldSpots(s);
    expect(held.spot.season).toBe(2);
    // A semana do evento depende de quem ganhou: quem já entra na primeira pelo ranking leva a de um maior, mais adiante.
    const next = atEvent(atRank(s, 38), held);
    expect([next.season, next.week, active(next)?.id]).toEqual([2, held.spot.week, held.event.id]);
  });
});

describe('o vice e quem cai antes', () => {
  it('o vice do Open Qualifier entra no próximo Closed Qualifier, que o ranking não abria', () => {
    let s = atQualifier('galorys', 'Open Qualifier');
    const { second } = F.weekQualifier(s)!, from = active(s)!;
    expect(rankOf(s)).toBeGreaterThan(second!.event.maxVrsRank);
    while (F.currentFixtureNode(s)!.node.round !== 'F') s = playSeries(s, true);
    s = playSeries(s, false);
    const [held] = F.heldSpots(s);
    expect(held).toMatchObject({ event: { name: expect.stringMatching(/^Closed Qualifier \d$/) }, spot: { from: { name: from.name, place: 2 } } });
    expect(mail(s, `Vaga garantida: ${held.event.name}`)!.body).toContain('Quem vence ali vai ao');
    expect(active(atEvent(s, held))?.id).toBe(held.event.id);
  });

  it('o vice do Closed Qualifier não leva nada', () => {
    let s = atQualifier('virtuspro', 'Closed Qualifier');
    expect(F.weekQualifier(s)!.second).toBeNull();
    while (F.currentFixtureNode(s)!.node.round !== 'F') s = playSeries(s, true);
    expect(F.heldSpots(playSeries(s, false))).toEqual([]);
  });

  it.each([['virtuspro', 'Closed Qualifier'], ['pain', 'Open Qualifier']])('%s perde o %s: a carta diz quem ficou com a vaga, quanto valia e o caminho que resta, e o rival joga o evento', (id, name) => {
    const s = atQualifier(id, name), { prize } = F.weekQualifier(s)!, out = playWeek(s, false);
    expect(F.heldSpots(out)).toEqual([]);
    const monday = advance(out), lost = F.lostSpot(monday, prize.event.id)!, winner = monday.clubs.find((c) => c.id === lost.spot.clubId)!;
    expect(winner.id).not.toBe(id);
    expect(monday.honours!.find((h) => h.tournamentId === active(s)!.id && h.season === s.season)!.championId).toBe(winner.id);
    const letter = mail(monday, `A vaga no ${prize.event.name} ficou com ${winner.name}`)!;
    expect(letter.body).toContain('de cota');
    expect(letter.body).toMatch(/Pelo ranking (faltam \d+ pontos|de hoje ainda entramos)/);
    const eve = advance(monday, F.absWeek(lost.spot) - F.absWeek(monday));
    // O evento do Tier 1 abre com ou sem o clube; o do Tier 2 só ganha chave quando ele joga.
    if (prize.event.tier === 1) expect(F.getCompetitionView(eve, F.competitionIdOf(eve.season, prize.event))!.field.map((f) => f.clubId)).toContain(winner.id);
    expect(F.lostSpot(advance(eve), prize.event.id)).toBeUndefined();
  });
});

describe('calendário com vagas', () => {
  it.each(['liquid', 'virtuspro', 'pain', 'galorys'])('%s: doze semanas em lote, a previsão da semana é o que o clube joga e nenhuma vaga velha fica no save', (id) => {
    let s = career(id);
    for (let i = 0; i < 12; i++) {
      const t = active(s), [held] = F.heldSpots(s).filter((x) => F.absWeek(x.spot) === F.absWeek(s));
      if (t && !t.opensAt && t.majorStage !== 'LEGENDS') expect(F.likelyEvent(s, s.week)?.id).toBe(t.id);
      // Nada passa na frente da vaga, a não ser um evento de degrau maior.
      if (held && t) expect(t.tier).toBeLessThanOrEqual(held.event.tier);
      expect((s.spots ?? []).every((x) => F.absWeek(x) >= F.absWeek(s))).toBe(true);
      s = advance(s);
    }
    expectHealthy(s);
  });

  it('quem segue vivo volta aos playoffs da segunda semana, ainda que o ranking não abrisse mais a porta', () => {
    const start = advance(career('vitality'), 1), second = advance(playWeek(start, true));
    expect(active(second)?.opensAt).toBe(active(start)!.id);
    expect(active({ ...second, entry: null, clubs: atRank(second, 30).clubs })?.id).toBe(active(second)!.id);
  });
});

describe('save antigo', () => {
  /** Como era gravado antes: sem vagas e sem a posição de entrada. */
  const old = (s: FmCareerState): FmCareerState => {
    const copy = JSON.parse(JSON.stringify(s)) as FmCareerState;
    delete copy.spots;
    if (copy.entry) delete copy.entry.rank;
    return F.migrateFmCareer(copy);
  };
  it('abre no meio do qualificatório, e o título passa a valer a vaga', () => {
    const s = old(atQualifier('virtuspro', 'Closed Qualifier'));
    expect(F.heldSpots(s)).toEqual([]);
    const [held] = F.heldSpots(playWeek(s, true));
    expect(active(atEvent(playWeek(s, true), held))?.id).toBe(held.event.id);
  });
  it('anda três semanas igual e continua inteiro', () => {
    const s = advance(old(career('pain')), 3);
    expect(active(s)?.name).toBe(active(advance(career('pain'), 3))?.name);
    expectHealthy(s);
  });
});
