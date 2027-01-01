import { describe, expect, it } from 'vitest';
import type { PlayerRole } from '../types.ts';
import { createFmCareer, getUserClub, loadFmCareer } from '../engine/career/fmCareer.ts';
import type { FmCareerState } from '../engine/career/types.ts';
import { cardFromId } from '../engine/ut/cards.ts';
import type { UtCard } from '../engine/ut/types.ts';
import { createUtState, loadUtState } from '../engine/ut/utEngine.ts';
import { RATINGS_REV, rebaseRated, rebaseRoster } from './ratingsRebase.ts';
import { buildPlayer, GC_PLAYERS, getClubById, PLAYER_RATINGS } from './realTeams.ts';
import type { RealClub, RealPlayer } from './realTeams.ts';

/** O jogador como ele nascia antes: mesma chave, nota e função antigas. */
const asBefore = (p: RealPlayer): RealPlayer => {
  const was = PLAYER_RATINGS[p.id]?.w;
  const { id, nick, nationality, age, clubId, isStarter } = p;
  return was ? buildPlayer({ id, nick, nationality, age, clubId, isStarter, overall: was[0], role: was[1] }) : p;
};
const clubBefore = (c: RealClub): RealClub => ({ ...c, players: c.players.map(asBefore) });
const stored = (value: unknown) => ({ getItem: () => JSON.stringify(value), setItem: () => {} });
const roles = (players: RealPlayer[]) => players.filter((p) => p.isStarter).map((p) => p.role).sort();
const FIVE = (['ANCHOR', 'AWP', 'ENTRY', 'IGL', 'LURKER'] as PlayerRole[]);

describe('save de antes da nota por estatística de verdade', () => {
  const mibr = getClubById('mibr')!;
  const old = clubBefore(mibr);

  it('elenco intacto chega exatamente à base nova', () => {
    expect(old.players.find((p) => p.nick === 'tomaszin')).toMatchObject({ role: 'AWP', overall: 82 });
    const next = rebaseRoster(old.players);
    for (const p of next) {
      const now = mibr.players.find((x) => x.id === p.id)!;
      expect(p).toMatchObject({ role: now.role, overall: now.overall, attributes: now.attributes });
    }
  });

  it('o que o jogador evoluiu continua dele', () => {
    const insani = old.players.find((p) => p.nick === 'insani')!, now = mibr.players.find((p) => p.nick === 'insani')!;
    const grown = { ...insani, overall: insani.overall + 3, attributes: insani.attributes.map((v) => v + 3) as RealPlayer['attributes'], morale: 41, salaryK: 9, contractMonths: 5 };
    expect(rebaseRated(grown, grown.id)).toMatchObject({ overall: now.overall + 3, attributes: now.attributes.map((v) => Math.min(99, v + 3)), morale: 41, salaryK: 9, contractMonths: 5 });
  });

  it('clube que já trocou de jogador segue com as cinco funções', () => {
    const lux = asBefore({ ...getClubById('legacy')!.players.find((p) => p.nick === 'try')!, clubId: 'mibr' });
    const mixed = rebaseRoster(old.players.map((p) => (p.nick === 'nqz' ? lux : p)));
    expect(roles(mixed)).toEqual(FIVE);
    expect(mixed.find((p) => p.nick === 'try')!.role).toBe('AWP');
  });

  it('os da Gamers Club entram uma vez só no mercado de quem já jogava, com a idade da temporada', () => {
    const fresh = createFmCareer('mibr'), gc = new Set(GC_PLAYERS.map((p) => p.id));
    expect(GC_PLAYERS.every((p) => p.age >= 18 && fresh.freeAgents.some((f) => f.id === p.id))).toBe(true);
    const before: FmCareerState = { ...fresh, gcIn: undefined, season: 3, freeAgents: fresh.freeAgents.filter((p) => !gc.has(p.id)) };
    const loaded = loadFmCareer(stored(before))!;
    for (const p of GC_PLAYERS) expect(loaded.freeAgents.filter((f) => f.id === p.id).map((f) => f.age)).toEqual([p.age + 2]);
    // Quem saiu do mercado depois não volta ao abrir de novo.
    const signed = loadFmCareer(stored({ ...loaded, freeAgents: loaded.freeAgents.filter((p) => !gc.has(p.id)) }))!;
    expect(signed.freeAgents.some((p) => gc.has(p.id))).toBe(false);
  });

  it('a carreira gravada é corrigida uma vez só, com caixa, moral e adversário no lugar', () => {
    const fresh = createFmCareer('mibr');
    const before: FmCareerState = { ...fresh, ratingsRev: undefined, clubs: fresh.clubs.map(clubBefore) };
    const loaded = loadFmCareer(stored(before))!;
    expect(loaded.ratingsRev).toBe(RATINGS_REV);
    expect(getUserClub(loaded).players.map((p) => [p.nick, p.role, p.overall])).toEqual(getUserClub(fresh).players.map((p) => [p.nick, p.role, p.overall]));
    expect(loaded.finances).toEqual(before.finances);
    expect(loaded.nextOpponentId).toBe(before.nextOpponentId);
    expect(getUserClub(loaded).players.map((p) => p.salaryK)).toEqual(getUserClub(before).players.map((p) => p.salaryK));
    const again = loadFmCareer(stored(loaded))!;
    expect(getUserClub(again).players).toEqual(getUserClub(loaded).players);
    for (const c of loaded.clubs) expect([c.id, roles(c.players)]).toEqual([c.id, FIVE]);
  });

  it('as cartas do Ultimate seguem o catálogo novo, e edição aposentada continua valendo', () => {
    const club = createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed: 5 });
    const now = cardFromId('base-mibr-insani~1')!;
    const printed: UtCard = { ...now, overall: 78, role: 'ENTRY', quickSellCoins: 1 };
    const loaded = loadUtState(stored({ ...club, ratingsRev: undefined, clubCards: [...club.clubCards, printed] }))!;
    expect(loaded.clubCards.find((c) => c.id === printed.id)).toEqual(now);
    expect(loaded.ratingsRev).toBe(RATINGS_REV);
    // FalleN tinha nota de MAJOR FOIL. A carta de quem já abriu não some.
    expect(cardFromId('foil-furia-fallen~3')).toMatchObject({ rarity: 'MAJOR FOIL' });
    expect(cardFromId('foil-mibr-tomaszin~1')).toBeNull();
  });

  it('quem era menor de idade vira o jovem fictício na carreira e nas cartas, sem perder a vaga nem a cópia', () => {
    const fresh = createFmCareer('pain'), us = getUserClub(fresh);
    const minor = asBefore(us.players.find((p) => p.nick === 'taioba')!);
    const old = { ...minor, id: 'pain-gtw', nick: 'gtw', age: 25, morale: 41, contractMonths: 5 };
    const clubs = fresh.clubs.map((c) => (c.id === 'pain' ? { ...c, players: c.players.map((p) => (p.nick === 'taioba' ? old : asBefore(p))) } : c));
    const loaded = loadFmCareer(stored({ ...fresh, ratingsRev: undefined, clubs }))!;
    expect(getUserClub(loaded).players.map((p) => [p.nick, p.role, p.overall])).toEqual(us.players.map((p) => [p.nick, p.role, p.overall]));
    expect(getUserClub(loaded).players.find((p) => p.id === 'pain-gtw')).toMatchObject({ nick: 'taioba', age: 18, morale: 41, contractMonths: 5 });

    const club = createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed: 5 });
    const card = { ...cardFromId('base-pain-gtw~7')!, playerId: 'pain-gtw', nick: 'gtw', age: 25 };
    const [kept] = loadUtState(stored({ ...club, clubCards: [...club.clubCards, card] }))!.clubCards.slice(-1);
    expect(kept).toMatchObject({ id: 'base-pain-gtw~7', playerId: 'pain-taioba', nick: 'taioba', age: 18 });
  });
});
