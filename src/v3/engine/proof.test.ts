// O que faz o servidor e o navegador chegarem à mesma partida: contas iguais em todo lugar, e o registro das decisões.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../engine/rng.ts';
import * as exact from './exact.ts';
import { applyGuide, applyLiveQuickCall, applyTacticalTimeout, pausesLeft } from './liveMatch.ts';
import {
  applyMinigameResult, clutchOffer, createClutchChallenge, createFlickChallenge, createHoldChallenge, createSprayChallenge, flickMarks, holdMarks, scoreFlick, scoreHold, scorePlay,
  scoreSpray, sprayMarks,
} from './minigames/matchMinigames.ts';
import type { MinigamePlay, PointerKind } from './minigames/matchMinigames.ts';
import { readProof } from './matchReplay.ts';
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

  /** Um clutch de AK na mão da pessoa. */
  const clutch = (over: Partial<LiveMatchState['units'][number]> = {}) => {
    const base = start(), hero = base.units[0];
    const m: LiveMatchState = {
      ...base, clutch: { unitId: hero.id, against: 5 }, units: base.units.map((u, i) => (i === 0 ? { ...u, weapon: 'AK-47', ...over } : i < 5 ? { ...u, alive: false, hp: 0 } : u)),
    };
    return { base, m, hero, foes: base.units.slice(5) };
  };
  const perfect = (m: LiveMatchState): MinigamePlay => {
    const game = createClutchChallenge(m, clutchOffer(m)!, 'mouse')!;
    return { pointer: 'mouse', aspect: 1, marks: game.kind === 'SPRAY' ? sprayMarks(game, game.guide) : game.kind === 'FLICK' ? flickMarks({ ...game.target, atMs: game.ringMs }) : holdMarks(0, game.holdMs) };
  };

  it('o mini-game só entra no clutch oferecido, uma vez, e com a nota do gesto', () => {
    const { base, m, hero, foes } = clutch(), play = perfect(m);
    expect(clutchOffer(m)).toEqual({ unitId: hero.id, kind: 'SPRAY' });
    const forged = { kind: 'SPRAY', grade: 'LASER', quality: 1, kills: 5, success: true, feat: 'NOSCOPE', play } as const, next = applyMinigameResult(m, hero.id, forged);
    expect(next.units.slice(5).filter((u) => !u.alive)).toHaveLength(2);
    expect(next.feats).toBeUndefined();
    expect(next.proof!.moves).toEqual([[0, 'game', 'mouse', 1, play.marks]]);
    expect(applyMinigameResult(next, hero.id, forged)).toBe(next);
    expect(applyMinigameResult(m, foes[0].id, forged)).toBe(m);
    expect(applyMinigameResult(base, hero.id, forged)).toBe(base);
  });

  it('nota inventada não vale: sem gesto nada entra, e com um gesto ruim vale o gesto', () => {
    const { m, hero } = clutch(), claim = { kind: 'SPRAY', grade: 'LASER', quality: 1, kills: 2, success: true, feat: null } as const;
    expect(applyMinigameResult(m, hero.id, claim)).toBe(m);
    const still = applyMinigameResult(m, hero.id, { ...claim, play: { pointer: 'mouse', aspect: 1, marks: Array<number>(62).fill(0.5) } });
    expect(still.units.slice(5).every((u) => u.alive)).toBe(true);
    // Gesto de outro mini-game, ou com balas a mais.
    for (const marks of [[1, 2, 3], Array<number>(64).fill(0.5)]) expect(applyMinigameResult(m, hero.id, { ...claim, play: { pointer: 'mouse', aspect: 1, marks } })).toBe(m);
    // O gesto perfeito de outro round erra este: o desenho é sorteado por partida, round e jogador.
    const other = perfect({ ...m, id: 'outra', round: 9 });
    expect(scorePlay(createClutchChallenge(m, clutchOffer(m)!, 'mouse')!, other)!.quality).toBeLessThan(1);
  });

  it('o desafio que o servidor remonta é o da tela, também depois de voltar do save com o clutch aberto', () => {
    for (const weapon of ['AK-47', 'AWP', 'M4A1-S'] as const) {
      const { m } = clutch({ weapon, hp: 37 }), back = reopened({ ...(JSON.parse(JSON.stringify(m)) as LiveMatchState), proof: { token: 't', steps: 40, moves: [] } });
      for (const pointer of ['touch', 'mouse'] as const) expect(createClutchChallenge(back, clutchOffer(back)!, pointer)).toEqual(createClutchChallenge(m, clutchOffer(m)!, pointer));
    }
  });

  it('quem joga limpo recebe a mesma nota de antes, e ela sobrevive à viagem até o servidor', () => {
    const rng = makeRng(5);
    let same = 0, all = 0;
    for (let i = 0; i < 600; i++) {
      const pointer: PointerKind = i % 2 ? 'touch' : 'mouse', aspect = Math.round((0.46 + rng() * 1.6) * 10_000) / 10_000;
      const setup = { seed: `s${i}`, pointer, skill: 50 + rng() * 45, intensity: rng() } as const;
      const flick = createFlickChallenge(setup), spray = createSprayChallenge(setup, i % 3 ? 'AK-47' : 'M4A1-S'), hold = createHoldChallenge(setup, i % 3 ? 'DEFUSE_NINJA' : 'POP_FLASH');
      const tap = i % 7 ? { x: flick.target.x + rng() * 0.2 - 0.1, y: flick.target.y, atMs: flick.ringMs + (rng() - 0.5) * 700 } : null;
      // O dedo a 240 quadros por segundo, solto antes do fim em parte das vezes.
      const off = rng() * 0.2, wave = rng() * 9, end = spray.durationMs * (i % 4 ? 1 : rng());
      const path = Array.from({ length: Math.ceil(end / 4.17) }, (_, k) => {
        const atMs = k * 4.17, g = spray.guide.findLast((p) => p.atMs <= atMs)!;
        return { x: g.x + Math.sin(wave + k / 40) * off, y: g.y + Math.cos(wave + k / 55) * off, atMs };
      });
      const pressed = 40 + rng() * 300, released = i % 5 ? pressed + hold.holdMs + (rng() - 0.5) * 1600 : null;
      for (const [game, before, marks] of [
        [flick, scoreFlick(flick, tap, aspect), flickMarks(tap)], [spray, scoreSpray(spray, path, aspect), sprayMarks(spray, path)], [hold, scoreHold(hold, pressed, released), holdMarks(pressed, released)],
      ] as const) {
        const play = { pointer, aspect, marks }, shown = scorePlay(game, play)!;
        const read = readProof(JSON.parse(JSON.stringify({ steps: 1, moves: [[0, 'game', pointer, aspect, marks]] })))!.moves[0];
        expect(scorePlay(game, { pointer, aspect, marks: read[4] as number[] })).toEqual(shown);
        all++;
        if (shown.grade === before.grade) same++;
        if (game.kind === 'SPRAY') expect(Math.round(100 * Math.abs(shown.quality - before.quality))).toBeLessThanOrEqual(1);
      }
    }
    // Arredondar para 1 ms e 1/10.000 da tela só pode virar a nota de quem estava em cima da linha.
    expect(all - same).toBeLessThanOrEqual(all * 0.005);
  });

  it('registro de mini-game malformado, ou mais deles do que a partida oferece, não é lido', () => {
    const read = (...moves: unknown[]) => readProof({ steps: 9, moves });
    expect(read([0, 'game', 'mouse', 1, []])).not.toBeNull();
    for (const bad of [['LASER', 1], ['caneta', 1, []], ['mouse', 0, []], ['mouse', 1, 'x'], ['mouse', 1, [null]], ['mouse', 1, [1e9]], ['mouse', 1, Array<number>(63).fill(0)]]) expect(read([0, 'game', ...bad])).toBeNull();
    expect(read(...Array.from({ length: 5 }, () => [0, 'game', 'mouse', 1, []]))).toBeNull();
  });

  it('voltar do save entra uma vez por passo', () => {
    const m = { ...start(), proof: { token: 't', steps: 40, moves: [] } }, back = reopened(m);
    expect(back.proof!.moves).toEqual([[40, 'load']]);
    expect(reopened(back)).toBe(back);
    expect(reopened(start()).proof!.moves).toEqual([]);
  });
});
