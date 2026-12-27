// A sede: quem nunca se muda joga o mesmo jogo, quem se muda paga o que a tela disse, e ir e voltar nunca dá lucro.
import { describe, expect, it } from 'vitest';
import { getEntryEventsForWeek, homeRegion, SEASON_CALENDAR } from '../../../data/tournaments.ts';
import { advance, atDesk, career, rich, setPlayers } from '../depth/testKit.ts';
import * as F from '../fmCareer.ts';
import type { BasePlace, FmCareerState } from '../fmCareer.ts';
import { missionPlan } from '../market.ts';
import { trainingEdge } from './rules.ts';

const club = F.getUserClub;
const untilHome = (s: FmCareerState): FmCareerState => {
  let next = s;
  for (let i = 0; i < 12 && F.baseOf(next).move; i++) next = advance(next);
  return next;
};
const go = (s: FmCareerState, place: BasePlace) => untilHome(F.requestMove(s, place));
const start = atDesk(career('mibr'));
const signed = F.requestMove(start, 'cologne');
const there = untilHome(signed);

describe('assinar', () => {
  it('cobra o preço da tela agora e não muda mais nada até a chegada', () => {
    const plan = F.movePlan(start, 'cologne');
    expect(plan.block).toBeNull();
    expect(club(start).balanceK - club(signed).balanceK).toBe(plan.costK);
    expect(signed.finances.ledger[0]).toMatchObject({ category: 'SEDE', amountK: -plan.costK });
    expect(homeRegion(signed)).toBe('BR/SA');
    expect(F.rentK(signed)).toBe(0);
    expect(F.baseOf(signed).move).toMatchObject({ city: 'cologne', arrives: F.absWeek(start) + plan.weeks });
  });
  it('a América do Norte demora mais que a Europa', () => {
    const weeks = (p: BasePlace) => F.movePlan(start, p).weeks;
    expect(weeks('austin')).toBeGreaterThan(Math.max(weeks('malta'), weeks('cologne'), weeks('budapest')));
  });
  it('não assina duas vezes, sem dinheiro, com o clube em campo nem para dentro da própria região', () => {
    expect(F.moveBlock(signed, 'malta')?.why).toBe('VIAGEM');
    expect(F.requestMove(signed, 'malta')).toBe(signed);
    const poor = rich(start, 10);
    expect(F.moveBlock(poor, 'malta')).toMatchObject({ why: 'CAIXA', missingK: F.moveCostK(poor, 'malta') - 10 });
    expect(F.requestMove(poor, 'malta')).toBe(poor);
    expect(F.requestMove(start, 'rio')).toBe(start);
    let busy = start;
    for (let i = 0; i < 78 && !F.deskLock(busy); i++) busy = advance(busy);
    expect(F.moveBlock(busy, 'malta')?.why).toBe('MESA');
  });
  it('quem não quer ir pede conversa, no máximo dois, e continua no elenco', () => {
    const refusing = F.movePlan(start, 'cologne').movers.filter((m) => m.refuses);
    expect(refusing.length).toBeGreaterThan(0);
    expect(refusing.length).toBeLessThanOrEqual(2);
    const arcs = F.getDepth(signed).arcs.filter((a) => a.kind === 'MUDANCA').map((a) => a.playerId);
    expect(arcs.sort()).toEqual(refusing.map((m) => m.id).sort());
    expect(club(signed).players.map((p) => p.id)).toEqual(club(start).players.map((p) => p.id));
  });
  it('a ajuda de custo encurta a adaptação de quem pediu a conversa', () => {
    const mail = signed.inbox.find((m) => m.story?.kind === 'MUDANCA')!;
    const helped = F.answerInboxMessage(signed, mail.id, 'AJUDA');
    expect(club(helped).balanceK).toBeLessThan(club(signed).balanceK);
    const before = F.movePlan(signed, 'cologne').movers.find((m) => m.id === mail.playerId)!.weeks;
    expect(untilHome(helped).base!.adapting?.[mail.playerId!] ?? 0).toBeLessThan(before);
  });
});

describe('morar lá', () => {
  it('troca o circuito regional, com os nomes que a tela mostrou', () => {
    const plan = F.movePlan(start, 'cologne');
    expect(homeRegion(there)).toBe('EU');
    const open = (s: FmCareerState) => new Set(SEASON_CALENDAR.flatMap((w) => getEntryEventsForWeek({ ...s, spots: [] }, w.week)).filter((t) => t.regions.length).map((t) => t.name));
    const now = [...open(there)], before = [...open(start)];
    expect(plan.gains.length && plan.losses.length).toBeTruthy();
    expect(now.length).toBeGreaterThan(0);
    for (const { name } of plan.losses) expect(now.some((n) => n.startsWith(name))).toBe(false);
    for (const { name } of plan.gains) expect(before.some((n) => n.startsWith(name))).toBe(false);
  });
  it('vaga ganha antes da mudança continua valendo', () => {
    const home = { ...there, base: undefined, plans: [], spots: [] };
    const found = SEASON_CALENDAR.filter((w) => w.week > there.week).flatMap((w) => getEntryEventsForWeek(home, w.week).filter((t) => t.regions.length && !t.regions.includes('EU')).map((event) => ({ event, week: w.week })))[0];
    const spot = { clubId: there.userClubId, season: there.season, week: found.week, tournamentId: found.event.id, from: { tournamentId: 'x', name: 'x', season: 1, week: 1, place: 1 as const } };
    expect(F.entryBar({ ...there, spots: [] }, found.event)?.why).toBe('REGION');
    expect(getEntryEventsForWeek({ ...there, spots: [spot] }, found.week)).toContain(found.event);
  });
  it('a casa entra na conta do mês, e o treino da Europa vale mais', () => {
    expect(F.rentK(there)).toBeGreaterThan(0);
    expect(F.buildFinanceReport(there).monthly.baseK).toBe(F.rentK(there));
    expect(trainingEdge(there)).toBeGreaterThan(0);
    let month = there;
    for (let i = 0; i < 5 && !month.finances.ledger.some((l) => l.label === 'Conta da sede'); i++) month = advance(month);
    expect(month.finances.ledger.find((l) => l.label === 'Conta da sede')!.amountK).toBeLessThan(0);
  });
  it('a saudade passa: a adaptação encurta toda semana e termina', () => {
    const total = (s: FmCareerState) => Object.values(F.baseOf(s).adapting ?? {}).reduce((a, b) => a + b, 0);
    expect(total(there)).toBeGreaterThan(0);
    expect(total(advance(there))).toBeLessThan(total(there));
    expect(total(advance(there, 9))).toBe(0);
  });
  it('desliga o bootcamp na Europa e acelera o olheiro de perto', () => {
    expect(F.startEuropeBootcamp(there)).toBe(there);
    expect(missionPlan(there, 'EU').weeks).toBeLessThan(missionPlan(there, 'BR/SA').weeks);
  });
});

describe('voltar', () => {
  it('só depois da espera, e a conta de ir e voltar é sempre prejuízo', () => {
    expect(F.moveBlock(there, 'HOME')?.why).toBe('ESPERA');
    const settled = atDesk(rich(advance(there, F.MOVE_WAIT)));
    expect(F.moveBlock(settled, 'HOME')).toBeNull();
    const back = go(settled, 'HOME');
    expect(homeRegion(back)).toBe('BR/SA');
    expect(F.isAway(back)).toBe(false);
    expect(F.rentK(back)).toBe(0);
    // O que a sede mexe no caixa em meia temporada fora: a mudança, a volta, a casa e o patrocínio, com o melhor mercado da lista.
    const months = F.MOVE_WAIT / 4;
    for (const id of ['mibr', 'furia', 'vitality']) {
      const s = career(id), region = club(s).region;
      for (const p of F.placesFor(s)) {
        const { now, there: life, costK } = F.movePlan(s, p);
        const gapMonths = F.SPONSOR_GAP.weeks / 4;
        const kept = gapMonths * (life.netK[0] - now.netK[0]) + (months - gapMonths) * (life.netK[1] - now.netK[0]);
        expect(kept - costK - F.moveCostK(s, 'HOME'), `${id} ${region} ${p}`).toBeLessThan(0);
      }
    }
  });
});

describe('quem nunca se mudou', () => {
  it('não ganha campo nenhum, e abre um save antigo do mesmo jeito', () => {
    const later = advance(start, 6);
    expect(later.base).toBeUndefined();
    expect(F.baseOf(later)).toMatchObject({ city: 'HOME', region: 'BR/SA' });
    expect(F.rentK(later)).toBe(0);
    expect(F.buildFinanceReport(later).monthly).not.toHaveProperty('baseK');
  });
  it('a sede sobrevive a salvar e abrir', () => {
    const box = new Map<string, string>();
    const storage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) };
    expect(F.saveFmCareer(there, storage)).toBe(true);
    expect(F.loadFmCareer(storage)!.base).toEqual(there.base);
  });
});

describe('o clube criado', () => {
  const custom = (base?: F.BaseCity) => F.createFmCareer('custom', { customClub: { name: 'Zebra', tag: 'ZBR', region: 'BR/SA', primaryColor: '#ff5500', secondaryColor: '#111111', base }, matchSalt: 'x' });
  it('pode nascer morando fora, pagando a instalação', () => {
    const born = custom('budapest'), home = custom();
    expect(home.base).toBeUndefined();
    expect(homeRegion(born)).toBe('EU');
    expect(club(born).region).toBe('BR/SA');
    expect(club(home).balanceK - club(born).balanceK).toBe(F.moveCostK(home, 'budapest'));
    expect(club(born).balanceK).toBeGreaterThan(0);
  });
});

describe('a carta da diretoria', () => {
  const letter = (from: FmCareerState) => {
    let s = from;
    for (let i = 0; i < 9 && !s.inbox.some((m) => m.link === 'SEDE'); i++) s = advance(s);
    return s.inbox.find((m) => m.link === 'SEDE')?.subject;
  };
  it('sugere sair quando ninguém da região está acima', () => {
    const top = { ...start, clubs: start.clubs.filter((c) => c.id === start.userClubId || c.region !== 'BR/SA') };
    expect(letter(rich({ ...top, week: 9 }))).toBe('A região ficou pequena');
  });
  it('sugere voltar quando a conta não fecha', () => {
    const long = { ...there, base: { ...there.base!, since: F.absWeek(there) - 40 } };
    const poor = setPlayers(rich(long, 700), () => ({ salaryK: 60 }));
    expect(letter(poor)).toBe('A conta da sede');
  });
});
