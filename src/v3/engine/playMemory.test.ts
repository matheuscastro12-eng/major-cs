import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { MAP_IDS } from '../data/maps.ts';
import { MAP_PLAYS, PLAY_ROLES, playById, playsOf } from '../data/plays.ts';
import type { Play } from '../data/plays.ts';
import { getLocale, setLocale, td } from '../i18n';
import { LOCALES } from '../i18n/types.ts';
import type { LiveMatchState, MapId, MapMeta, Side, TeamBoard } from '../types.ts';
import { createLiveMatchFromLineups, startNextRound, tickLiveMatch } from './liveMatch.ts';
import { addressOf, AGAIN, averageRepeat, AWAITED_PP, awaitedAt, awaitingAt, callOdds, playedPp, seenLately } from './playMemory.ts';
import { averageSetup } from './tactics/demoPlaybooks.ts';

const first = getLocale();
afterAll(() => setLocale(first));

type Log = Pick<LiveMatchState, 'roundLog'>;
/** Rounds jogados, na ordem: o id da jogada, ou nada na eco. De CT vai também o bomb em que eles entraram. */
const played = (side: Side, ...rounds: (Play | undefined | [Play | undefined, 'A' | 'B'])[]): Log => ({
  roundLog: rounds.map((r, i) => {
    const [play, site] = Array.isArray(r) ? r : [r, r?.site ?? 'A'];
    return { round: i + 2, winner: 'USER', winnerSide: side, reason: 'ELIMINACAO', facts: { side, site, planted: false, fallen: 0, avenged: 0, ...(play && { play: play.id }) } };
  }) as LiveMatchState['roundLog'],
});
const goes = (mapId: MapId, site: 'A' | 'B') => playsOf(mapId, 'TR').filter((p) => addressOf(p) === site);

describe('o que o rival já viu', () => {
  const [a, a2] = goes('de_inferno', 'A'), [b] = goes('de_inferno', 'B'), [open] = playsOf('de_inferno', 'TR');
  it('duas entradas seguidas no mesmo bomb bastam para eles esperarem a terceira, e uns rounds sem ela desfazem', () => {
    const at = (...rounds: Parameters<typeof played>[1][]) => awaitedAt(played('TR', ...rounds), 'TR');
    expect([at(a), at(a, a), at(a, a2), at(a, b), at(a, b, a, b, a)]).toEqual([null, 'A', 'A', null, null]);
    // Default não entrega o bomb, e round de eco também conta como round sem ela.
    expect([at(open, open), at(a, a, open), at(a, undefined, a)]).toEqual([null, null, null]);
    expect([at(a, a, a), at(a, a, a, b), at(a, a, a, b, open)]).toEqual(['A', 'A', null]);
    // Vale onde o time entrou, que o banco pode ter trocado no meio do round.
    expect(at([a, 'B'], [a, 'B'])).toBe('B');
    expect(awaitedAt(played('TR', a, a), 'CT')).toBeNull();
  });

  it('a jogada afiada que se repete perde o ganho, a que varia não perde, e o ganho volta em três rounds', () => {
    const sharp = 5;
    const now = (...rounds: (Play | undefined)[]) => { const log = played('TR', ...rounds); return playedPp(sharp, seenLately(log, a.id), awaitedAt(log, 'TR') === a.site); };
    expect(now()).toBeGreaterThan(sharp);
    expect(now(a, a)).toBe(0);
    expect(now(a, a, a)).toBe(0);
    expect(now(a, b)).toBeGreaterThan(sharp - 1);
    expect(now(a, a, a, b, open, b)).toBeGreaterThan(sharp - 1.5);
    // O que já era ruim continua ruim: esperar por ela não a melhora.
    expect(playedPp(-3, 2, true)).toBeLessThan(-3);
  });

  it('o IGL foge do bomb em que eles esperam, e de CT responde ao que eles repetem', () => {
    const odds = (log: Log, play: Play) => callOdds(log, { id: play.id, weight: 1 });
    const twice = played('TR', a, a2);
    expect(odds(twice, b)).toBeGreaterThan(odds(twice, a) * 3);
    expect(odds(played('TR', b), a)).toBe(1);
    const [stackA, stackB] = ['A', 'B'].map((site) => playsOf('de_inferno', 'CT').find((p) => p.kind === 'STACK' && p.site === site)!);
    const hold = playsOf('de_inferno', 'CT')[0];
    const theirs = played('CT', [hold, 'B'], [hold, 'B']);
    expect(awaitingAt(theirs)).toBe('B');
    expect(odds(theirs, stackB)).toBeGreaterThan(odds(theirs, stackA) * 4);
  });

  it('a média que a ficha mostra é a do sorteio dos rounds, e o livro de um bomb só rende menos', () => {
    let seed = 7;
    const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    const CALLS = 9.4;
    const drawn = (book: Play[], pp: number) => {
      let [sum, calls] = [0, 0];
      for (let half = 0; half < 1500; half++) {
        const log: Log = { roundLog: [] };
        for (let round = 0; round < 12; round++) {
          const open = round > 0 && rng() < CALLS / 11;
          const odds = book.map((p) => callOdds(log, { id: p.id, weight: 1 }));
          let left = rng() * odds.reduce((x, y) => x + y, 0), k = 0;
          while (k < book.length - 1 && left >= odds[k]) left -= odds[k++];
          if (open) {
            const known = awaitedAt(log, book[k].side) === (addressOf(book[k]) ?? '');
            sum += playedPp(pp, seenLately(log, book[k].id), known) - pp - (known ? AWAITED_PP[book[k].side] : 0);
            calls++;
          }
          log.roundLog.push(played(book[k].side, open ? book[k] : undefined).roundLog[0]);
        }
      }
      return sum / calls;
    };
    const told = (book: Play[], pp: number) => {
      const times = CALLS / book.length;
      return book.reduce((sum, p) => sum + averageRepeat(p, pp, times, addressOf(p) ? book.filter((q) => addressOf(q) === addressOf(p)).length / book.length : 0, CALLS), 0) / book.length;
    };
    for (const pp of [0, 5]) {
      const books = [playsOf('de_inferno', 'TR').slice(0, 4), [a, a2, b], [a, a2], playsOf('de_inferno', 'CT').slice(0, 3)];
      for (const book of books) expect(Math.abs(told(book, pp) - drawn(book, pp)), book.map((p) => p.id).join()).toBeLessThan(0.3);
      const [usual, mostly, only] = books.map((book) => told(book, pp));
      expect(usual).toBeGreaterThan(mostly);
      expect(mostly).toBeGreaterThan(only + 1);
      // Quem varia o livro fica como estava.
      expect(Math.abs(usual)).toBeLessThan(0.4);
    }
    expect(AGAIN).toBeLessThan(1);
  });
});

// ─── Em campo ────────────────────────────────────────────────────────────────

const line = (p: string) => PLAY_ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
/** O round que vem depois destes, de compra cheia dos dois lados. */
function after(mapId: MapId, side: Side, { roundLog }: Log, board: TeamBoard | undefined, seed = 1): LiveMatchState {
  const m = createLiveMatchFromLineups({
    id: `m${seed}`, mapId, seed, stageLabel: '', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1,
    opponent: { id: 'x', name: 'X', tag: 'X' } as never, board,
  });
  return startNextRound({
    ...m, roundPhase: 'ended', round: 5, scoreTR: 3, scoreCT: 2, userSide: side, roundLog: [...roundLog],
    units: m.units.map((u) => ({ ...u, side: u.id.startsWith('u') === (side === 'TR') ? 'TR' : 'CT', money: 16_000, alive: true, hp: 100 })),
  });
}
const menAt = (m: LiveMatchState, site: 'A' | 'B') => Number(m.ctSetupLabel!.split('-')[site === 'A' ? 0 : 2][0]);
const MIRAGE: MapMeta = JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8'));
/** Joga o round até o fim na Mirage, sem o 3D. */
function finish(m: LiveMatchState): LiveMatchState {
  for (let n = 0; n < 2000 && m.roundPhase !== 'ended'; n++) m = tickLiveMatch(m, 0.5, MIRAGE);
  return m;
}
const saidIn = (m: LiveMatchState) => m.liveComms.filter((c) => c.round === m.round).map((c) => c.text);

describe('no round seguinte', () => {
  it.each(MAP_IDS)('%s: eles põem um a mais onde o time vem entrando, sem deixar o outro bomb vazio', (mapId) => {
    for (const site of ['A', 'B'] as const) {
      const [play] = goes(mapId, site), other = site === 'A' ? 'B' : 'A';
      const board: TeamBoard = { plays: MAP_PLAYS[mapId].filter((p) => p.side === 'TR').map(({ id }) => ({ id, mastery: 'DRILLED' })) };
      let [known, usual, moved] = [0, 0, 0];
      for (let seed = 1; seed <= 40; seed++) {
        const m = after(mapId, 'TR', played('TR', play, play), board, seed), free = after(mapId, 'TR', played('TR', play), board, seed);
        expect(m.expected?.site).toBe(site);
        expect(free.expected ?? null).toBeNull();
        expect(menAt(m, other), `${mapId} ${site}`).toBeGreaterThan(menAt(free, other) ? 0 : -1);
        if (m.expected!.men !== undefined) expect(menAt(m, site)).toBe(m.expected!.men);
        known += menAt(m, site);
        usual += menAt(free, site);
        moved += Number(menAt(m, site) > menAt(free, site));
        // Quem já esperava é que tira o ganho: a jogada do round sabe disso.
        expect(m.play!.awaited ?? false).toBe(addressOf(playById(m.play!.id)) === site);
      }
      expect((known - usual) / 40, `${mapId} ${site}: quase sempre um a mais`).toBeGreaterThan(0.5);
      expect(moved).toBeGreaterThan(20);
      expect(known / 40).toBeGreaterThan(averageSetup(mapId)[site]);
    }
  });

  it('jogo solto não aprende nada: o mesmo passado dá o mesmo round', () => {
    const [a] = goes('de_mirage', 'A');
    for (const side of ['TR', 'CT'] as const) for (let seed = 1; seed <= 6; seed++) {
      const [m, free] = [played(side, [a, 'A'], [a, 'A']), played(side)].map((log) => after('de_mirage', side, log, undefined, seed));
      expect(m.expected).toBeNull();
      expect([m.ctSetupLabel, m.targetSite, m.units.map((u) => u.targetLandmark)]).toEqual([free.ctSetupLabel, free.targetSite, free.units.map((u) => u.targetLandmark)]);
    }
  });

  it('o IGL conta o costume que mudou, uma vez, com o número certo', () => {
    const [a] = goes('de_mirage', 'A'), [b] = goes('de_mirage', 'B'), only = (play: Play): TeamBoard => ({ plays: [{ id: play.id, mastery: 'DRILLED' }] });
    let m = finish(after('de_mirage', 'TR', played('TR', a), only(a)));
    expect(saidIn(m)).toContain('De novo no A. Na próxima eles esperam lá.');
    expect(m.roundLog.at(-1)!.facts!.waited).toBeUndefined();
    m = finish(startNextRound({ ...m, units: m.units.map((u) => ({ ...u, money: 16_000 })) }));
    const { waited } = m.roundLog.at(-1)!.facts!;
    expect(waited).toEqual({ site: 'A', men: menAt(m, 'A') });
    expect(saidIn(m)).toContain(`Eles já puseram ${waited!.men} no A.`);
    // Continuar indo não repete a frase; parar de ir faz eles largarem o bomb.
    m = finish(startNextRound({ ...m, units: m.units.map((u) => ({ ...u, money: 16_000 })) }));
    expect(saidIn(m).join()).not.toMatch(/puseram|De novo/);
    for (let k = 0; k < 2; k++) m = finish(startNextRound({ ...m, board: only(b), units: m.units.map((u) => ({ ...u, money: 16_000 })) }));
    expect(saidIn(m)).toContain('De novo no B. Na próxima eles esperam lá.');
  });

  it('de CT, quem enche o mesmo bomb duas vezes manda o ataque deles para o outro, e o costume deles também aparece', () => {
    const stack = playsOf('de_mirage', 'CT').find((p) => p.kind === 'STACK' && p.site === 'A')!, hold = playsOf('de_mirage', 'CT')[0];
    const board = (play: Play): TeamBoard => ({ plays: [{ id: play.id, mastery: 'DRILLED' }] });
    const full = finish(after('de_mirage', 'CT', played('CT', [stack, 'B']), board(stack)));
    expect(saidIn(full)).toContain('Reforço no A de novo. Agora eles vão mais no B.');
    let told = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const m = finish(after('de_mirage', 'CT', played('CT', [hold, 'A']), board(hold), seed));
      const again = m.roundLog.at(-1)!.facts!.site === 'A';
      told += Number(again);
      expect(saidIn(m).includes('Eles foram de novo no A. A gente já espera lá.')).toBe(again);
    }
    expect(told).toBeGreaterThan(0);
  });

  it('cada frase tem par nos outros idiomas', async () => {
    const lines = ['Eles já puseram 3 no A.', 'De novo no B. Na próxima eles esperam lá.', 'Eles pararam de esperar no A.', 'Reforço no A de novo. Agora eles vão mais no B.', 'Eles foram de novo no B. A gente já espera lá.'];
    for (const { code } of LOCALES) if (!code.startsWith('pt')) {
      await setLocale(code);
      for (const text of lines) expect(td(text), `${code}: ${text}`).not.toBe(text);
    }
  });
});
