import { describe, expect, it } from 'vitest';
import circuit from '../../../data/circuit.json';
import facts from '../../../../../scripts/dormant-orgs.json';
import { COMEBACK, dormantCrest, DORMANT_ORGS } from '../../../data/dormantOrgs.ts';
import { PLAYER_ROLES, REAL_CLUBS } from '../../../data/realTeams.ts';
import * as F from '../fmCareer.ts';
import type { CustomClubInput, FmCareerState } from '../types.ts';
import { deal, signNext } from './testKit.ts';

const OWN: CustomClubInput = { name: 'Zero FC', tag: 'ZERO', region: 'BR/SA', primaryColor: '#114477', secondaryColor: '#0a0a0a', empty: true };
const wake = (id: string) => F.createFmCareer('', { dormantOrg: id, matchSalt: 't' });
const fromZero = () => F.createFmCareer('', { customClub: OWN, matchSalt: 't' });
const headlines = (s: FmCareerState) => s.hltv.articles.map((a) => a.headline ?? '');
/** Ninguém em dois lugares: clubes, livres e base. */
const everyone = (s: FmCareerState) => [...s.clubs.flatMap((c) => c.players), ...s.freeAgents, ...s.academy].map((p) => p.id);
const oneByOne = (s: FmCareerState) => expect(new Set(everyone(s)).size).toBe(everyone(s).length);
const nextWeek = (s: FmCareerState) => F.advanceCareerWeek(s);

describe('as orgs que já tiveram time', () => {
  it('escudo apontado existe na pasta', () => {
    const files = Object.keys(import.meta.glob('/public/logos/*', { query: '?url' }));
    const crests = DORMANT_ORGS.flatMap((o) => dormantCrest(o.id) ?? []);
    expect(crests.filter((x) => !files.includes(`/public${x}`))).toEqual([]);
    expect(crests.length).toBeGreaterThanOrEqual(20);
  });

  it('têm fonte, saíram do circuito e não repetem ninguém do mundo', () => {
    const world = new Set(REAL_CLUBS.map((c) => c.id));
    expect(DORMANT_ORGS.length).toBeGreaterThanOrEqual(15);
    expect(new Set(DORMANT_ORGS.map((o) => o.id)).size).toBe(DORMANT_ORGS.length);
    for (const org of DORMANT_ORGS) {
      expect(world.has(org.id), org.id).toBe(false);
      expect(Object.keys(circuit)).not.toContain(org.id);
      expect(REAL_CLUBS.some((c) => c.name.toLowerCase() === org.name.toLowerCase()), org.name).toBe(false);
      const fact = facts.orgs.find((o) => o.id === org.id);
      expect(fact?.sources.length, org.id).toBeGreaterThan(0);
      expect(org.feats.length, org.id).toBeGreaterThan(0);
    }
    expect(DORMANT_ORGS.filter((o) => o.region === 'BR/SA').length).toBeGreaterThanOrEqual(3);
    expect(new Set(DORMANT_ORGS.map((o) => o.region)).size).toBeGreaterThanOrEqual(4);
  });

  it.each(DORMANT_ORGS.map((o) => [o.id, o] as const))('%s abre a carreira sem ninguém, com o passado na conta', (id, org) => {
    const s = wake(id), club = F.getUserClub(s), terms = COMEBACK[org.temper];
    expect(club.players).toHaveLength(0);
    expect([club.balanceK, s.hltv.fanSupport, s.board.confidence]).toEqual([terms.cashK, terms.fans, terms.board]);
    expect(s.clubs).toHaveLength(REAL_CLUBS.length);
    expect(s.nextOpponentId).toBeNull();
    expect(headlines(s).some((h) => h.includes(org.name))).toBe(true);
    expect(s.depth!.debts).toHaveLength(terms.debt ? 1 : 0);
    // Se nada mais der certo, a base completa hoje.
    const full = F.completeWithYouths(s);
    expect(F.isLineupValid(full)).toBe(true);
    expect(F.isBuilding(full)).toBe(false);
    oneByOne(full);
  });
});

describe('montar a linha', () => {
  it('assina um por um, conta quantos faltam e fecha no quinto', () => {
    let s = wake('north');
    for (let n = 1; n <= 5; n++) {
      s = signNext(s);
      expect(F.getUserClub(s).players).toHaveLength(n);
      expect(F.getUserClub(s).players.every((p) => p.isStarter)).toBe(true);
      expect(s.rebuild!.signed).toHaveLength(n);
      expect(F.isBuilding(s)).toBe(n < 5);
      oneByOne(s);
    }
    expect(F.isLineupValid(s)).toBe(true);
    expect(s.boardroom.goals.find((g) => g.kind === 'LINHA')?.status).toBe('CUMPRIDA');
    expect(s.boardroom.goals.find((g) => g.arcId === 'volta')).toMatchObject({ kind: 'TOP_VRS', target: COMEBACK.SAUDADE.rank, status: 'ATIVA' });
    const told = headlines(s).filter(Boolean);
    expect(new Set(told).size).toBe(told.length);
    // Na segunda seguinte ela já entra num campeonato.
    const monday = nextWeek(s);
    expect(monday.entry?.tournamentId ?? null).not.toBeNull();
    expect(monday.nextOpponentId).not.toBeNull();
    const later = nextWeek(monday);
    expect(later.rebuild!.debut).toBe(true);
    expect(headlines(later).some((h) => /estreia com vitória|volta a jogar e perde/.test(h))).toBe(true);
  });

  it('sem ninguém, o prazo vence e a base completa o time: a carreira nunca trava', () => {
    let s = wake('oddik');
    for (let i = 0; i < F.BUILD_WEEKS; i++) {
      expect(F.getUserClub(s).players).toHaveLength(0);
      expect(s.entry?.tournamentId ?? null).toBeNull();
      expect(s.fired).toBeUndefined();
      s = nextWeek(s);
    }
    expect(F.isLineupValid(s)).toBe(true);
    expect(s.boardroom.goals.find((g) => g.kind === 'LINHA')?.status).toBe('FALHOU');
    expect(s.nextOpponentId).not.toBeNull();
    oneByOne(s);
  });

  it('o relógio diário anda sem time e chega ao mesmo lugar', () => {
    let s = fromZero();
    for (let i = 0; i < 7 * F.BUILD_WEEKS && F.isBuilding(s); i++) {
      const step = F.stepCareerDay(s);
      expect(step.failed).toBeUndefined();
      expect(step.moved, step.stop?.kind).toBe(true);
      s = step.state;
    }
    expect(F.isLineupValid(s)).toBe(true);
  });

  it('a base serve de primeiro nome', () => {
    const s = wake('fluxo');
    const [kid] = s.academy;
    const up = F.promoteAcademyProspect(s, kid.id);
    expect(up.rebuild!.signed.map((f) => f.id)).toEqual([kid.id]);
    expect(F.getUserClub(up).players[0].isStarter).toBe(true);
  });

  it('quem já veio muda a vontade de quem ainda vai ouvir, e o motivo diz por quem', () => {
    const s = wake('complexity');
    const [first] = F.marketTargets(s).filter((x) => !x.blocker && x.fits && x.player.overall >= 74 && x.club);
    const after = signNext(s, first.player.id);
    const mate = first.club!.players.find((p) => p.id !== first.player.id)!;
    const of = (state: FmCareerState) => F.getPlayerWill(state, mate).reasons;
    expect(of(s).some((r) => r.code === 'EX_COLEGA')).toBe(false);
    expect(of(after).find((r) => r.code === 'EX_COLEGA')?.data).toEqual({ nick: first.player.nick });
    expect(of(s).find((r) => r.code === 'SEM_TIME')!.delta).toBeLessThan(of(after).find((r) => r.code === 'SEM_TIME')!.delta);
    expect(of(s).some((r) => r.code === 'HISTORIA')).toBe(true);
  });

  it('nome grande recusa projeto vazio, e o passado abre portas', () => {
    const open = (s: FmCareerState) => F.marketTargets(s).filter((x) => x.player.overall >= 80 && x.blocker !== 'NAO_QUER').length;
    const big = open(wake('skgaming')), small = open(wake('oddik')), none = open(fromZero());
    expect(none).toBeLessThanOrEqual(small);
    expect(small).toBeLessThan(big);
    expect(big).toBeLessThan(F.marketTargets(wake('skgaming')).filter((x) => x.player.overall >= 80).length / 2);
  });
});

describe('do zero, com clube criado', () => {
  it('nasce vazio, com o mesmo caixa de sempre, e o caminho com time pronto continua igual', () => {
    const empty = fromZero(), ready = F.createFmCareer('', { customClub: { ...OWN, empty: undefined }, matchSalt: 't' });
    expect(F.getUserClub(empty).players).toHaveLength(0);
    expect(F.getUserClub(ready).players).toHaveLength(6);
    expect(F.getUserClub(empty).balanceK).toBe(F.getUserClub(ready).balanceK);
    expect(ready.rebuild).toBeUndefined();
    oneByOne(empty);
  });
});

describe('o save', () => {
  it('mesma org e mesmo sorteio, mesma carreira', () => {
    const play = () => nextWeek(signNext(signNext(wake('ence'))));
    expect(JSON.stringify(play())).toBe(JSON.stringify(play()));
  });
  it('gravado no meio da montagem volta igual', () => {
    const s = signNext(signNext(wake('gambit')));
    const back = F.migrateFmCareer(JSON.parse(JSON.stringify(s)));
    expect(JSON.stringify(back)).toBe(JSON.stringify(s));
    expect(F.isBuilding(back)).toBe(true);
  });
  it('carreira com clube de verdade não ganha nada disso', () => {
    const s = F.createFmCareer('furia', { matchSalt: 't' });
    expect(s.rebuild).toBeUndefined();
    expect(F.syncRebuild(s)).toBe(s);
    expect(F.getUserClub(s).building).toBeUndefined();
  });
});

it('toda vaga tem dono na tela, mesmo com função repetida', () => {
  let s = wake('north');
  const awps = F.marketTargets(s).filter((x) => !x.blocker && x.fits && x.player.role === 'AWP');
  for (const { player } of awps) if (F.getUserClub(s).players.length < 2) s = deal(s, player.id) ?? s;
  const slots = F.lineSlots(F.getUserClub(s));
  expect(slots.map((x) => x.role)).toEqual(PLAYER_ROLES);
  expect(slots.filter((x) => x.player)).toHaveLength(2);
  expect(slots.filter((x) => x.off)).toHaveLength(1);
});
