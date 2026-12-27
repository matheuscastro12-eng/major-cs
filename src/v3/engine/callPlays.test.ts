// As chamadas do livro em campo: quem obedece, para onde vai, e o que nunca pode acontecer com quem recebeu ordem.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { callsView } from '../components/callsView.ts';
import { playsOf } from '../data/plays.ts';
import type { CallRecord, LiveMatchState, MapId, MapMeta, PlayerRole, Side } from '../types.ts';
import { bookBlocker, bookChoices, BOOK_CALLS, CALL_BOOK, DRILL_KEYS } from './callBook.ts';
import { heatOf, obeyOdds } from './callObey.ts';
import { callInForce, noteCall, openCall } from './calls.ts';
import { callLines, callName, callTag } from './callStory.ts';
import { Ground } from './cs/ground.ts';
import type { Stage } from './cs/state.ts';
import { EngineWorld } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import { applyLiveQuickCall, createLiveMatchFromLineups, findPath, tickLiveMatch } from './liveMatch.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const drills = (level: number) => Object.fromEntries(DRILL_KEYS.map((key) => [key, level]));
const start = (mapId: MapId, seed: number, level?: number): LiveMatchState =>
  createLiveMatchFromLineups({ id: `p${seed}`, mapId, seed, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1, ...(level !== undefined && { board: { drills: drills(level) } }) } as never);
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
const metaOf = (mapId: MapId): MapMeta => JSON.parse(readFileSync(`public/maps3d/${mapId}_meta.json`, 'utf8')) as MapMeta;
const staged = (mapId: MapId): MapMeta => {
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file(`${mapId}_engine.bin`)))), trianglesOf(file(`${mapId}.bin`)));
  return { ...metaOf(mapId), stage: { world, ground: new Ground(world, mapId) } as Stage };
};
/** Joga este round até o fim dele, ou até `stop`. Mais que isto de passos é round travado. */
function play(m: LiveMatchState, meta: MapMeta, stop: (m: LiveMatchState) => boolean = () => false, each: (m: LiveMatchState) => void = () => {}): LiveMatchState {
  const step = meta.stage ? 0.1 : 0.2, { round } = m;
  for (let k = 0; k < 240 / step; k++) {
    if (m.round !== round || m.roundPhase === 'ended' || stop(m)) return m;
    m = tickLiveMatch(m, step, meta);
    each(m);
  }
  throw new Error(`O round ${round} não acabou`);
}
const nextRound = (m: LiveMatchState, meta: MapMeta): LiveMatchState => {
  const { round } = m;
  while (m.round === round && !m.finished) m = tickLiveMatch(m, 0.5, meta);
  return m;
};

/** O round mudou neste mesmo passo? */
const fresh = (m: LiveMatchState): boolean => m.c4State === 'planted' && m.c4TimerSec > 39.5;

describe('chamada do livro em campo', () => {
  it('qualquer uma, em qualquer mapa e hora: ninguém recebe caminho que não existe, e o round acaba', () => {
    const seen = new Set<string>();
    let seed = 0;
    for (const mapId of ['de_mirage', 'de_nuke', 'de_ancient', 'de_inferno'] as const) {
      const meta = metaOf(mapId);
      for (let i = 0; i < 14; i++) {
        seed++;
        let m = start(mapId, seed);
        for (let r = 0; r < 3; r++) {
          const side: Side = (seed + r) % 2 ? 'TR' : 'CT', late = seed % 4 === 0 && side === 'TR', at = 3 + ((seed * 7 + r * 13) % 45);
          m = play(m, meta, (x) => (late ? x.c4State === 'planted' : x.roundElapsedSec >= at));
          const choices = m.roundPhase === 'ended' ? [] : bookChoices(m, side).filter((c) => !bookBlocker(m, side, c.call, c.site));
          // A que ainda não saiu passa na frente.
          const pick = choices.find((c) => !seen.has(c.id)) ?? choices[seed % Math.max(1, choices.length)];
          if (pick) {
            const id = m.calls?.length ?? 0;
            m = applyLiveQuickCall(m, side, pick.call, pick.site);
            expect(m.calls!.length, pick.id).toBe(id + 1);
            seen.add(pick.id);
            expect(callName(openCall(m, side)!).key).toMatch(/^calls\./);
          }
          m = play(m, meta, undefined, (x) => {
            for (const u of x.units) for (const [a, b] of [u.targetLandmark, ...u.route].map((k, n, all) => [n ? all[n - 1] : u.originLandmark, k])) if (a !== b) expect(findPath(mapId, a, b).length, `${pick?.id} ${mapId} ${a} ${b}`).toBeGreaterThan(0);
          });
          m = nextRound(m, meta);
        }
      }
    }
    expect([...new Set([...seen].map((id) => id.replace(/_[AB]$/, '')))].length).toBeGreaterThanOrEqual(13);
  });

  it('na engine, os que saem chegam ao posto pedido', () => {
    const meta = staged('de_mirage');
    let [sent, there] = [0, 0];
    for (let seed = 1; seed <= 8; seed++) {
      let m = play(start('de_mirage', seed, 100), meta, (x) => x.roundElapsedSec > 6);
      m = applyLiveQuickCall(m, 'CT', 'INFO');
      const orders = openCall(m, 'CT')!.orders.filter((o) => o.duty === 'POST');
      const met = new Set<string>(), lost = new Set<string>();
      play(m, meta, (x) => x.roundElapsedSec > 40, (x) => { for (const o of orders) if (x.units.some((u) => u.id === o.unitId && u.targetLandmark === o.to && u.progress > 0.9)) met.add(o.unitId); for (const o of openCall(x, 'CT')?.orders ?? []) if (openCall(x, 'CT')!.stage || openCall(x, 'CT')!.doneAt !== undefined || !x.units.find((u) => u.id === o.unitId)!.alive) lost.add(o.unitId); });
      // Quem caiu, brigou no caminho ou foi chamado de volta não conta.
      const free = orders.filter((o) => met.has(o.unitId) || !lost.has(o.unitId));
      sent += free.length;
      there += met.size;
    }
    expect(sent).toBeGreaterThan(8);
    expect(there / sent).toBeGreaterThan(0.6);
  }, 60_000);

  it('ordem que ainda não saiu morre com a chamada: ninguém larga o round de agora por ela', () => {
    let lost = 0;
    for (const mapId of ['de_mirage', 'de_nuke'] as const) for (let seed = 1; seed <= 24; seed++) {
      const meta = metaOf(mapId), side: Side = seed % 4 ? 'CT' : 'TR', call = side === 'TR' ? 'ROTACIONAR' : (['CRUZADO', 'ROTACIONAR', 'CEDER', 'CACAR_ECO'] as const)[seed % 4];
      const m = play(start(mapId, seed, 0), meta, (x) => x.roundElapsedSec > 12 + (seed % 5) * 9);
      if (m.roundPhase === 'ended') continue;
      const wide = side === 'CT' && seed % 2 ? (m.targetSite === 'A' ? 'B' : 'A') : 'A';
      play(applyLiveQuickCall(m, side, call, side === 'CT' ? wide : undefined), meta, undefined, (x) => {
        const c = openCall(x, side);
        if (!c || x.roundPhase === 'ended') return;
        lost += c.orders.filter((o) => o.lost).length;
        const over = c.doneAt !== undefined || (x.c4State === 'planted' && !c.planted) || (side === 'CT' && x.ctRotated && c.site !== null && c.site !== x.targetSite);
        // O passo em que o round vira ainda não passou pelas chamadas.
        if (over && x.roundElapsedSec - c.at > 1 && !fresh(x)) expect(c.orders.some((o) => o.way), `${mapId} ${seed} ${c.call}`).toBe(false);
      });
    }
    expect(lost).toBeGreaterThan(0);
  });

  it('rodar no primeiro barulho não tira ninguém do posto antes dele, e depois manda quem sobra no outro bomb', () => {
    const meta = staged('de_mirage');
    let [quiet, sent] = [0, 0];
    for (let seed = 1; seed <= 6 && !(quiet && sent); seed++) {
      const m = applyLiveQuickCall(play(start('de_mirage', seed, 90), meta, (x) => x.roundElapsedSec > 5), 'CT', 'ROTACAO_CEDO');
      if (!openCall(m, 'CT')!.stage) { quiet++; expect(openCall(m, 'CT')!.orders.every((o) => o.duty === 'HOLD')).toBe(true); }
      if (!openCall(m, 'CT')!.stage) expect(callLines(m, openCall(m, 'CT')!).map((l) => l.key)).toContain('live.callNoise');
      const over = play(m, meta);
      const going = openCall(over, 'CT')!.orders.filter((o) => o.duty === 'GO');
      expect(going.length).toBeLessThanOrEqual(2);
      sent += going.length;
    }
    expect(quiet).toBeGreaterThan(0);
    expect(sent).toBeGreaterThan(0);
  }, 60_000);

  it('no online só aparecem as quatro de sempre; contra a máquina, o livro inteiro', () => {
    const m = { ...play(start('de_mirage', 4), metaOf('de_mirage'), (x) => x.roundElapsedSec > 10), userSide: 'CT' as const };
    expect(callsView(m, false, true, false)).toMatchObject({ more: 0, book: null });
    expect(callsView(m, false, true).book!.length).toBeGreaterThan(5);
  });

  it('com a defesa já rodada, a chamada que não faria nada não sai', () => {
    const m = { ...play(start('de_mirage', 4), metaOf('de_mirage'), (x) => x.roundElapsedSec > 10), ctRotated: true, targetSite: 'A' as const };
    expect(bookBlocker(m, 'CT', 'ROTACAO_CEDO')).toBe('TIME');
    expect(bookBlocker(m, 'CT', 'CRUZADO', 'B')).toBe('TIME');
    expect(bookBlocker(m, 'CT', 'CRUZADO', 'A')).toBeNull();
    expect(bookBlocker({ ...m, ctRotated: false }, 'CT', 'ROTACAO_CEDO')).toBeNull();
  });

  it('cruzar a mira não puxa quem está trocando tiro', () => {
    const m = play(start('de_mirage', 6, 100), metaOf('de_mirage'), (x) => x.roundElapsedSec > 12);
    const [tr, ct] = (['TR', 'CT'] as const).map((side) => m.units.findIndex((u) => u.side === side && u.alive));
    for (const site of ['A', 'B'] as const) {
      const after = applyLiveQuickCall({ ...m, contacts: [{ ...(m.contacts?.[0] ?? {}), tr, ct }] as never }, 'CT', 'CRUZADO', site);
      expect(openCall(after, 'CT')!.orders.find((o) => o.unitId === m.units[ct].id)!.duty).toBe('HOLD');
    }
  });

  it('jogada torta do técnico, chamadas soltas e o save reaberto no meio do round: a partida segue igual e acaba', () => {
    const meta = staged('de_mirage'), gist = (m: LiveMatchState) => JSON.stringify([m.rngState, m.roundLog, m.calls, m.units.map((u) => [u.hp, u.targetLandmark, u.route]), m.sim?.bots.map((b) => [b.x, b.y, b.z])]);
    const own = playsOf('de_mirage', 'TR').slice(0, 2).map((p, k) => {
      const ways = Object.values(p.men), men = k ? ways.map(() => ways[0]) : ways.map((way) => way.slice(0, 1)).reverse();
      return { ...p, id: `own-t${k}`, men: Object.fromEntries(Object.keys(p.men).map((role, i) => [role, men[i]])) as typeof p.men };
    });
    let m: LiveMatchState = { ...start('de_mirage', 9, 20), board: { plays: own.map(({ id }) => ({ id, mastery: 'RAW' as const })), own, drills: drills(20) } as never };
    for (let r = 0; r < 3; r++) {
      const side: Side = r % 2 ? 'CT' : 'TR';
      m = play(m, meta, (x) => x.roundElapsedSec > 6 + r * 12);
      const [pick] = m.roundPhase === 'ended' ? [] : bookChoices(m, side).filter((c) => !bookBlocker(m, side, c.call, c.site)).slice(r);
      if (pick) m = applyLiveQuickCall(m, side, pick.call, pick.site);
      const [on, again] = [m, JSON.parse(JSON.stringify(m)) as LiveMatchState].map((x) => nextRound(play(x, meta), meta));
      expect(gist(again)).toBe(gist(on));
      // No meio do mapa a jogada some do quadro.
      m = r === 1 ? { ...on, board: { ...on.board!, own: [] } } : on;
    }
  }, 60_000);

  it('chamar com o treino da carreira não muda nada em quem não chama', () => {
    const meta = metaOf('de_mirage');
    const gist = (m: LiveMatchState) => JSON.stringify([m.rngState, m.roundLog, m.units.map((u) => [u.hp, u.money, u.weapon])]);
    for (let seed = 1; seed <= 3; seed++) {
      let [a, b] = [start('de_mirage', seed), start('de_mirage', seed, 90)];
      for (let r = 0; r < 4; r++) {
        a = nextRound(play(a, meta), meta);
        b = nextRound(play(b, meta), meta);
      }
      expect(gist(a)).toBe(gist(b));
    }
  });

  it('a mesma semente e a mesma chamada dão a mesma partida', () => {
    const meta = metaOf('de_inferno');
    const run = () => {
      const m = applyLiveQuickCall(play(start('de_inferno', 5, 40), meta, (x) => x.roundElapsedSec > 12), 'TR', 'EXECUTAR', 'B');
      return JSON.stringify([m.calls, play(m, meta).roundLog]);
    };
    expect(run()).toBe(run());
  });
});

describe('quem obedece', () => {
  const man = { comms: 78, mental: 78, tilt: 0, star: false }, room = { drill: 50, igl: 80, morale: 70, pressure: 0 };
  it('treino, comunicação, IGL vivo, moral e tilt encurtam ou alongam a saída', () => {
    const base = obeyOdds(man, room);
    expect(obeyOdds({ ...man, bond: 6 }, room).delay).toBeLessThan(base.delay);
    expect(obeyOdds({ ...man, bond: -6 }, room).delay).toBeGreaterThan(base.delay);
    expect(obeyOdds(man, { ...room, drill: 95 }).delay).toBeLessThan(base.delay);
    for (const worse of [obeyOdds({ ...man, comms: 50 }, room), obeyOdds({ ...man, tilt: -60 }, room), obeyOdds(man, { ...room, igl: 35 }), obeyOdds(man, { ...room, morale: 10 }), obeyOdds(man, { ...room, pressure: 6 })]) {
      expect(worse.delay).toBeGreaterThan(base.delay);
      expect(worse.deaf).toBeGreaterThanOrEqual(base.deaf);
    }
    expect(obeyOdds({ ...man, star: true }, { ...room, drill: 10 }).stubborn).toBeGreaterThan(0);
    expect(base.stubborn).toBe(0);
  });

  it('time cru falha mais que time ensaiado, e a etiqueta conta por quê', () => {
    const meta = metaOf('de_mirage');
    const missed = (level: number) => {
      let count = 0;
      for (let seed = 1; seed <= 24; seed++) {
        const m = applyLiveQuickCall(play(start('de_mirage', seed, level), meta, (x) => x.roundElapsedSec > 10), 'TR', 'CONTATO', 'A');
        const call = openCall(m, 'TR')!;
        for (const o of call.orders) {
          const slow = o.way !== undefined || o.mood === 'STUBBORN';
          if (slow && o.mood !== 'NOW' && m.userSide === 'TR') expect(callTag(m, m.units.find((u) => u.id === o.unitId)!)?.key).toMatch(/^live\.tag(Late|Duel|Deaf|Stubborn)$/);
          if (o.mood === 'DEAF' || o.mood === 'STUBBORN' || o.mood === 'LATE') count++;
        }
      }
      return count;
    };
    expect(missed(5)).toBeGreaterThan(missed(95) * 2);
  });
});

describe('o rival aprende', () => {
  const call = (round: number, more: Partial<CallRecord> = {}) => ({ id: `c${round}`, round, side: 'TR', call: 'EXECUTAR', site: 'A', orders: [], fooled: [], ...more }) as unknown as CallRecord;
  it('repetir esquenta, variar e esperar esfria, e o bomb conta', () => {
    const m = { ...start('de_mirage', 1), round: 5 };
    const heat = (calls: CallRecord[]) => heatOf({ ...m, calls }, 'TR', 'EXECUTAR', 'A');
    expect(heat([call(4)])).toBeLessThan(0.5);
    expect(heat([call(2), call(3), call(4)])).toBeGreaterThan(0.6);
    expect(heat([call(1), call(2)])).toBeLessThan(heat([call(3), call(4)]));
    expect(heat([call(3, { site: 'B' }), call(4, { site: 'B' })])).toBe(0);
  });
});

describe('o que a tela conta', () => {
  it('no fim do round diz a troca que veio depois dela, e se eles já sabiam', () => {
    const meta = metaOf('de_mirage');
    const m = applyLiveQuickCall(play(start('de_mirage', 3), meta, (x) => x.roundElapsedSec > 10), 'TR', 'EXECUTAR', 'A');
    const over = play(m, meta), record = openCall(over, 'TR')!;
    expect(record.swing).toBeDefined();
    const keys = (r: CallRecord) => callLines(over, r).map((l) => l.key);
    expect(keys(record).some((k) => k.startsWith('live.why.'))).toBe(true);
    expect(keys({ ...record, won: false, heat: 1 })).toEqual(expect.arrayContaining(['live.callKnown', 'live.why.known']));
  });
  it('acabada a chamada, o time volta ao que faz sozinho', () => {
    const m = applyLiveQuickCall(play(start('de_mirage', 3), metaOf('de_mirage'), (x) => x.roundElapsedSec > 5), 'CT', 'INFO');
    expect(callInForce(m, 'CT')).toBe('INFO');
    noteCall(m, openCall(m, 'CT')!.id, { doneAt: m.roundElapsedSec });
    expect(callInForce(m, 'CT')).toBeNull();
  });
  it('cada chamada do livro é de um lado só', () => {
    const m = play(start('de_mirage', 2), metaOf('de_mirage'), (x) => x.roundElapsedSec > 5);
    for (const call of BOOK_CALLS) {
      const wrong = CALL_BOOK[call].side === 'TR' ? 'CT' : 'TR';
      expect(applyLiveQuickCall(m, wrong, call, 'A')).toBe(m);
    }
  });
});
