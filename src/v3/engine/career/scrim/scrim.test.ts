import { describe, expect, it } from 'vitest';
import { getDiary } from '../diary.ts';
import { advance, career, expectHealthy, patch, starters } from '../depth/testKit.ts';
import * as F from '../fmCareer.ts';

const PLAN = { aim: 'BOOK', open: true } as const;
const on = (s: F.FmCareerState, day: number): F.FmCareerState => ({ ...s, diary: { ...getDiary(s), day: day as 0 } });
const trusted = (s: F.FmCareerState) => patch(s, { scrimRoom: { ...F.getRoom(s), trust: 100 } });

/** Semana com um treino marcado pelo grupo, no primeiro dia que alguém topar. */
function booked(s: F.FmCareerState = career(), plan: Partial<F.ScrimSetup> = {}): { state: F.FmCareerState; day: number } {
  let now = trusted(s);
  for (let day = 0; day < 5; day++) {
    now = on(now, day);
    for (const offer of F.openOffers(now, F.ownTier(now))) {
      const taken = F.takeOffer(now, offer.id, offer.maps![0], { ...PLAN, ...plan });
      if (taken.booked) return { state: taken.state, day: offer.on! };
      now = taken.state;
    }
  }
  throw new Error('ninguém topou');
}
/** O caixa do cenário de teste não passa pelo livro: iguala antes de conferir o resto. */
const healthy = (s: F.FmCareerState) => expectHealthy({ ...s, finances: { ...s.finances, balanceK: F.getUserClub(s).balanceK } });
const today = (b: { state: F.FmCareerState; day: number }) => on(b.state, b.day);

/** Um time inventado, com o nível pedido. */
const BASE = starters(career());
const five = (side: string, overall: number): F.ScrimPlayer[] => BASE.map((p, i) => ({ ...p, id: `${side}${i}`, nick: `${side}${i}`, overall }));
const play = (i: number, gap: number, setup: Partial<F.ScrimSetup> = {}) => {
  const input: F.ScrimInput = {
    seed: `prova-${i}`, us: five('u', 80 + gap), them: five('t', 80), setup: { aim: 'BOOK', open: true, hour: 20, ...setup }, attackA: 0.5,
    book: { TR: [{ id: 'a', level: 50, site: 'A' }, { id: 'b', level: 50, site: 'B' }], CT: [{ id: 'c', level: 50, site: null }] },
  };
  return { input, sim: F.simulateScrim(input) };
};

describe('o combinado que deixou de valer', () => {
  it('jogada fora do livro ou jogador fora do time: o treino vira o do livro, na tela e na agenda', () => {
    const { state, day } = booked(), block = F.getWeeklySchedule(state).blocks[day], map = block.mapId!, [id] = F.getMapPlaybook(state, map).plays.TR;
    const five = starters(state), withSetup = (setup: Partial<F.ScrimSetup>) => ({ ...state, depth: { ...state.depth!, schedule: { ...state.depth!.schedule!, blocks: state.depth!.schedule!.blocks.map((b, i) => (i === day ? { ...b, scrim: { ...b.scrim!, ...setup } } : b)) as never } } });
    const planned = withSetup({ aim: 'PLAY', playId: id });
    expect(F.scrimOf(planned, day)!.setup.aim).toBe('PLAY');
    const gone = F.dropPlay(planned, id);
    expect(gone).not.toBe(planned);
    expect(F.scrimOf(gone, day)!.setup).toMatchObject({ aim: 'BOOK' });
    expect(F.scrimOf(gone, day)!.setup.playId).toBeUndefined();
    expect(F.scrimOf(withSetup({ aim: 'PAIR', pair: [five[0].id, 'vendido'] }), day)!.setup.aim).toBe('BOOK');
    expect(F.scrimOf(withSetup({ aim: 'BENCH', bench: { inId: 'vendido', outId: five[0].id } }), day)!.setup.aim).toBe('BOOK');
  });
});

describe('os 24 rounds', () => {
  it('sempre 24, doze de cada lado, e o TAB fecha com o placar', () => {
    const aims: F.ScrimAim[] = ['BOOK', 'PLAY', 'PISTOL', 'RETAKE', 'ECO', 'PAIR', 'BENCH', 'CALLS'];
    for (let i = 0; i < 400; i++) {
      const { sim } = play(i, (i % 41) - 20, { aim: aims[i % 8], playId: 'a', open: i % 3 > 0, ...(i % 2 && { calls: [{ after: 1 + (i % 11), kind: 'REPEAT' as const }, { after: 13 + (i % 10), kind: 'STOP' as const }] }) });
      expect(sim.score[0] + sim.score[1]).toBe(24);
      expect([sim.rounds.length, sim.rounds.filter((r) => r.side === 'CT').length]).toEqual([24, 12]);
      expect(sim.rounds.slice(0, 12).every((r) => r.side === sim.start)).toBe(true);
      const sum = (mine: boolean, of: 'kills' | 'deaths') => sim.lines.filter((l) => l.mine === mine).reduce((n, l) => n + l[of], 0);
      expect([sum(true, 'kills'), sum(false, 'kills')]).toEqual([sum(false, 'deaths'), sum(true, 'deaths')]);
      for (const l of sim.lines) expect(l.deaths <= 24 && l.kast <= 100 && l.hs <= 100 && l.adr < 220).toBe(true);
      for (const r of sim.rounds) {
        expect(new Set(r.kills.map((k) => k.on)).size).toBe(r.kills.length);
        const down = (mine: boolean) => r.kills.filter((k) => k.mine !== mine).length;
        // Quem ganha o round tem alguém de pé; eliminação derruba os cinco.
        expect(down(r.won)).toBeLessThan(5);
        if (r.end === 'ELIM') expect(down(!r.won)).toBe(5);
      }
    }
  });

  it('a mesma semente dá o mesmo treino, e a intervenção só muda o que vem depois', () => {
    for (let i = 0; i < 60; i++) {
      const plain = play(i, 0).sim;
      expect(play(i, 0).sim).toEqual(plain);
      for (const kind of ['STOP', 'REPEAT'] as const) expect(play(i, 0, { calls: [{ after: 9, kind }] }).sim.rounds.slice(0, 9)).toEqual(plain.rounds.slice(0, 9));
    }
  });

  it('o nível pesa, e empate existe', () => {
    const mine = (gap: number) => Array.from({ length: 600 }, (_, i) => play(i, gap).sim.score[0]);
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const [low, even, high] = [mine(-8), mine(0), mine(8)];
    expect(mean(even)).toBeGreaterThan(11.4);
    expect(mean(even)).toBeLessThan(12.6);
    expect(mean(low)).toBeLessThan(mean(even) - 1);
    expect(mean(high)).toBeGreaterThan(mean(even) + 1);
    expect(even.filter((n) => n === 12).length / 600).toBeGreaterThan(0.05);
    expect(even.some((n) => n >= 14) && even.some((n) => n <= 10)).toBe(true);
    if (process.env.SCRIM_TABLE) for (const gap of [-12, -8, -4, 0, 4, 8, 12]) {
      const l = mine(gap);
      const pct = (f: (n: number) => boolean) => `${Math.round((100 * l.filter(f).length) / l.length)}%`;
      console.log(gap, 'média', mean(l).toFixed(1), 'vence', pct((n) => n > 12), 'empata', pct((n) => n === 12), 'perde', pct((n) => n < 12), '13-15', pct((n) => n > 12 && n < 16), '16+', pct((n) => n > 15), 'faixa', Math.min(...l), Math.max(...l));
    }
  });
});

describe('o grupo', () => {
  it('org sem time lê o grupo e só marca treino depois de fechar os cinco', () => {
    const empty = F.createFmCareer('', { dormantOrg: 'skgaming', matchSalt: 't' });
    expect(F.canAsk(empty)).toBe(false);
    expect(F.scrimGroups(empty).flatMap((g) => F.openOffers(empty, g.tier))).toEqual([]);
    expect(F.canAsk(F.completeWithYouths(empty))).toBe(true);
  });

  it('cada clube está em um grupo só, e o de cima fica trancado até uma surpresa', () => {
    const s = career('pain');
    const [up, own, down] = F.scrimGroups(s).slice(-3);
    expect([own.access, down.access]).toEqual(['OWN', 'BELOW']);
    const ids = F.SCRIM_TIERS.flatMap((t) => F.membersNow(s, t));
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of F.SCRIM_TIERS) for (const c of F.groupClubs(s, t)) expect(F.tierOf(c.vrsRank)).toBe(t);
    const low = s.clubs.find((c) => c.vrsRank === 50)!;
    const b = career(low.id);
    const [locked] = F.scrimGroups(b);
    expect(locked).toMatchObject({ tier: 'A', access: 'LOCKED', missing: 14 });
    expect(F.canEnter(b, 'A')).toBe(false);
    expect(F.askScrim(b, 'A', { day: 1, hour: 20, mapId: 'de_nuke', aim: 'BOOK' })).toBe(b);
    const beaten = F.groupClubs(b, 'A')[0];
    const won = { id: 'x', absWeek: 1, opponentId: beaten.id, opponentName: beaten.name, mapId: 'de_nuke' as const, roundsUser: 13, roundsOpponent: 11, report: {} as F.ScrimReport };
    const invited = patch(b, { scrims: [won] });
    expect(F.scrimGroups(invited)[0]).toMatchObject({ access: 'INVITED', invite: { clubId: beaten.id } });
    expect(F.canEnter({ ...invited, week: 1 + F.INVITE_WEEKS }, 'A')).toBe(false);
    expect(up.tier).not.toBe(own.tier);
  });

  it('nenhuma frase com os mesmos fatos volta na temporada, em nenhum grupo', () => {
    const s = career();
    for (const tier of F.SCRIM_TIERS) {
      const seen = new Set<string>();
      let total = 0;
      for (let week = 1; week <= 26; week++) {
        const feed = F.groupFeed({ ...s, week }, tier, 6);
        expect(feed.length).toBeGreaterThan(9);
        for (const m of feed) {
          total++;
          seen.add([m.kind, m.v, m.kind === 'OFFER' || m.kind === 'DEAL' ? m.on : '', m.kind === 'THANKS' ? '' : m.hour, m.maps, m.score].join('|'));
          expect(m.from).not.toBe(m.them);
          expect(m.from).not.toBe(s.userClubId);
        }
      }
      expect(seen.size).toBe(total);
    }
  });

  it('todo dia útil tem oferta no próprio grupo, e o adversário da semana não aceita', () => {
    const s = trusted(career());
    expect(F.openOffers(s, F.ownTier(s)).length).toBeGreaterThan(0);
    const [offer] = F.openOffers(s, F.ownTier(s));
    const rival = { ...s, nextOpponentId: offer.from };
    const refused = F.takeOffer(rival, offer.id, offer.maps![0], PLAN);
    expect(refused.booked).toBe(false);
    expect(F.getRoom(refused.state).talk.at(-1)).toMatchObject({ kind: 'CLOSED', from: offer.from });
    expect(F.openOffers(refused.state, F.ownTier(s)).some((m) => m.id === offer.id)).toBe(false);
  });

  it('um pedido por dia, com resposta de até três clubes', () => {
    const s = career();
    const asked = F.askScrim(s, F.ownTier(s), { day: 2, hour: 20, mapId: 'de_nuke', aim: 'RETAKE' });
    const { talk } = F.getRoom(asked);
    expect(talk[0]).toMatchObject({ kind: 'ASK', from: s.userClubId });
    expect(talk).toHaveLength(4);
    expect(F.canAsk(asked)).toBe(false);
    expect(F.askScrim(asked, F.ownTier(s), { day: 3, hour: 20, mapId: 'de_nuke', aim: 'BOOK' })).toBe(asked);
    healthy(asked);
  });

  it('a reputação e a distância no ranking mudam a chance', () => {
    const s = career('pain');
    const club = F.groupClubs(s, F.ownTier(s))[3];
    const at = (trust: number) => F.yesChance(patch(s, { scrimRoom: { ...F.getRoom(s), trust } }), club, false);
    expect(at(20)).toBeLessThan(at(60));
    expect(at(60)).toBeLessThan(at(100));
  });
});

describe('o treino marcado', () => {
  it('toma o dia, para o relógio nele, fecha com o placar da tela e devolve a agenda', () => {
    const b = booked();
    const s = today(b);
    const date = F.scrimDates(s)[0];
    expect(F.getWeeklySchedule(s).blocks[b.day]).toMatchObject({ kind: 'SCRIM', opponentId: date.clubId });
    expect(F.trainingNeed(s)?.cause).toBe('DATE');
    const live = F.scrimOf(s, b.day)!;
    const done = F.trainToday(s);
    const [r] = F.getDepth(done).scrims;
    expect([r.roundsUser, r.roundsOpponent]).toEqual(live.sim.score);
    expect(r.report!.lines).toEqual(live.sim.lines);
    expect(r.report!.gained!.to).toBeGreaterThan(r.report!.gained!.from);
    expect(F.getRoom(done).talk.at(-1)).toMatchObject({ kind: 'AFTER', from: date.clubId });
    expect(F.trainToday(done)).toBe(done);
    healthy(done);
    const next = advance(done);
    expect(F.getWeeklySchedule(next).blocks[b.day]).toEqual(date.before);
    expect(F.getRoom(next).dates).toEqual([]);
  });

  it('trocar o treino do dia desmarca, custa reputação, e quem preenche a semana sozinho não mexe nele', () => {
    const b = booked();
    expect(F.getWeeklySchedule(F.setTrainingFocus(b.state, 'MIRA')).blocks[b.day].scrim).toBeDefined();
    const swapped = F.setTrainingBlock(today(b), b.day, { kind: 'AIM_DM' });
    expect(F.scrimDates(swapped)).toEqual([]);
    expect(F.getRoom(swapped).trust).toBe(100 + F.TRUST.sameDay);
    const cancelled = F.cancelScrim(b.state, b.day);
    expect(F.getWeeklySchedule(cancelled).blocks[b.day].scrim).toBeUndefined();
    expect(F.getRoom(cancelled).trust).toBeLessThan(100);
    expect(F.isCold(cancelled, F.scrimDates(b.state)[0].clubId)).toBe(true);
  });

  it('nenhum foco ensina ao livro mais que o treino de livro, e esconder ensina menos', () => {
    const s = career();
    const club = F.groupClubs(s, F.ownTier(s)).find((c) => c.id !== s.nextOpponentId)!;
    const [a, c] = starters(s).map((p) => p.id);
    const mapId = 'de_nuke';
    const playId = F.getMapPlaybook(s, mapId).plays.TR[0];
    const run = (more: Partial<F.ScrimSetup>) => F.playAgainst(s, 0, mapId, club, { kind: 'SCRIM', opponentId: club.id, mapId, scrim: { aim: 'BOOK', open: true, hour: 20, ...more } });
    const total = (n: F.FmCareerState) => Object.values(F.getMapPlaybook(n, mapId).mastery).reduce((x, y) => x + y, 0);
    // O número cru: arredondado, dez duplas somam até cinco pontos que não existem.
    const pairs = (n: F.FmCareerState) => Object.values(F.getDepth(n).pairAffinity).reduce((x, y) => x + y, 0);
    const usual = run({});
    // A mesma scrim de sempre, da agenda antiga: é o teto do dia.
    const old = F.playAgainst(s, 0, mapId, club, { kind: 'SCRIM', opponentId: club.id, mapId });
    expect(total(usual)).toBe(total(old));
    for (const more of [{ aim: 'PLAY', playId }, { aim: 'RETAKE' }, { aim: 'ECO' }, { aim: 'PISTOL' }, { aim: 'PAIR', pair: [a, c] }] as Partial<F.ScrimSetup>[]) {
      expect(total(run(more))).toBeLessThan(total(old));
      expect(pairs(run(more))).toBeLessThanOrEqual(pairs(old) + 0.6);
    }
    const hidden = run({ open: false });
    expect(total(hidden)).toBeLessThan(total(usual));
    expect(F.getDepth(hidden).scrims[0].report!.shown).toEqual({});
    expect(F.getDepth(hidden).scrims[0].report!.known[1]).toBeLessThanOrEqual(F.getDepth(usual).scrims[0].report!.known[1]);
  });

  it('o que se mostra pesa contra aquele time, e vai sendo esquecido', () => {
    const b = booked();
    const done = F.trainToday(today(b));
    const [r] = F.getDepth(done).scrims;
    const sum = (n: F.FmCareerState) => Object.values(F.seenInScrims(n, r.opponentId, r.mapId)).reduce((x, y) => x + y, 0);
    expect(sum(done)).toBeGreaterThan(5);
    expect(sum({ ...done, week: done.week + 3 })).toBeLessThan(sum(done) / 3);
    const rival = done.clubs.find((c) => c.id === r.opponentId)!;
    const fresh = (n: F.FmCareerState) => F.playsAgainst(n, rival, r.mapId).filter((p) => r.report!.shown[p.play.id]).reduce((x, p) => x + p.pp, 0);
    expect(fresh(done)).toBeLessThan(fresh(patch(done, { scrims: [] })));
  });

  it('intervir ensina mais e cansa mais, até duas vezes', () => {
    const b = booked();
    const s = today(b);
    const twice = F.callScrim(F.callScrim(s, b.day, { after: 4, kind: 'STOP' }), b.day, { after: 9, kind: 'REPEAT' });
    expect(F.callScrim(twice, b.day, { after: 12, kind: 'STOP' })).toBe(twice);
    const tired = (n: F.FmCareerState) => starters(F.trainToday(n)).reduce((x, p) => x + p.fatigue, 0);
    expect(tired(twice)).toBe(tired(s) + 10);
    const learned = (n: F.FmCareerState) => F.getDepth(F.trainToday(n)).scrims[0].report!.gained!.to;
    expect(learned(twice)).toBeGreaterThan(learned(s));
  });

  it('pistol treinado entra na próxima partida', () => {
    const b = booked(career(), { aim: 'PISTOL' });
    const done = F.trainToday(today(b));
    expect(F.pistolDrillPp(done)).toBeGreaterThan(0);
    expect(F.getDepth(done).scrims[0].report!.gained).toEqual({ from: 0, to: F.pistolDrillPp(done) });
  });

  it('passar adiante o que se viu ensina o próximo rival e fecha a porta', () => {
    const b = booked();
    const done = F.trainToday(today(b));
    const [r] = F.getDepth(done).scrims;
    const shared = F.answerScrim(done, r.id, 'SHARED');
    expect(F.getRoom(shared).trust).toBe(F.getRoom(done).trust + F.TRUST.shared);
    expect(F.isCold(shared, r.opponentId)).toBe(true);
    expect(F.answerScrim(shared, r.id, 'KEPT')).toBe(shared);
  });

  it('save sem grupo segue igual, e uma temporada com grupo continua saudável', () => {
    const s = advance(career(), 5);
    const old = structuredClone(s);
    delete old.depth!.scrimRoom;
    expect(F.scrimGroups(old).length).toBeGreaterThan(1);
    expect({ ...F.getDepth(advance(old)), scrimRoom: null }).toEqual({ ...F.getDepth(advance(s)), scrimRoom: null });
    let next = s;
    for (let i = 0; i < 6; i++) next = advance(F.runWeeklySchedule(booked(next).state));
    healthy(next);
  });
});
