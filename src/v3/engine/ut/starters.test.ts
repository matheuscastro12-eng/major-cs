// Com quem o clube começa: três trios que são escolha de gente e de estilo, nunca de força, e o primeiro jogo que a entrada promete.
import { describe, expect, it, vi } from 'vitest';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { HABIT_OF, HABITS } from '../coach.ts';
import * as H from './home.ts';
import * as U from './utEngine.ts';

const SEEDS = Array.from({ length: 30 }, (_, i) => 1 + i * 7919);
/** Quarta, com o Weekend Major fechado, e a sexta em que ele abre. */
const WEDNESDAY = Date.UTC(2026, 11, 23, 16), FRIDAY = WEDNESDAY + 2 * 86_400_000;
const native = (t: U.UtCardTemplate) => U.languagesOf(t)[0];
const club = (seed: number, core: U.StarterCore) => U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed, core });

describe('os três trios', () => {
  it('são três clubes e três estilos, cada um com colegas que falam a mesma língua e um técnico livre do jeito deles', () => {
    for (const seed of SEEDS) {
      const cores = U.starterCores(seed);
      expect(cores.map((c) => c.lead.habit).sort(), `semente ${seed}`).toEqual([...HABITS].sort());
      expect(new Set(cores.map((c) => c.clubId)).size).toBe(cores.length);
      for (const { clubId, cards, lead, coach } of cores) {
        expect(cards.map((t) => t.realClubId)).toEqual([clubId, clubId, clubId]);
        expect(new Set(cards.map(native)).size).toBe(1);
        expect(new Set(cards.map((t) => t.role)).size).toBe(3);
        expect(U.UT_COACHES).toContain(coach);
        expect(HABIT_OF[coach.style]).toBe(lead.habit);
        // O que a tela conta de quem dá a cara ao trio é verdade, e é dele.
        expect(cards.map((t) => t.nick)).toContain(lead.nick);
        expect(lead.value).toBeGreaterThan(lead.usual);
      }
    }
  });

  it('quem joga em português encontra na frente gente que fala português, e quem não tem foto espera', () => {
    const hidden = new Set(SEEDS.map((seed) => U.starterCores(seed, { speaks: 'PT' })[0].cards[0].nick).slice(0, 1));
    for (const seed of SEEDS) {
      const cores = U.starterCores(seed, { speaks: 'PT', shows: (nick) => !hidden.has(nick) });
      expect(native(cores[0].cards[0]), `semente ${seed}`).toMatch(/^PT/);
      expect(cores.flatMap((c) => c.cards.map((t) => t.nick)).filter((nick) => hidden.has(nick))).toEqual([]);
    }
    // Língua que ninguém fala não deixa a entrada vazia.
    expect(U.starterCores(SEEDS[0], { speaks: 'XX' })).toHaveLength(HABITS.length);
  });
});

describe('o clube que nasce deles', () => {
  it('põe o trio em campo com o técnico dele, dez cartas e a mesma força em qualquer escolha', () => {
    for (const seed of SEEDS) {
      const made = U.starterCores(seed).map((core) => {
        const s = club(seed, core), five = U.getActiveSquad(s);
        expect(core.cards.filter((t) => five.some((c) => c.templateId === t.templateId)), `semente ${seed}`).toEqual(core.cards);
        expect(PLAYER_ROLES.map((role) => s.clubCards.filter((c) => c.role === role).length)).toEqual([2, 2, 2, 2, 2]);
        expect(s.coachId).toBe(core.coach.id);
        for (const c of s.clubCards) expect(U.eligibleEvoTracks(c), c.nick).not.toEqual([]);
        return U.squadPower(five, U.chemistryContext(s));
      });
      expect(Math.max(...made) - Math.min(...made), `semente ${seed}`).toBeLessThan(1);
    }
  });

  it('o trio entra em campo mesmo na semana em que uma reserva dele está Em Chamas', () => {
    /** Quem esteve na seleção de alguma semana, e uma delas. */
    const hot = new Map(Array.from({ length: 160 }, (_, i) => WEDNESDAY + i * 7 * 86_400_000)
      .flatMap((now) => U.teamOfTheWeek(U.weekOf(now)).map((p) => [p.playerId, now] as const)));
    /** O primeiro clube em que a força da semana tiraria um titular. */
    const pushed = () => {
      for (let seed = 1; seed < 400; seed++) for (const core of U.starterCores(seed)) {
        const s = club(seed, core), spare = s.clubCards.find((c) => s.activeSquad[c.role] !== c.id && hot.has(c.playerId));
        const week = spare && hot.get(spare.playerId);
        if (week && U.autoBuildSquad(s, 'FORCA', week).state.activeSquad[spare.role] === spare.id) return { seed, core, week, five: s.activeSquad };
      }
      throw new Error('nenhum clube novo com reserva Em Chamas');
    };
    const { seed, core, week, five } = pushed();
    vi.useFakeTimers({ toFake: ['Date'], now: week });
    expect(club(seed, core).activeSquad).toEqual(five);
    vi.useRealTimers();
  });

  it('abre o pack e vai ao jogo que a entrada prometeu, com mais chance de ganhar do que de perder, também na sexta', () => {
    for (const seed of SEEDS) for (const core of U.starterCores(seed)) for (const now of [WEDNESDAY, FRIDAY]) {
      const s = club(seed, core), { rival } = U.rivalsFixture(s, now);
      expect(H.utSteps(s, now).slice(0, 2).map((x) => x.kind), `semente ${seed}`).toEqual(['PACK', 'RIVALS']);
      expect(U.utChance(U.clubFixture(s, rival, undefined, now))).toBeGreaterThan(0.5);
    }
  });
});
