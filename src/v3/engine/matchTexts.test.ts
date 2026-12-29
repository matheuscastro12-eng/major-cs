// A partida fala em português. Aqui três delas, e uma de cada plano contra o favorito, passam inteiras pelo catálogo: fala
// nova sem par quebra.
import { afterAll, expect, it } from 'vitest';
import { createInitialCareerState } from '../data/initialState.ts';
import { getLocale, setLocale, td } from '../i18n';
import type { CoachTimeoutSpeech, LiveMatchState, LivePlan, LiveQuickCall, LiveUnit, MapMeta, PrepWhen, VenueContext } from '../types.ts';
import { bookChoices } from './callBook.ts';
import { createCoach } from './coach.ts';
import { answerCoachDecision, applyCoachSpeech, applyLiveQuickCall, applyTacticalTimeout, createLiveMatch, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import type { LineupMatchSetup } from './liveMatch.ts';
import { casterCuesBetween } from './render3d/broadcast.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/de_mirage_meta.json', { eager: true, import: 'default' });
const meta = metaFiles['/public/maps3d/de_mirage_meta.json'];
const arena: VenueContext = { venueId: 'rio', arenaLabel: 'Farmasi Arena', city: 'Rio de Janeiro', crowdSize: 15000, pressure: 'MAXIMA' };
const CALLS: LiveQuickCall[] = ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', 'SAVE'];
const SPEECHES: CoachTimeoutSpeech[] = ['ACALMAR', 'COBRAR', 'MOTIVAR', 'AJUSTE_FRIO'];

const first = getLocale();
afterAll(() => setLocale(first));

/** Tudo que a partida disse, da abertura ao último round, com as ordens do banco ou com um plano que corre sozinho. */
function heard(seed: number, underdog?: (us: LiveUnit[], them: LiveUnit[]) => Partial<LineupMatchSetup>, book = false): Set<string> {
  const base = createLiveMatch(createInitialCareerState(), 'de_mirage', { startRound: 1, seed });
  const [us, them] = [base.units.slice(0, 5), base.units.slice(5)];
  const line = (u: LiveUnit) => ({ id: u.id, nick: u.nick, role: u.role, skill: underdog && us.includes(u) ? 92 : 85, age: 24 });
  let m: LiveMatchState = createLiveMatchFromLineups({
    id: `falas-${seed}`, mapId: 'de_mirage', opponent: base.opponent, stageLabel: 'TESTE',
    user: us.map(line), rival: them.map(line), userMorale: 70, startRound: 1, seed, venueContext: arena, ...underdog?.(us, them),
  });
  const texts = new Set<string>();
  let round = 0;
  for (let t = 0; t < 6000 && !m.finished; t++) {
    const last = m;
    if (!underdog) {
      if (m.round !== round) {
        round = m.round;
        if (round % 5 === 0) m = applyTacticalTimeout(m, 'mirage-exec-b');
        if (round % 5 === 1) m = applyCoachSpeech(m, SPEECHES[(round >> 2) % 4]);
      }
      const page = book && t % 23 === 0 ? bookChoices(m, m.userSide) : [];
      if (page.length) m = applyLiveQuickCall(m, m.userSide, page[(t / 23) % page.length].call, page[(t / 23) % page.length].site);
      else if (t % 23 === 0) m = applyLiveQuickCall(m, m.userSide, CALLS[(t / 23) % 4]);
    } else if (m.coach?.pending?.kind === 'APOSTA') m = answerCoachDecision(m, 'INSISTIR');
    m = tickLiveMatch(m, 1, meta);
    for (const x of [...m.liveComms.map((c) => c.text), ...casterCuesBetween(last, m, 0).map((c) => c.text), ...m.highlights.map((h) => h.label)]) texts.add(x);
  }
  expect(m.finished).toBe(true);
  return texts;
}

/** Cada plano contra quem entrou favorito, com a hora e o valor da ficha dele. */
const PLANS: [LivePlan, PrepWhen, number][] = [
  [{ path: 'CHAOS', hit: true, gain: 9 }, 'MOVE', 9], [{ path: 'CHAOS', hit: false, gain: 9 }, 'MOVE', -14], [{ path: 'HOME' }, 'MOVE', 8], [{ path: 'STAR' }, 'STAR', 6],
  [{ path: 'VICE' }, 'RETAKE', 20], [{ path: 'HIDDEN' }, 'PISTOL', 25], [{ path: 'HIDDEN' }, 'LAST', 25],
];
const withPlan = ([plan, when, pp]: (typeof PLANS)[number]) => (us: LiveUnit[], them: LiveUnit[]): Partial<LineupMatchSetup> => ({
  underdog: true, plan: { ...plan, ...(plan.path === 'STAR' && { starId: them[1].id, markerId: us[2].id, usual: 1.2 }) },
  prep: [{ id: 'plan', source: 'PLAN', label: 'Vício punido', when, pp, logit: pp * 0.016 }],
  coach: createCoach('x', { TR: { style: 'PADRAO', economy: 'EQUILIBRADA' }, CT: { style: 'PADRAO', economy: 'EQUILIBRADA' } }),
});

it('toda fala da partida tem par nos outros idiomas', async () => {
  // Coro com o nome do jogador é igual em qualquer língua.
  const texts = [...new Set([...[1, 2, 3].flatMap((seed) => [...heard(seed)]), ...[4, 5].flatMap((seed) => [...heard(seed, undefined, true)]), ...PLANS.flatMap((p, i) => [...heard(i + 1, withPlan(p))])])].filter((x) => !x.startsWith('“'));
  expect(texts.length).toBeGreaterThan(80);
  // As falas do plano e as da cabeça deles saíram mesmo.
  for (const said of ['Pegou!', 'Não pegou.', 'jogada escondida', 'eles são outro time', 'pediram tempo', 'brigando', 'azarão'])
    expect([said, texts.some((x) => x.includes(said))]).toEqual([said, true]);
  for (const l of ['en', 'de', 'ru', 'ja', 'pl', 'tr'] as const) {
    await setLocale(l);
    expect(texts.filter((x) => td(x) === x), l).toEqual([]);
  }
});
