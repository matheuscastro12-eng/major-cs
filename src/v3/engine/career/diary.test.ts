import { describe, expect, it } from 'vitest';
import type { SaveStorage } from '../storage.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { career, playWeek } from './depth/testKit.ts';

const memory = (value?: unknown): SaveStorage & { text: string | null } => ({
  text: value ? JSON.stringify(value) : null, getItem() { return this.text; }, setItem(_k, v) { this.text = v; },
});
const old = (s: FmCareerState, ...drop: (keyof FmCareerState)[]) => {
  const copy: Partial<FmCareerState> = { ...s };
  for (const k of ['diary', 'competitions', ...drop] as (keyof FmCareerState)[]) delete copy[k];
  return copy;
};
const load = (v: unknown) => F.loadFmCareer(memory(v))!;

describe('diário no save', () => {
  it('carreira nova abre na segunda, sem parada obrigatória', () => {
    const s = career();
    expect([F.getDiary(s).day, F.getAdvanceStops(s), s.inbox.length]).toEqual([0, [], 6]);
  });

  it('save antigo cai no dia certo', () => {
    const s = career();
    expect(F.getDiary(load(old(s))).day).toBe(0);
    expect(F.getDiary(load(old(s, 'hltv', 'depth', 'comms'))).day).toBe(0);
    const live = F.startFmCareerMatch(s);
    expect(F.getDiary(load(old(live))).day).toBe(5);
    expect(load(old(live)).liveMatch!.id).toBe(live.liveMatch!.id);
    const over = { ...live, liveMatch: { ...live.liveMatch!, finished: true } };
    expect(F.getAdvanceStops(load(old(over)))[0].kind).toBe('LIVE');
    const played = playWeek(s, true);
    expect(F.getDiary(load(old(played))).day).toBe(6);
    // Resultado gravado sem o carimbo: não joga de novo.
    expect(F.getAdvanceStops(load({ ...old(played), lastMatchAbsWeek: null })).map((x) => x.kind)).not.toContain('FIXTURE');
  });

  it('não cria carta nem fato ao recarregar, e a segunda migração devolve a mesma referência', () => {
    const s = career();
    const once = load(old(s));
    expect([once.inbox, once.nextSerial]).toEqual([s.inbox, s.nextSerial]);
    expect(F.migrateFmCareer(once)).toBe(once);
  });

  it('ida e volta pelo JSON em cada dia', () => {
    let s = career();
    for (let i = 0; i < 6; i++) {
      expect(load(s)).toEqual(s);
      expect(F.migrateFmCareer(s)).toBe(s);
      s = F.stepCareerDay(s).state;
    }
  });

  it('conserta diário quebrado e descarta origem perdida', () => {
    const s = career();
    const broken = load({ ...s, diary: { version: 1, day: 3, events: null } });
    expect([F.getDiary(broken).day, F.getDiary(broken).events, F.getDiary(broken).enteredThrough]).toEqual([3, [], 3]);
    expect(F.getDiary(load({ ...s, diary: { version: 1, day: 12 } })).day).toBe(0);
    const orphan = { ...s, diary: { ...F.getDiary(s), events: [{ id: 'x', ref: { kind: 'SALE' as const, messageId: 'm', playerId: 'ninguem', buyerId: 'aurora', priceK: 1 }, openedDay: 0, dueDay: 2, status: 'OPEN' as const }] } };
    expect(F.getAdvanceStops(orphan)).toEqual([]);
    expect(F.getDiary(F.syncDecisions(orphan)).events[0].status).toBe('VOID');
  });

  it('não grava por cima de uma versão mais nova nem sem espaço', () => {
    const s = career();
    const storage = memory();
    expect(F.saveFmCareer({ ...s, diary: { ...F.getDiary(s), version: 2 as unknown as 1 } }, storage)).toBe(false);
    expect(storage.text).toBeNull();
    expect(F.saveFmCareer(s, { getItem: () => null, setItem: () => { throw new Error('cheio'); } })).toBe(false);
    expect(F.saveFmCareer(s, storage)).toBe(true);
  });
});
