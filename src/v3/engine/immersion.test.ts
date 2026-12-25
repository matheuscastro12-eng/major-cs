import { afterEach, describe, expect, it, vi } from 'vitest';
import * as sound from '../audio/soundEngine.ts';
import { createInitialCareerState } from '../data/initialState.ts';
import { MAP_UNIT_POSITIONS } from '../data/maps.ts';
import type { CoachTimeoutSpeech, LiveMatchState, LivePlan, LiveUnit, MapMeta, VenueContext } from '../types.ts';
import { createFmCareer, startFmCareerMatch } from './career/fmCareer.ts';
import {
  applyCoachSpeech, applyLiveQuickCall, applyScriptedKills, applyTacticalTimeout, arenaTiltFactor, computeHltvPostMatchSummary,
  createLiveMatch, createLiveMatchFromLineups, emotionalStateOf, estimateRoundWinProbability, PLANT_SECONDS, tickLiveMatch,
} from './liveMatch.ts';
import { createSoloCareer, createSoloMatch } from './solo/soloCareer.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const meta = metaFiles['/public/maps3d/de_mirage_meta.json'];
const SPAWN = { originLandmark: 'TSpawn', targetLandmark: 'TSpawn', progress: 1, route: [] };
const arena: VenueContext = { venueId: 'rio', arenaLabel: 'Farmasi Arena', city: 'Rio de Janeiro', crowdSize: 15000, pressure: 'MAXIMA' };

const start = (venueContext?: VenueContext, seed = 3): LiveMatchState => {
  const base = createLiveMatch(createInitialCareerState(), 'de_mirage', { startRound: 1, seed });
  const line = (u: LiveUnit, i: number) => ({ id: u.id, nick: u.nick, role: u.role, skill: 85, age: i % 2 ? 19 : 28 });
  return createLiveMatchFromLineups({
    id: `imersao-${seed}`, mapId: 'de_mirage', opponent: base.opponent, stageLabel: 'TESTE',
    user: base.units.slice(0, 5).map(line), rival: base.units.slice(5).map(line), userMorale: 70, startRound: 1, seed, venueContext,
  });
};
const mapUnits = (m: LiveMatchState, change: (u: LiveUnit, i: number) => Partial<LiveUnit>): LiveMatchState =>
  ({ ...m, units: m.units.map((u, i) => ({ ...u, ...change(u, i) })) });
function play(match: LiveMatchState, stop: (m: LiveMatchState) => boolean, maxSec = 6000) {
  let m = match;
  for (let t = 0; t < maxSec && !stop(m); t++) m = tickLiveMatch(m, 1, meta);
  expect(stop(m)).toBe(true);
  return m;
}
/** Todos colados no spawn TR: um lado imbatível contra o outro com 1 de HP. */
const slaughter = (m: LiveMatchState, heroes: number) => mapUnits(m, (_, i) => ({
  ...SPAWN, ...(i < 5 ? { alive: i < heroes, hp: i < heroes ? 100 : 0, skill: 100, hasC4: i === 0, weapon: 'AK-47' as const } : { hp: 1, skill: 1 }),
}));

describe('psicologia', () => {
  it('pressão pesa no novato, alivia o veterano e é neutra sem arena', () => {
    expect(arenaTiltFactor(19, arena)).toBeGreaterThan(arenaTiltFactor(22, arena));
    expect(arenaTiltFactor(28, arena)).toBeLessThan(arenaTiltFactor(22, arena));
    expect(arenaTiltFactor(19, { ...arena, pressure: 'BAIXA' })).toBe(1);
    expect(arenaTiltFactor(19, undefined)).toBe(1);
  });

  it('na mesma derrota, o novato perde mais tilt que o veterano', () => {
    const m = mapUnits(start(arena), (_, i) => (i < 5 ? { alive: false, hp: 0, hasC4: false } : {}));
    const [veteran, rookie] = tickLiveMatch(m, 0.2, meta).units;
    expect([veteran.age, rookie.age]).toEqual([28, 19]);
    expect(rookie.tilt).toBeLessThan(veteran.tilt);
    expect(veteran.tilt).toBeLessThan(0);
  });

  it('tilt fica em -100..100 e casa com o estado emocional numa partida inteira', () => {
    const end = play(start(arena), (m) => {
      for (const u of m.units) {
        expect(Math.abs(u.tilt)).toBeLessThanOrEqual(100);
        expect(u.emotionalState).toBe(emotionalStateOf(u.tilt));
      }
      return m.finished;
    });
    expect(end.units.some((u) => u.tilt > 0)).toBe(true);
    expect(end.units.some((u) => u.tilt < 0)).toBe(true);
  });

  it('cada fala do coach tem efeito próprio, uma vez por round e só no nosso time', () => {
    const m = mapUnits(start(), (_, i) => ({ tilt: i === 0 ? -60 : 50 }));
    const speak = (s: CoachTimeoutSpeech, level = 0) => applyCoachSpeech(m, s, level);
    expect(speak('ACALMAR').units[0].tilt).toBeGreaterThan(-30);
    expect(speak('ACALMAR', 5).units[0].tilt).toBeGreaterThan(speak('ACALMAR').units[0].tilt);
    expect(speak('MOTIVAR').units[1].tilt).toBeGreaterThan(50);
    expect(speak('AJUSTE_FRIO').units[1].tilt).toBe(25);
    // Índice 0 tem 28 anos, índice 1 tem 19.
    expect(speak('COBRAR').units[0].tilt).toBeGreaterThan(-60);
    expect(speak('COBRAR').units[1].tilt).toBeLessThan(50);
    expect(speak('MOTIVAR').units[6].tilt).toBe(50);
    expect(speak('MOTIVAR').userMorale).toBeGreaterThan(m.userMorale);
    expect(speak('AJUSTE_FRIO').coachSpeechBonus).toBeGreaterThan(0);
    const once = speak('MOTIVAR');
    expect(applyCoachSpeech(once, 'MOTIVAR')).toBe(once);
    expect(m.units[0].tilt).toBe(-60);
  });

  it('o bônus da fala expira', () => {
    const m = play(applyCoachSpeech(start(), 'ACALMAR'), (x) => x.round >= 4);
    expect(m).toMatchObject({ coachSpeechBonus: 0, coachSpeechRounds: 0 });
  });
});

describe('chamadas rápidas', () => {
  const alive = (m: LiveMatchState) => m.units.filter((u) => u.side === 'TR' && u.alive).length;
  const lastStop = (u: LiveUnit) => u.route.at(-1) ?? u.targetLandmark;
  const { siteB } = MAP_UNIT_POSITIONS.de_mirage;

  it('ROTACIONAR troca o bomb do TR; FAKE deixa dois fazendo barulho', () => {
    const m: LiveMatchState = { ...start(), targetSite: 'A' };
    const rotate = applyLiveQuickCall(m, 'TR', 'ROTACIONAR');
    expect(rotate).toMatchObject({ targetSite: 'B', roundPhase: 'execute' });
    expect(rotate.units.slice(0, 5).map(lastStop)).toEqual(Array(5).fill(siteB));
    const fake = applyLiveQuickCall(m, 'TR', 'FAKE');
    // Os dois da isca param na porta do A, sem entrar.
    expect(fake.calls!.at(-1)!.orders.filter((o) => o.duty === 'BAIT')).toHaveLength(2);
    expect(fake.units.slice(0, 5).filter((u) => lastStop(u) === siteB)).toHaveLength(3);
    expect(lastStop(fake.units.find((u) => u.hasC4)!)).toBe(siteB);
    expect(m.targetSite).toBe('A');
  });

  it('SAVE recua e segura o time no spawn até o fim do round', () => {
    // CT longe, para o round chegar ao fim do tempo sem combate.
    const quiet = mapUnits(start(), (u) => (u.side === 'CT' ? { originLandmark: 'Truck', targetLandmark: 'Truck', progress: 1, route: [] } : {}));
    const later = tickLiveMatch(applyLiveQuickCall(quiet, 'TR', 'SAVE'), 100, meta);
    expect(later).toMatchObject({ round: 1, c4State: 'carried', roundPhase: 'execute' });
    expect(alive(later)).toBe(5);
    expect(later.units.filter((u) => u.side === 'TR' && u.alive).every((u) => lastStop(u) === 'TSpawn')).toBe(true);
    expect(later.liveComms.some((c) => c.speaker === 'IGL' && c.text.includes('Save'))).toBe(true);
  });

  it('todas valem para os dois lados, e entre rounds nada muda', () => {
    for (const side of ['TR', 'CT'] as const) {
      for (const call of ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', 'SAVE'] as const) {
        const m = applyLiveQuickCall(start(), side, call);
        expect(m.quickCall).toEqual({ side, call });
        play(m, (x) => x.roundLog.length > 0, 300);
        const planted = createLiveMatch(createInitialCareerState());
        play(applyLiveQuickCall(planted, side, call), (x) => x.roundLog.length > 0, 300);
      }
    }
    const ended: LiveMatchState = { ...start(), roundPhase: 'ended' };
    expect(applyLiveQuickCall(ended, 'TR', 'FAKE')).toBe(ended);
  });
});

describe('narração, replay e resumo', () => {
  it('ACE vira clipe com os cinco abates e frames em ordem', () => {
    const m = play(slaughter(start(arena), 1), (x) => x.roundLog.length > 0, 60);
    expect(m.roundLog[0].winnerSide).toBe('TR');
    const [clip] = m.highlights;
    expect(clip).toMatchObject({ kind: 'ACE', playerId: m.units[0].id, side: 'TR', mapId: 'de_mirage' });
    expect(clip.kills).toHaveLength(5);
    expect(clip.frames.length).toBeGreaterThan(1);
    expect(clip.frames.map((f) => f.t)).toEqual(clip.frames.map((f) => f.t).toSorted((a, b) => a - b));
    expect(clip.frames[0].units).toHaveLength(10);
    // O último frame mostra o quinto abate.
    expect(clip.frames.at(-1)!.units.slice(5).every((u) => u[3] === 0)).toBe(true);
    expect(m.liveComms.some((c) => c.text.includes('ACE') || c.text.includes('Os cinco'))).toBe(true);
    expect(m.liveComms.some((c) => c.speaker === 'TORCIDA')).toBe(true);
  });

  it('1vX vencido conta como clutch e sobe o tilt', () => {
    const base = slaughter(start(arena), 1);
    const m = play({ ...base, clutch: { unitId: base.units[0].id, against: 2 }, units: base.units.map((u, i) => (i > 6 ? { ...u, alive: false, hp: 0 } : u)) },
      (x) => x.roundLog.length > 0, 60);
    expect(m.highlights[0]).toMatchObject({ kind: 'CLUTCH', label: expect.stringContaining('1v2') });
    expect(m.units[0].stats.clutchesWon).toBe(1);
    expect(m.units[0].tilt).toBeGreaterThan(25);
  });

  it('narra plant, timeout, eco vencida, anti-strat e map point', () => {
    const said = (m: LiveMatchState) => m.liveComms.map((c) => c.text).join(' | ');
    expect(said(applyTacticalTimeout(start(), 'mirage-exec-a'))).toMatch(/Timeout|Pausa/);
    expect(said(play({ ...slaughter(start(), 2), ecoSide: 'TR' }, (x) => x.roundLog.length > 0, 60))).toMatch(/eco/i);
    const last = play({ ...slaughter(start(), 2), round: 12, scoreTR: 11, scoreCT: 0 }, (x) => x.round === 13, 60);
    expect(said(last)).toMatch(/Map point/i);
    const site = MAP_UNIT_POSITIONS.de_mirage.siteA;
    const plant = mapUnits({ ...start(), roundPhase: 'execute', targetSite: 'A', ctRotated: true, executeAtClockSec: 115 }, (u) => {
      const at = u.hasC4 ? site : u.side === 'TR' ? 'TSpawn' : 'Truck';
      return { originLandmark: at, targetLandmark: at, progress: 1, route: [] };
    });
    expect(said(tickLiveMatch(plant, 3.6, meta))).toMatch(/planta/i);
    const base = start();
    const anti = createLiveMatchFromLineups({
      id: 'x', mapId: 'de_mirage', opponent: base.opponent, stageLabel: 'T', user: base.units.slice(0, 5), rival: base.units.slice(5),
      userMorale: 70, startRound: 1, antiStrat: { label: 'Stack no bomb A', bonus: 5 },
    });
    expect(said(anti)).toContain('Stack no bomb A');
    expect(anti.antiStratBonus).toBe(5);
  });

  it('partida inteira: limites de tamanho, resumo coerente e save pequeno', () => {
    const m = play(start(arena, 11), (x) => x.finished);
    expect(m.liveComms.length).toBeLessThanOrEqual(40);
    expect(new Set(m.liveComms.map((c) => c.id)).size).toBe(m.liveComms.length);
    expect(m.highlights.length).toBeLessThanOrEqual(8);
    // O replay tem de mostrar a jogada inteira, mesmo em round longo. O quadro guarda o tempo com duas casas.
    for (const clip of m.highlights) {
      expect(clip.frames[0].t).toBeLessThanOrEqual(clip.kills[0]?.t ?? Infinity);
      expect(clip.frames.at(-1)!.t).toBeGreaterThanOrEqual((clip.kills.at(-1)?.t ?? 0) - 0.01);
    }
    expect(JSON.stringify(m).length).toBeLessThan(250_000);
    const { players, mvp, rounds, winner } = computeHltvPostMatchSummary(m);
    expect(players).toHaveLength(10);
    expect(rounds).toBe(m.roundLog.length);
    expect(mvp.team).toBe(winner);
    expect(players.reduce((s, p) => s + p.kdDiff, 0)).toBe(0);
    for (const p of players) {
      expect(p.kast).toBeLessThanOrEqual(100);
      expect(p.hsPercent).toBeLessThanOrEqual(100);
      expect(p.adr).toBeLessThan(220);
      expect(p.rating).toBeGreaterThanOrEqual(0);
      expect(p.rating).toBeLessThan(3.5);
    }
    const average = players.reduce((s, p) => s + p.rating, 0) / 10;
    expect(average).toBeGreaterThan(0.75);
    expect(average).toBeLessThan(1.35);
  });

  it('partida salva antes destes campos continua andando', () => {
    const old = structuredClone(createLiveMatch(createInitialCareerState())) as unknown as Record<string, unknown>;
    for (const key of ['liveComms', 'antiStratBonus', 'highlights', 'replayBuffer', 'roundKills', 'roundElapsedSec', 'commSeq', 'coachSpeechBonus', 'psychologistLevel', 'quickCall', 'clutch']) delete old[key];
    for (const u of old.units as Record<string, unknown>[]) for (const key of ['tilt', 'emotionalState', 'stats']) delete u[key];
    expect(estimateRoundWinProbability(old as unknown as LiveMatchState)).toBeGreaterThan(0);
    const m = play(old as unknown as LiveMatchState, (x) => x.roundLog.length > 1, 400);
    expect(m.units.every((u) => Number.isFinite(u.tilt) && Number.isFinite(u.hp))).toBe(true);
  });
});

describe('o IGL no rádio', () => {
  const said = (m: LiveMatchState) => m.liveComms.filter((c) => c.speaker === 'IGL').map((c) => c.text);
  const ours = (m: LiveMatchState) => m.units.filter((u) => u.side === m.userSide);
  const theirs = (m: LiveMatchState) => m.units.filter((u) => u.side !== m.userSide);
  const matches: [string, LiveMatchState][] = [
    ['no Solo, com o atleta de IGL', createSoloMatch(createSoloCareer({ nick: 'tuiuiu', age: 17, city: 'Santos', role: 'IGL', archetype: 'CEREBRO_IGL', seed: 7 }))!],
    ['no Solo, com o atleta de entry', createSoloMatch(createSoloCareer({ nick: 'tuiuiu', age: 17, city: 'Santos', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed: 7 }))!],
    ['na carreira', startFmCareerMatch({ ...createFmCareer('furia'), week: 12 }).liveMatch!],
  ];

  it.each(matches)('%s, quem sobra sozinho ouve o IGL, e o IGL não fala com ele mesmo', (_, m) => {
    expect(ours(m).some((u) => u.role === 'IGL')).toBe(true);
    for (const last of ours(m)) {
      const alone = applyScriptedKills(m, ours(m).filter((u) => u !== last).map((u, i) => ({ killerId: theirs(m)[i].id, victimId: u.id })));
      expect(alone.clutch?.unitId).toBe(last.id);
      expect(said(alone).filter((text) => text.includes(last.nick))).toEqual(last.role === 'IGL' ? [] : [`Calma, ${last.nick}. Joga com o som, é seu.`]);
    }
  });

  it.each(matches)('%s, a bomba cai com um só de pé: o IGL sozinho não se dá ordem', (_, opened) => {
    const at = MAP_UNIT_POSITIONS[opened.mapId].siteA;
    const carrier = opened.units.find((u) => u.side === 'TR')!;
    for (const userSide of ['TR', 'CT'] as const) {
      for (const last of opened.units.filter((u) => u.side === userSide)) {
        const planter = userSide === 'TR' ? last : carrier;
        const m: LiveMatchState = {
          ...opened, userSide, roundPhase: 'execute', targetSite: 'A', roundClockSec: 40, plantProgressSec: PLANT_SECONDS - 0.01, sim: undefined, liveComms: [],
          units: opened.units.map((u) => ({
            ...u, alive: u.id === last.id || u.side !== userSide, hasC4: u.id === planter.id,
            ...(u.id === planter.id && { originLandmark: at, targetLandmark: at, progress: 1, route: [] }),
          })),
        };
        const next = tickLiveMatch(m, 0.02, metaFiles[`/public/maps3d/${m.mapId}_meta.json`]);
        expect(next.c4State).toBe('planted');
        const line = userSide === 'TR' ? 'Plantou! Fica vivo e deixa eles virem.' : `Só você, ${last.nick}. Escolhe a hora e confia no som.`;
        expect(said(next)).toEqual(last.role === 'IGL' ? [] : [line]);
      }
    }
  });

  it('marcando o craque deles, o IGL fala por si', () => {
    const base = start();
    const line = (u: LiveUnit) => ({ id: u.id, nick: u.nick, role: u.role, skill: 85 });
    const star = theirs(base)[1];
    for (const marker of ours(base)) {
      const plan: LivePlan = { path: 'STAR', starId: star.id, markerId: marker.id, usual: 1.2 };
      const m = createLiveMatchFromLineups({
        id: 'marca', mapId: 'de_mirage', opponent: base.opponent, stageLabel: 'T', user: ours(base).map(line), rival: theirs(base).map(line),
        userMorale: 70, startRound: 1, plan,
      });
      const own = marker.role === 'IGL';
      expect(said(m)).toEqual([own ? `O ${star.nick} é meu o jogo inteiro.` : `${marker.nick}, o ${star.nick} é seu o jogo inteiro.`]);
      const [first] = said(applyScriptedKills(m, [{ killerId: marker.id, victimId: star.id }]));
      expect(first).toBe(own ? `Caiu o ${star.nick}! Agora eles são outro time.` : `Boa, ${marker.nick}! Sem o ${star.nick} eles são outro time.`);
    }
  });
});

describe('som', () => {
  const playAll = () => {
    sound.playC4Beep(10); sound.playKillDink(true); sound.playKillDink(false); sound.playRoundStart(); sound.playRoundEnd(true);
    sound.playRoundEnd(false); sound.playWhiteboardClick(); sound.playCrowdRoar(0.8); sound.playPackReveal('MAJOR FOIL'); sound.playUiTick();
  };
  afterEach(() => { vi.unstubAllGlobals(); sound.setMuted(false); });

  it('sem AudioContext nem localStorage não quebra', () => {
    expect(playAll).not.toThrow();
    expect(sound.c4BeepIntervalSec(40)).toBeGreaterThan(sound.c4BeepIntervalSec(5));
  });

  it('mudo é lembrado no localStorage e impede criar áudio', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    const Context = vi.fn();
    vi.stubGlobal('AudioContext', Context);
    expect(sound.toggleMute()).toBe(true);
    expect(sound.isMuted()).toBe(true);
    expect([...store.values()]).toEqual(['1']);
    playAll();
    expect(Context).not.toHaveBeenCalled();
    expect(sound.toggleMute()).toBe(false);
    expect([...store.values()]).toEqual(['0']);
  });

  it('com áudio, todo som agenda valores válidos', () => {
    const values: number[] = [];
    const param = () => ({ value: 0, setValueAtTime: (v: number, t: number) => values.push(v, t), exponentialRampToValueAtTime: (v: number, t: number) => values.push(v, t), setTargetAtTime: () => undefined });
    const node = (): Record<string, unknown> => ({ gain: param(), frequency: param(), Q: param(), start: (t: number) => values.push(t), stop: (t: number) => values.push(t), connect: (to: unknown) => to });
    const created = vi.fn();
    vi.stubGlobal('AudioContext', class {
      currentTime = 1; sampleRate = 100; state = 'running'; destination = {};
      constructor() { created(); }
      createOscillator = node; createGain = node; createBiquadFilter = node; createBufferSource = node;
      createBuffer = () => ({ getChannelData: () => new Float32Array(200) });
    });
    playAll();
    expect(created).toHaveBeenCalledTimes(1);
    expect(values.length).toBeGreaterThan(80);
    // Rampa exponencial não aceita zero.
    expect(values.every((v) => Number.isFinite(v) && v > 0)).toBe(true);
  });
});
