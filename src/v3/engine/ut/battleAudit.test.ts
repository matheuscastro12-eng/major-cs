import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { auditQuick, auditWatched, FAVOURITE, REVIEW_MATCHES, SUSPICION_LIMIT, winCeiling } from './battleAudit.ts';
import type { BattleAudit } from './battleAudit.ts';
import measured from './battleAudit.calibration.json' with { type: 'json' };

/** Joga até a revisão. Devolve em que partida ela veio, ou null. */
function until(chance: number, wins: (match: number) => boolean, matches: number): number | null {
  let audit: BattleAudit | undefined;
  for (let i = 1; i <= matches; i++) if ((audit = auditWatched(audit, chance, wins(i))).left) return i;
  return null;
}

describe('auditoria das partidas assistidas', () => {
  it('o teto fica acima da chance da tela, cresce com ela e nunca chega a 1', () => {
    for (let p = 0.02; p < 0.98; p += 0.02) {
      expect(winCeiling(p)).toBeGreaterThan(p);
      expect(winCeiling(p + 0.02)).toBeGreaterThan(winCeiling(p));
      expect(winCeiling(p)).toBeLessThan(1);
    }
  });

  it('o teto cobre as vitórias medidas de quem acerta tudo, nas duas engines e em cada faixa que a auditoria conta', () => {
    const counted = measured.perfect.filter(({ chance }) => winCeiling(chance) <= FAVOURITE);
    expect(counted.length).toBe(8);
    for (const { engine, from, matches, wins, chance } of counted) {
      expect(wins / matches, `${engine} ${from}`).toBeLessThanOrEqual(winCeiling(chance));
    }
  });

  it('quem inventa vitória contra times mais fortes é pego em poucas partidas, mesmo intercalando derrotas', () => {
    expect(until(0.03, () => true, 100)).toBeLessThanOrEqual(13);
    expect(until(0.1, () => true, 100)).toBeLessThanOrEqual(27);
    expect(until(0.35, () => true, 200)).toBeLessThanOrEqual(85);
    expect(until(0.05, (i) => i % 5 !== 0, 400)).toBeLessThanOrEqual(32);
  });

  it('jogador legítimo: cinco mil contas que acertam tudo, 600 partidas cada, sem revisão', () => {
    const rng = makeRng(20261229);
    let reviews = 0;
    for (let account = 0; account < 5000; account++) {
      const { chance, wins, matches } = measured.perfect[account % measured.perfect.length];
      if (until(chance, () => rng() < wins / matches, 600)) reviews++;
    }
    expect(reviews).toBe(0);
  });

  it('favorito demais, sessão sem chance e conta em revisão não mexem na marca', () => {
    const audit = { mark: 50 };
    expect(auditWatched(audit, 0.95, true)).toBe(audit);
    expect(auditWatched(audit, undefined, true)).toBe(audit);
    expect(auditWatched({ mark: 1, reviews: 1, left: 3 }, 0.05, true)).toEqual({ mark: 1, reviews: 1, left: 3 });
  });

  it('simulações no servidor encerram a revisão, e a segunda pede o dobro', () => {
    const near: BattleAudit = { mark: SUSPICION_LIMIT * 0.9 };
    let audit = auditWatched(near, 0.1, true);
    expect(audit).toEqual({ mark: 1, reviews: 1, left: REVIEW_MATCHES });
    for (let i = 0; i < REVIEW_MATCHES; i++) audit = auditQuick(audit)!;
    expect(audit).toEqual({ mark: 1, reviews: 1 });
    expect(auditWatched({ ...audit, mark: SUSPICION_LIMIT * 0.9 }, 0.1, true).left).toBe(REVIEW_MATCHES * 2);
    expect(auditQuick(undefined)).toBeUndefined();
  });
});
