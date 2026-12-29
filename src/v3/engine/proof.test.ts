// O que faz o servidor e o navegador chegarem à mesma partida: contas iguais em todo lugar, e o registro das decisões.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../engine/rng.ts';
import * as exact from './exact.ts';
import { applyGuide, applyLiveQuickCall, applyTacticalTimeout, pausesLeft } from './liveMatch.ts';
import { applyMinigameResult, clutchOffer, createFlickChallenge, createHoldChallenge, createSprayChallenge, resultFrom, scoreFlick, scoreHold, scoreSpray } from './minigames/matchMinigames.ts';
import { reopened } from './proof.ts';
import { createSquadBattleMatch, createUtState } from './ut/utEngine.ts';
import type { LiveMatchState } from '../types.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

describe('contas iguais em todo navegador', () => {
  it('chegam ao valor de Math com erro de no máximo alguns bits', () => {
    const rng = makeRng(7), near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(Math.max(Math.abs(b), 1e-300) * Number.EPSILON * 4);
    for (let i = 0; i < 4_000; i++) {
      const x = (rng() - 0.5) * 40, y = (rng() - 0.5) * 40, one = rng() * 2 - 1, plus = rng() * 50 + 1e-6;
      near(exact.sin(x), Math.sin(x));
      near(exact.cos(x), Math.cos(x));
      near(exact.tan(x), Math.tan(x));
      near(exact.atan(x), Math.atan(x));
      near(exact.atan2(x, y), Math.atan2(x, y));
      near(exact.acos(one), Math.acos(one));
      near(exact.exp(x), Math.exp(x));
      near(exact.log(plus), Math.log(plus));
      near(exact.pow(plus, one * 3), plus ** (one * 3));
      near(exact.hypot(x, y), Math.hypot(x, y));
      near(exact.hypot(x, y, one), Math.hypot(x, y, one));
    }
  });

  it('tratam os extremos como Math', () => {
    for (const [mine, real] of [
      [exact.atan2(0, -1), Math.PI], [exact.atan2(0, 0), 0], [exact.exp(-1000), 0], [exact.exp(0), 1], [exact.log(1), 0], [exact.pow(2, 10), 1024], [exact.pow(0, 2), 0],
      [exact.pow(5, 0), 1], [exact.hypot(0, 0), 0], [exact.hypot(3, 4), 5], [exact.acos(1), 0], [exact.sin(0), 0],
    ]) expect(mine).toBe(real);
    expect(exact.exp(1000)).toBe(Infinity);
    expect(exact.log(0)).toBe(-Infinity);
  });

  it('a simulação inteira só usa elas: nada de Math.sin, ** ou sorteio do navegador', () => {
    const seen = new Set<string>(), found: string[] = [];
    const visit = (file: string) => {
      if (seen.has(file) || !existsSync(file)) return;
      seen.add(file);
      const text = readFileSync(file, 'utf8');
      text.split('\n').forEach((line, i) => {
        const code = line.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '').replace(/^\s*\/?\*.*$/, '');
        // O sorteio da semente é de quem cria a partida; a partida conferida já chega com a dela.
        if (/Math\.(a?sinh?|a?cosh?|a?tanh?|atan2|expm?1?|log(2|10|1p)?|pow|hypot|cbrt|random)\b|\*\*|Date\.now/.test(code) && !file.endsWith('/rng.ts')) found.push(`${file}:${i + 1}`);
      });
      for (const [, from] of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+'(\.[^']+)'/gms)) visit(resolve(dirname(file), from));
    };
    for (const file of ['matchReplay.ts', 'cs/ground.ts', 'cs/world.ts', 'cs/worldFormat.ts']) visit(resolve(HERE, file));
    expect(seen.size).toBeGreaterThan(40);
    expect(found).toEqual([]);
  });
});

describe('registro das decisões', () => {
  const start = (): LiveMatchState => {
    const s = createUtState({ clubName: 'Clube', clubTag: 'CLB', seed: 3 });
    return { ...createSquadBattleMatch(s, s.squadBattles[0].id, 'de_mirage')!, proof: { token: 't', steps: 0, moves: [] } };
  };
  const plain = (m: LiveMatchState): LiveMatchState => ({ ...m, proof: undefined });

  it('anota só o que mudou a partida, e sem registro não anota nada', () => {
    const m = start(), called = applyLiveQuickCall(m, 'TR', 'CONTATO', 'A');
    expect(called.proof!.moves).toEqual([[0, 'call', 'CONTATO', 'A']]);
    expect(applyGuide(m, 'ninguém', 'SEGURA')).toBe(m);
    expect(applyLiveQuickCall(plain(m), 'TR', 'CONTATO', 'A').proof).toBeUndefined();
  });

  it('não aceita o que o painel não deixaria: chamada em cima de chamada, do outro lado, ou pausa a mais', () => {
    const m = applyLiveQuickCall(start(), 'TR', 'CONTATO', 'A');
    expect(applyLiveQuickCall(m, 'TR', 'CONTATO', 'B')).toBe(m);
    expect(applyLiveQuickCall(m, 'CT', 'ROTACIONAR', 'B')).toBe(m);
    const spent = { ...m, pauses: 9, pauseRound: 0 };
    expect(pausesLeft(spent)).toBe(0);
    expect(applyTacticalTimeout(spent, 'mirage-default')).toBe(spent);
  });

  it('o mini-game só entra no clutch oferecido, uma vez, e com os abates que a nota vale', () => {
    const base = start(), hero = base.units[0], foes = base.units.slice(5);
    const m: LiveMatchState = {
      ...base, clutch: { unitId: hero.id, against: 5 }, units: base.units.map((u, i) => (i === 0 ? { ...u, weapon: 'AK-47' } : i < 5 ? { ...u, alive: false, hp: 0 } : u)),
    };
    expect(clutchOffer(m)).toEqual({ unitId: hero.id, kind: 'SPRAY' });
    const forged = { kind: 'SPRAY', grade: 'LASER', quality: 1, kills: 5, success: true, feat: 'NOSCOPE' } as const, next = applyMinigameResult(m, hero.id, forged);
    expect(next.units.slice(5).filter((u) => !u.alive)).toHaveLength(2);
    expect(next.feats).toBeUndefined();
    expect(next.proof!.moves).toEqual([[0, 'game', 'LASER', 1]]);
    expect(applyMinigameResult(next, hero.id, forged)).toBe(next);
    expect(applyMinigameResult(m, foes[0].id, forged)).toBe(m);
    expect(applyMinigameResult(base, hero.id, forged)).toBe(base);
    expect(applyMinigameResult(m, hero.id, { ...forged, quality: 0.2 })).toBe(m);
  });

  it('toda nota que os mini-games dão volta igual do registro', () => {
    const rng = makeRng(5);
    for (let i = 0; i < 600; i++) {
      const setup = { seed: `s${i}`, pointer: i % 2 ? 'touch' : 'mouse', skill: 50 + rng() * 45, intensity: rng() } as const;
      const flick = createFlickChallenge(setup), spray = createSprayChallenge(setup), hold = createHoldChallenge(setup, i % 3 ? 'DEFUSE_NINJA' : 'POP_FLASH');
      const wide = rng() * 0.2, off = rng() * 0.3;
      for (const r of [
        scoreFlick(flick, i % 7 ? { x: flick.target.x + wide - 0.1, y: flick.target.y, atMs: flick.ringMs + (rng() - 0.5) * 700 } : null),
        scoreSpray(spray, spray.guide.map((p) => ({ ...p, x: p.x + (rng() - 0.5) * off, y: p.y + (rng() - 0.5) * off }))),
        scoreHold(hold, 0, i % 5 ? hold.holdMs + (rng() - 0.5) * 1600 : null),
      ]) {
        const { kind, grade, quality, kills, success, feat } = r;
        expect(resultFrom(kind, grade, quality)).toEqual({ kind, grade, quality, kills, success, feat });
      }
    }
  });

  it('voltar do save entra uma vez por passo', () => {
    const m = { ...start(), proof: { token: 't', steps: 40, moves: [] } }, back = reopened(m);
    expect(back.proof!.moves).toEqual([[40, 'load']]);
    expect(reopened(back)).toBe(back);
    expect(reopened(start()).proof!.moves).toEqual([]);
  });
});
