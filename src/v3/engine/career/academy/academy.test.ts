import { describe, expect, it } from 'vitest';
import { academyInfo, isRealProspect, kidAt } from '../../../data/academies.ts';
import facts from '../../../data/academies.json';
import { ACADEMY_POOL_CLUB_ID, getAllRealPlayers, REAL_CLUBS } from '../../../data/realTeams.ts';
import { advance, atDesk, career, expectHealthy, quiet, ranked } from '../depth/testKit.ts';
import { DORMANT_ORGS } from '../../../data/dormantOrgs.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../types.ts';
import { askForChance } from './trade.ts';
import { pairsOf } from './world.ts';

const kids = (s: FmCareerState) => F.atAcademy(s);
/** O que vale em qualquer semana, com ou sem alguém mexendo. */
function expectAcademies(s: FmCareerState) {
  expectHealthy(s);
  expect(kids(s).length).toBeGreaterThanOrEqual(5);
  expect(new Set(F.academyFive(s).map((p) => p.id)).size).toBe(5);
  const world = F.academyWorld(s), everyone = new Set([...s.clubs.flatMap((c) => c.players), ...s.freeAgents, ...s.academy].map((p) => p.id));
  const rivals = s.clubs.filter((c) => c.id !== s.userClubId).flatMap((c) => F.rivalFive(world, c, F.absWeek(s)));
  expect(rivals.filter((p) => everyone.has(p.id)).map((p) => p.id)).toEqual([]);
  expect(rivals.every((p) => p.overall <= p.potential)).toBe(true);
  expect(world.groups.flatMap((g) => g.rows.map((r) => r[0])).sort()).toEqual(s.clubs.map((c) => c.id).sort());
}
/** Uma semana com tempo investido: foco, dois no treino do principal, mapa e conversas. */
function invest(s: FmCareerState): FmCareerState {
  let n = s;
  const best = [...kids(n)].filter((p) => p.overall < p.potential).sort((a, b) => b.potential - b.overall - a.potential + a.overall);
  n = F.setAcademyFocus(n, 'MIRA');
  for (const p of best.slice(0, 2)) if (!F.isGuest(n, p.id)) n = F.toggleGuest(n, p.id);
  for (const p of best) n = F.talkToKid(n, p.id);
  return n;
}

describe('os academies do circuito', () => {
  it('dá a cada um dos 160 clubes um academy com nome, técnico e cinco jogadores', () => {
    expect(REAL_CLUBS).toHaveLength(160);
    const pros = new Set([...getAllRealPlayers()].map((p) => p.nick.toLowerCase())), nicks = new Set<string>();
    for (const club of REAL_CLUBS) {
      const info = academyInfo(club), five = Array.from({ length: 5 }, (_, i) => kidAt(club, i));
      expect([club.id, !!info.name, !!info.coach]).toEqual([club.id, true, true]);
      expect(new Set(five.map((p) => p.role)).size).toBeGreaterThanOrEqual(3);
      for (const p of five) {
        expect([p.nick, pros.has(p.nick.toLowerCase())]).toEqual([p.nick, false]);
        nicks.add(p.nick.toLowerCase());
        // Nome de verdade só para quem é maior de idade confirmado.
        if (p.name) expect([p.nick, isRealProspect(p.nick), p.age >= 18]).toEqual([p.nick, true, true]);
      }
    }
    expect(nicks.size).toBeGreaterThan(780);
    expect(Object.values(facts).filter((f) => 'real' in f && f.real)).toHaveLength(19);
  });

  it('faz todo mundo jogar com todo mundo, uma vez por rodada', () => {
    for (const size of [4, 7, 8, 9, 10]) {
      const rows = Array.from({ length: size }, (_, i): F.AcademyRow => [`c${i}`, 0, 0, 0]), met = new Set<string>();
      for (let round = 0; round < (size % 2 ? size : size - 1); round++) {
        const pairs = pairsOf(rows, round);
        expect(new Set(pairs.flat()).size).toBe(pairs.length * 2);
        for (const p of pairs) met.add([...p].sort().join());
      }
      expect(met.size).toBe((size * (size - 1)) / 2);
    }
  });
});

describe('sem ninguém mexer', () => {
  it.each([['forte', 1], ['do meio', 60], ['fraco', -1]] as const)('três temporadas de um clube %s, sem travar', (_, place) => {
    let s = quiet(career(ranked(place)));
    for (let i = 0; i < 78 && !s.fired; i++) {
      s = advance(s);
      if (i % 6 === 0 || s.week <= 2) expectAcademies(s);
    }
    expectAcademies(s);
    expect(F.academyWorld(s).titles.length).toBeGreaterThan(10);
    expect(F.academyWorld(s).stars.length).toBeGreaterThan(0);
  }, 240_000);

  it('é igual com a mesma semente', () => {
    const run = () => advance(career(ranked(12)), 8).academies;
    expect(run()).toEqual(run());
  });
});

describe('investir tempo', () => {
  it.each([['forte', 1], ['do meio', 60], ['fraco', -1]] as const)('acelera e cobra no clube %s', (_, place) => {
    const s = career(ranked(place)), [p] = [...kids(s)].sort((a, b) => b.potential - b.overall - a.potential + a.overall);
    const on = invest(s), { alone, now } = F.kidOdds(on, p);
    expect(F.kidOdds(s, p).now).toBeLessThan(alone * 1.35);
    expect(now).toBeGreaterThan(alone * 1.8);
    expect(F.hoursLeft(on)).toBe(0);
    const tired = (x: FmCareerState) => F.getUserClub(x).players.filter((m) => m.isStarter).reduce((n, m) => n + m.fatigue, 0);
    expect(tired(F.growKids(on))).toBeGreaterThan(tired(on));
  });

  it('não passa das horas da semana, e a escolha vence sozinha', () => {
    let s = career(ranked(20));
    for (const p of kids(s)) s = F.talkToKid(s, p.id);
    expect(F.hoursLeft(s)).toBe(0);
    const [p] = kids(s);
    expect(F.toggleGuest(s, p.id)).toBe(s);
    expect(F.setAcademyFocus(s, 'MIRA')).toBe(s);
    const next = F.setAcademyFocus(advance(s), 'MIRA');
    expect(F.hoursUsed(next)).toBe(1);
    expect(F.hoursUsed(advance(next, F.CARE_WEEKS))).toBe(0);
  });

  it('escala quem a pessoa quer e devolve a escolha ao técnico', () => {
    const base = career(ranked(20)), s = base.academy.length > 5 ? base : { ...base, academy: [...base.academy, { ...base.academy[0], id: 'sexto', nick: 'sexto', overall: 50 }] };
    const five = F.academyFive(s), out = kids(s).find((p) => !five.includes(p))!;
    const on = F.giveMinutes(s, out.id);
    expect(F.academyFive(on).map((p) => p.id)).toContain(out.id);
    expect(F.academyFive(F.letCoachPick(on)).map((p) => p.id).sort()).toEqual(five.map((p) => p.id).sort());
  });
});

describe('os negócios', () => {
  it('compra um garoto de outro academy, com o dinheiro certo dos dois lados', () => {
    const s = atDesk(career(ranked(10)));
    const target = F.academyTargets(s).find((x) => !F.bidBlocker(s, x.kid.id, x.askK))!;
    const wish = F.wishOf(target.kid), low = F.bidForKid(s, target.kid.id, Math.round(F.priceWith(target, wish) * 0.8), wish);
    expect(low.reply).toBe('CONTRA');
    expect(low.state.academy).toEqual(s.academy);
    const priceK = F.priceWith(target, wish), done = F.bidForKid(low.state, target.kid.id, priceK, wish);
    expect(done.reply).toBe('SIM');
    expect(F.getUserClub(done.state).balanceK).toBe(F.getUserClub(s).balanceK - priceK);
    expect(done.state.clubs.find((c) => c.id === target.club.id)!.balanceK).toBe(target.club.balanceK + priceK);
    expect(done.state.academy.some((p) => p.id === target.kid.id)).toBe(true);
    expect(F.bidForKid(done.state, target.kid.id, priceK, wish).reply).toBeNull();
    expectAcademies(done.state);
  });

  it('para de atender depois de três propostas baixas', () => {
    let s = atDesk(career(ranked(10)));
    const target = F.academyTargets(s).find((x) => !F.bidBlocker(s, x.kid.id, x.askK))!;
    for (let i = 0; i < 3; i++) s = F.bidForKid(s, target.kid.id, 1).state;
    expect(F.bidBlocker(s, target.kid.id)).toBe('TIRED');
  });

  it('vende para o principal de outro clube, e ele vira rival', () => {
    let s = atDesk(career(ranked(40))), [p] = kids(s);
    s = F.toggleListed(s, p.id);
    for (let i = 0; i < 60 && !F.academyDesk(s).offers.some((o) => !o.weeks && !F.offerBlocker(s, o.id)); i++) s = advance(s);
    const offer = F.academyDesk(s).offers.find((o) => !o.weeks && !F.offerBlocker(s, o.id))!;
    expect(offer).toBeDefined();
    p = s.academy.find((x) => x.id === offer.playerId)!;
    const before = F.getUserClub(s).balanceK, done = F.acceptKidOffer(s, offer.id);
    expect(done.clubs.find((c) => c.id === offer.buyerId)!.players.some((x) => x.id === p.id)).toBe(true);
    expect(done.academy.some((x) => x.id === p.id)).toBe(false);
    expect(F.getUserClub(done).balanceK).toBeLessThanOrEqual(before + offer.priceK);
    expect(F.getUserClub(done).balanceK).toBeGreaterThan(before);
    expect(done.inbox.some((m) => !m.answered && m.choices.some((c) => c.scout?.do === 'ACADEMY' && c.scout.id === offer.id))).toBe(false);
    expectAcademies(done);
    const met = F.openAcademyWeek({ ...done, nextOpponentId: offer.buyerId });
    expect(met.immersion.phone).not.toEqual(done.immersion.phone);
    expect(F.openAcademyWeek(met)).toBe(met);
  }, 60_000);

  it('promove, devolve e conta a estreia uma vez só', () => {
    const s = atDesk(career(ranked(-3))), p = [...kids(s)].sort((a, b) => b.overall - a.overall)[0];
    const up = F.promoteAcademyProspect(s, p.id);
    expect(F.academyDesk(up).grads[p.id]).toBeDefined();
    expectAcademies(up);
    const back = F.sendToAcademy(up, p.id);
    expect(back.academy.find((x) => x.id === p.id)!.clubId).toBe(ACADEMY_POOL_CLUB_ID);
    expect(F.academyDesk(back).grads[p.id]).toBeUndefined();
    expectAcademies(back);
    const on = { ...up, lastMatchAbsWeek: F.absWeek(up), clubs: up.clubs.map((c) => (c.id !== up.userClubId ? c : { ...c, players: c.players.map((x, _, all) => ({ ...x, isStarter: x.id === p.id || (x.isStarter && x.id !== all.find((y) => y.isStarter)!.id) })) })) };
    const told = F.closeAcademyWeek(on);
    expect(F.academyDesk(told).grads[p.id].debut).toBe(F.absWeek(up));
    expect(told.news.filter((n) => n.title.startsWith(`${p.nick} estreia`))).toHaveLength(1);
    expect(F.closeAcademyWeek(told).news.filter((n) => n.title.startsWith(`${p.nick} estreia`))).toHaveLength(1);
  });

  it('quem está pronto pede uma chance, e a resposta mexe com ele', () => {
    const s0 = career(ranked(-3)), s = { ...s0, week: 8, academy: s0.academy.map((p, i) => ({ ...p, age: 21, overall: i ? 50 : 75, potential: 90 })) }, [p] = s.academy, asked = askForChance(s), mail = asked.inbox.find((m) => m.link === 'ACADEMY')!;
    expect(mail.senderName).toBe(p.nick);
    const wait = F.answerInboxMessage(asked, mail.id, 'esperar');
    expect(wait.academy[0].morale).toBeLessThan(p.morale);
  });
});

describe('save e troca de clube', () => {
  it('a base que o save já tinha vira o academy', () => {
    const fresh = F.createFmCareer(ranked(5)), old: FmCareerState = { ...fresh, academy: [{ ...fresh.academy[0], id: 'da-base', nick: 'dabase' }] };
    delete old.academies;
    const open = F.openAcademies(old);
    expect(open.academy[0].id).toBe('da-base');
    expectAcademies(open);
    expect(F.openAcademies(open)).toBe(open);
  });

  it('quem troca de clube deixa os garotos no academy antigo e encontra outro time', () => {
    const s = advance(career(ranked(-5)), 6), fired = { ...s, academy: s.academy };
    const left = F.leaveAcademies(fired);
    expect(left.world!.desk).toBeUndefined();
    const old = F.rivalFive(left.world!, F.getUserClub(s), F.absWeek(s)).map((p) => p.id);
    for (const p of s.academy.filter((x) => x.id.startsWith(`ac-${s.userClubId}-`))) expect(old).toContain(p.id);
    const other = s.clubs.find((c) => c.id !== s.userClubId)!.id;
    const there = F.openAcademies({ ...s, userClubId: other, academy: [], academies: left.world });
    expect(F.academyDesk(there).clubId).toBe(other);
    expect(F.atAcademy(there)).toHaveLength(5);
  });

  it('pesa pouco no save', () => {
    const s = advance(career(ranked(1)), 30);
    expect(JSON.stringify(s.academies).length).toBeLessThan(60_000);
  });
});

describe('org que volta sem time', () => {
  it.each(DORMANT_ORGS.map((o) => o.id))('%s tem academy desde o primeiro dia, e ninguém aparece duas vezes', (dormantOrg) => {
    let s = F.openAcademies(F.createFmCareer('', { dormantOrg, matchSalt: 't' }));
    expect(F.academyFive(s)).toHaveLength(5);
    expect(F.groupOf(s.academies!, s.userClubId)).toBeDefined();
    s = F.completeWithYouths(s);
    const ids = [...s.clubs.flatMap((c) => c.players), ...s.freeAgents, ...s.academy].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('quem sobe do academy conta como um dos cinco', () => {
    const s = F.openAcademies(F.createFmCareer('', { dormantOrg: DORMANT_ORGS[0].id, matchSalt: 't' }));
    const up = F.promoteAcademyProspect(s, F.academyFive(s)[0].id);
    expect(up.rebuild!.signed).toHaveLength(1);
    expect(F.atAcademy(up).length).toBeGreaterThanOrEqual(5);
  });
});
