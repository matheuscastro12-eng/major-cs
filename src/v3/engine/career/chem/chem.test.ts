import { describe, expect, it } from 'vitest';
import type { LiveMatchState, MapMeta } from '../../../types.ts';
import { tickLiveMatch } from '../../liveMatch.ts';
import * as F from '../fmCareer.ts';
import { advance, career, expectHealthy, patch, playWeek, quiet, starters } from '../depth/testKit.ts';
import { affinityOf, getTeamworkBonus, pairKey, pairsOf } from '../depth/lockerRoom.ts';
import { closeChemWeek, readPair } from './chem.ts';

const files = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
/** Joga o mapa inteiro na tela, sem ninguém no banco. */
const watch = (m: LiveMatchState): LiveMatchState => { while (!m.finished) m = tickLiveMatch(m, 0.6, files[`/public/maps3d/${m.mapId}_meta.json`]); return m; };
const OWN = { name: 'Clube Novo', tag: 'CNV', region: 'BR/SA', primaryColor: '#111111', secondaryColor: '#eeeeee' } as const;
const fresh = () => F.createFmCareer('', { customClub: OWN, matchSalt: 't' });
/** Save de antes do extrato: sem ele e sem conta própria nas duplas. */
const old = (s: F.FmCareerState): F.FmCareerState => { const depth = { ...F.getDepth(s), pairAffinity: {} }; delete depth.chem; return { ...s, depth }; };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const pairs = (s: F.FmCareerState) => pairsOf(starters(s)).map(([a, b]) => affinityOf(s, a, b));

describe('de onde a química sai', () => {
  it('line que já existe larga na frente; montado do zero, ninguém se conhece', () => {
    const line = pairs(career('furia')), own = pairs(fresh());
    expect(mean(line)).toBeGreaterThan(54);
    expect(mean(own)).toBeLessThan(48);
    expect(mean(line) - mean(own)).toBeGreaterThan(12);
    expectHealthy(F.createFmCareer('furia'));
  });
  it('save antigo: a primeira virada liga o extrato sem mexer em nenhuma dupla', () => {
    const s = old(career());
    const was = getTeamworkBonus(s), next = F.chemOf(closeChemWeek(s));
    expect(next.week).toBeDefined();
    const opened = closeChemWeek({ ...s, chemistry: 95, lastMatchAbsWeek: F.absWeek(s) });
    expect(getTeamworkBonus(opened).tradeKillBonus).toBeCloseTo(was.tradeKillBonus, 0);
  });
  it('a semana vira extrato: cada ponto tem um motivo e a conta fecha', () => {
    const s = quiet(career());
    const next = advance(s), log = F.chemLedger(next, F.absWeek(s));
    expect(log.length).toBeGreaterThan(0);
    expect(log.reduce((n, x) => n + x.by, 0)).toBeCloseTo(next.chemistry - s.chemistry, 5);
    expect(log.some((x) => x.why === 'VITORIA' || x.why === 'DERROTA')).toBe(true);
  });
  it('sem treino junto e sem jogo a química cai', () => {
    const s = { ...quiet(career()), chemistry: 65 };
    const none = closeChemWeek({ ...s, staff: s.staff.map((x) => ({ ...x, level: 0 })) } as F.FmCareerState);
    expect(F.chemLedger(none).some((x) => x.why === 'SEM_TREINO' && x.by < 0)).toBe(true);
  });
  it('dupla que mal se fala custa um ponto, com o nome dela', () => {
    const s = quiet(career()), [a, b] = starters(s);
    const cold = patch(s, { pairAffinity: { ...F.getDepth(s).pairAffinity, [pairKey(a.id, b.id)]: 12 } });
    const note = F.chemLedger(closeChemWeek(cold)).find((x) => x.why === 'ESTRANHOS')!;
    expect(note.by).toBe(-1);
    expect(note.about).toContain(a.nick);
  });
  it('troca de titular entra no extrato e no mapa', () => {
    const s = quiet(career()), bench = F.getUserClub(s).players.find((p) => !p.isStarter);
    if (!bench) return;
    const next = F.toggleStarterStatus(s, bench.id);
    expect(F.chemLedger(next).some((x) => x.why === 'TROCA' && x.about === bench.nick)).toBe(true);
  });
});

describe('mapa das duplas', () => {
  it('são dez, com motivo e conselho', () => {
    const list = F.readPairs(fresh());
    expect(list).toHaveLength(10);
    for (const p of list) { expect(p.good.length + p.bad.length).toBeGreaterThan(0); expect(p.tip.do).toBeTruthy(); }
    expect(list.map((p) => p.affinity)).toEqual([...list.map((p) => p.affinity)].sort((a, b) => b - a));
  });
  it('mostra o que a semana mudou', () => {
    const s = career(), [a, b] = starters(s), key = pairKey(a.id, b.id);
    const next = patch(s, { pairAffinity: { ...F.getDepth(s).pairAffinity, [key]: affinityOf(s, a, b) + 6 } });
    expect(readPair(next, a, b).moved).toBe(6);
  });
});

describe('em campo', () => {
  const setAll = (s: F.FmCareerState, value: number, chemistry: number) =>
    ({ ...patch(s, { pairAffinity: Object.fromEntries(pairsOf(F.getUserClub(s).players).map(([a, b]) => [pairKey(a.id, b.id), value])) }), chemistry });
  it('cada dupla leva a própria conta, e a média é a de antes', () => {
    const s = career(), { duos } = F.matchBonds(s);
    expect(Object.keys(duos)).toHaveLength(10);
    expect(mean(Object.values(duos))).toBeCloseTo(getTeamworkBonus(s).tradeKillBonus, 0);
  });
  it('time que se dá ouve melhor a chamada, dentro do teto', () => {
    const at = (v: number) => starters(career()).map((p) => F.callHearing(setAll(career(), v, v), p.id));
    expect(mean(at(90))).toBeGreaterThan(mean(at(60)));
    expect(mean(at(60))).toBeGreaterThan(mean(at(30)));
    for (const x of [...at(100), ...at(0)]) expect(Math.abs(x)).toBeLessThanOrEqual(6);
  });
  it('a mesma semente dá a mesma partida, e o mapa jogado guarda quem trocou quem', () => {
    const live = F.startFmCareerMatch(setAll(quiet(F.createFmCareer('furia', { matchSalt: 't' })), 92, 90));
    const [one, two] = [0, 1].map(() => watch(live.liveMatch!));
    expect(one.teamwork).toEqual(two.teamwork);
    const trades = one.teamwork!.trades!;
    expect(Object.values(trades).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(F.chemOf(F.finishFmCareerMatch(live, one)).field?.trades).toEqual(trades);
  });
  it('uma temporada curta passa inteira', () => {
    let s = quiet(career());
    for (let i = 0; i < 4; i++) s = playWeek(advance(s), i % 2 === 0);
    expectHealthy(s);
  });
});
