// O lance que o recibo conta: de uma carta nossa, num round que a gente ganhou, e o que mais mexeu na partida.
import { describe, expect, it } from 'vitest';
import type { HighlightKind, LiveMatchState, LiveUnit } from '../../types.ts';
import { momentOf } from './performance.ts';
import * as U from './utEngine.ts';

const open = U.createRivalsMatch(U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed: 5 }), Date.UTC(2026, 11, 23, 16))!;
const [ours, theirs] = [true, false].map((mine) => open.units.filter((u) => (u.side === open.userSide) === mine));

type Clip = [round: number, who: LiveUnit, kind: HighlightKind, n: number];
/** Uma partida pela ordem dos rounds: V é nosso. No clutch, `n` é contra quantos. */
function game(rounds: string, clips: Clip[] = [], opener?: LiveUnit): LiveMatchState {
  const won = [...rounds].filter((r) => r === 'V').length;
  return {
    ...open, finished: true, scoreTR: open.userSide === 'TR' ? won : rounds.length - won, scoreCT: open.userSide === 'TR' ? rounds.length - won : won,
    roundLog: [...rounds].map((r, i) => ({
      round: i + 1, winner: r === 'V' ? 'USER' : 'OPPONENT', winnerSide: 'TR', reason: 'ELIMINACAO',
      facts: { side: 'TR', site: 'A', planted: false, fallen: 0, avenged: 0, ...(opener && { opener: { killerId: opener.id, victimId: theirs[0].id, mine: ours.includes(opener) } }) },
    })),
    highlights: clips.map(([round, who, kind, n]) => ({
      id: `h${round}`, round, mapId: open.mapId, kind, label: kind === 'CLUTCH' ? `Clutch 1v${n} de ${who.nick}` : `${kind} de ${who.nick}`, playerId: who.id, nick: who.nick,
      side: 'TR', unitSides: [], frames: [],
      kills: Array.from({ length: kind === 'CLUTCH' ? 1 : n }, (_, i) => ({ killerId: who.id, victimId: `x${i}`, t: i }) as LiveMatchState['roundKills'][number]),
    })),
  };
}

describe('o lance do recibo', () => {
  it('diz de quem é a carta, em que round foi e o placar que ele fez', () => {
    const [star] = ours;
    expect(momentOf(game('VDVV', [[3, star, 'CLUTCH', 2]]))).toEqual({ cardId: star.id.slice(2), nick: star.nick, round: 3, kind: 'CLUTCH', n: 2, score: [2, 1] });
    expect(U.cardFromId(star.id.slice(2))?.nick).toBe(star.nick);
    expect(momentOf(game('V', [[1, star, '4K', 4]]))).toMatchObject({ kind: 'MULTI', n: 4, score: [1, 0] });
    expect(momentOf(game('V', [[1, star, 'ACE', 5]]))).toMatchObject({ kind: 'ACE', n: 5 });
  });

  it('lance deles e lance em round perdido ficam de fora', () => {
    const [star, other] = ours;
    expect(momentOf(game('VVDV', [[1, theirs[0], '4K', 4], [3, star, '4K', 4], [4, other, '3K', 3]]))).toMatchObject({ nick: other.nick, round: 4 });
  });

  it('três abates que decidem o jogo contam mais que quatro no primeiro round', () => {
    const [star, other] = ours, even = 'VD'.repeat(12);
    expect(momentOf(game(`${even.slice(0, 23)}V`, [[1, star, '4K', 4], [24, other, '3K', 3]]))).toMatchObject({ nick: other.nick, round: 24, score: [13, 11] });
    expect(momentOf(game('VVVV', [[1, star, '4K', 4], [1, other, '3K', 3]]))).toMatchObject({ nick: star.nick });
  });

  it('sem lance nenhum, conta quem abriu o round; sem round ganho ou sem o histórico inteiro, não inventa', () => {
    const [star] = ours;
    expect(momentOf(game('DV', [], star))).toMatchObject({ nick: star.nick, round: 2, kind: 'OPEN' });
    expect(momentOf(game('DV', [], theirs[1]))).toBeNull();
    expect(momentOf(game('DDD', [[2, star, '3K', 3]], star))).toBeNull();
    const old = game('VVV', [[3, star, '3K', 3]], star);
    expect(momentOf({ ...old, roundLog: old.roundLog.slice(1) })).toBeNull();
  });
});
