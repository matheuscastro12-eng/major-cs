// O estudo do rival diz a verdade: o que a Sala de Demo mostra é o que ele faz em campo.
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { tickLiveMatch } from '../liveMatch.ts';
import { averageSetup, parseSetup } from '../tactics/demoPlaybooks.ts';
import { lightestZone, readHeatmap, rivalLean, usualDefense } from './demo.ts';
import { createFmCareer, startFmCareerMatch } from './fmCareer.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (id: MapId) => metaFiles[`/public/maps3d/${id}_meta.json`];
const base = createFmCareer('furia');
const PERFECT = 5;

/** O jogo da semana no mapa pedido, com o veto já fechado nele. */
const start = (opponentId: string, mapId: MapId, week: number): LiveMatchState => startFmCareerMatch({
  ...base, week, nextOpponentId: opponentId, selectedMapId: mapId, matchSalt: `lean-${week}`, veto: { ...base.veto, completed: true, pickedMaps: [mapId] },
}, mapId).liveMatch!;

function play(opponentId: string, mapId: MapId, games: number, change: (m: LiveMatchState) => LiveMatchState = (m) => m) {
  const seen = { attacks: 0, onA: 0, setups: [] as string[], afterPistol: 0, forced: 0 };
  for (let week = 1; week <= games; week++) {
    let m = change(start(opponentId, mapId, week));
    let round = 0;
    for (let tick = 0; tick < 9000 && !m.finished; tick++) {
      m = tickLiveMatch(m.coach?.pending ? { ...m, coach: { ...m.coach, pending: null } } : m, 0.5, metaOf(mapId));
      if (m.round === round || m.roundPhase === 'setup') continue;
      round = m.round;
      const rival = m.userSide === 'CT' ? 'TR' : 'CT';
      if (rival === 'CT') seen.setups.push(m.ctSetupLabel!);
      else { seen.attacks++; seen.onA += +(m.targetSite === 'A'); }
      if ((round === 2 || round === 14) && m.opponentLossStreak) { seen.afterPistol++; seen.forced += +(m.roundBuy![rival] !== 'eco'); }
    }
  }
  const people = (zone: 'A' | 'M' | 'B') => seen.setups.reduce((sum, label) => sum + parseSetup(label)[zone], 0) / seen.setups.length;
  return { ...seen, shareA: seen.onA / seen.attacks, people };
}

describe('estudo do rival e partida', () => {
  const rivals = base.clubs.filter((c) => c.id !== 'furia');
  const leanOf = (id: string, map: MapId) => rivalLean(base, rivals.find((c) => c.id === id)!, map);

  it('o rival defende com menos gente onde o mapa de calor mostra', () => {
    const map: MapId = 'de_mirage';
    // Quatro clubes: quem é do topo segura mais o meio, e um só não fala pelo estudo.
    const clubs = rivals.filter((c) => leanOf(c.id, map).light === 'B').slice(0, 4);
    const read = readHeatmap(base, clubs[0], map, PERFECT).defenseRates;
    const seen = clubs.map((c) => play(c.id, map, 2));
    const people = (zone: 'A' | 'B') => seen.reduce((s, x) => s + x.people(zone), 0) / seen.length;
    expect(people('B')).toBeLessThan(averageSetup(map).B - 0.1);
    expect(Math.abs((100 * people('A')) / 5 - read.A)).toBeLessThan(8);
    expect(Math.abs((100 * people('B')) / 5 - read.B)).toBeLessThan(8);
  });

  it('e ataca mais o bomb para onde ele pende', () => {
    const map: MapId = 'de_nuke';
    const byLean = [...rivals].sort((a, b) => leanOf(a.id, map).attackA - leanOf(b.id, map).attackA);
    const [toB, toA] = [byLean[0], byLean[byLean.length - 1]];
    expect(leanOf(toA.id, map).attackA - leanOf(toB.id, map).attackA).toBeGreaterThan(0.25);
    expect(play(toA.id, map, 4).shareA - play(toB.id, map, 4).shareA).toBeGreaterThan(0.12);
  });

  it('força depois do pistol na frequência que o estudo dá', () => {
    const map: MapId = 'de_mirage';
    // Do meio da tabela: quem é do topo perde pistol de menos para a conta.
    const club = rivals[15];
    const force = (value: number) => {
      const { forced, afterPistol } = play(club.id, map, 7, (m) => ({ ...m, rivalHabits: [], rivalLean: { ...m.rivalLean!, force: value } }));
      expect(afterPistol).toBeGreaterThan(2);
      return forced / afterPistol;
    };
    expect(force(1)).toBe(1);
    expect(force(0)).toBeLessThan(0.35);
  });

  it('a zona leve fica abaixo do normal do mapa e com menos da metade da defesa', () => {
    for (const club of rivals.slice(0, 20)) for (const map of ['de_mirage', 'de_inferno', 'de_train', 'de_anubis'] as MapId[]) {
      const rates = readHeatmap(base, club, map, PERFECT).defenseRates;
      const zone = lightestZone(map, rates);
      expect(rates[zone]).toBeLessThan(usualDefense(map)[zone]);
      expect(rates[zone]).toBeLessThan(50);
    }
  });

  it('partida salva sem a leitura do rival continua', () => {
    let m: LiveMatchState = JSON.parse(JSON.stringify({ ...start(rivals[0].id, 'de_dust2', 1), rivalLean: undefined }));
    for (let i = 0; i < 400; i++) m = tickLiveMatch(m, 0.5, metaOf('de_dust2'));
    expect(m.roundLog.length).toBeGreaterThan(0);
  });
});
