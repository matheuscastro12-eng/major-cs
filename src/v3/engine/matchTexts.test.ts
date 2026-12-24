// A partida fala em português. Aqui três delas passam inteiras pelo catálogo: fala nova sem par quebra.
import { afterAll, expect, it } from 'vitest';
import { createInitialCareerState } from '../data/initialState.ts';
import { getLocale, setLocale, td } from '../i18n';
import type { CoachTimeoutSpeech, LiveMatchState, LiveQuickCall, LiveUnit, MapMeta, VenueContext } from '../types.ts';
import { applyCoachSpeech, applyLiveQuickCall, applyTacticalTimeout, createLiveMatch, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { casterCuesBetween } from './render3d/broadcast.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/de_mirage_meta.json', { eager: true, import: 'default' });
const meta = metaFiles['/public/maps3d/de_mirage_meta.json'];
const arena: VenueContext = { venueId: 'rio', arenaLabel: 'Farmasi Arena', city: 'Rio de Janeiro', crowdSize: 15000, pressure: 'MAXIMA' };
const CALLS: LiveQuickCall[] = ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', 'SAVE'];
const SPEECHES: CoachTimeoutSpeech[] = ['ACALMAR', 'COBRAR', 'MOTIVAR', 'AJUSTE_FRIO'];

const first = getLocale();
afterAll(() => setLocale(first));

/** Tudo que a partida disse, da abertura ao último round. */
function heard(seed: number): Set<string> {
  const base = createLiveMatch(createInitialCareerState(), 'de_mirage', { startRound: 1, seed });
  const line = (u: LiveUnit) => ({ id: u.id, nick: u.nick, role: u.role, skill: 85, age: 24 });
  let m: LiveMatchState = createLiveMatchFromLineups({
    id: `falas-${seed}`, mapId: 'de_mirage', opponent: base.opponent, stageLabel: 'TESTE',
    user: base.units.slice(0, 5).map(line), rival: base.units.slice(5).map(line), userMorale: 70, startRound: 1, seed, venueContext: arena,
  });
  const texts = new Set<string>();
  let round = 0;
  for (let t = 0; t < 6000 && !m.finished; t++) {
    const last = m;
    if (m.round !== round) {
      round = m.round;
      if (round % 5 === 0) m = applyTacticalTimeout(m, 'mirage-exec-b');
      if (round % 5 === 1) m = applyCoachSpeech(m, SPEECHES[(round >> 2) % 4]);
    }
    if (t % 23 === 0) m = applyLiveQuickCall(m, m.userSide, CALLS[(t / 23) % 4]);
    m = tickLiveMatch(m, 1, meta);
    for (const x of [...m.liveComms.map((c) => c.text), ...casterCuesBetween(last, m, 0).map((c) => c.text), ...m.highlights.map((h) => h.label)]) texts.add(x);
  }
  expect(m.finished).toBe(true);
  return texts;
}

it('toda fala da partida tem par nos outros idiomas', async () => {
  // Coro com o nome do jogador é igual em qualquer língua.
  const texts = [...new Set([1, 2, 3].flatMap((seed) => [...heard(seed)]))].filter((x) => !x.startsWith('“'));
  expect(texts.length).toBeGreaterThan(80);
  for (const l of ['en', 'de', 'ru', 'ja'] as const) {
    await setLocale(l);
    expect(texts.filter((x) => td(x) === x), l).toEqual([]);
  }
});
