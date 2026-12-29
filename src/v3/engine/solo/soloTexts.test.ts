// Tabelas, propostas e momentos-chave do Solo saem do motor em português. Texto novo sem par no catálogo quebra aqui.
// state.news fica de fora: nenhuma tela mostra essas notícias.
import { afterAll, describe, expect, it } from 'vitest';
import { getLocale, setLocale, td } from '../../i18n';
import type { Locale } from '../../i18n';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import type { LiveMatchState, PlayerRole } from '../../types.ts';
import {
  createSoloCareer, createSoloMatch, generateSoloKeyMoment, getSoloFixture, resolveSoloKeyMoment, SOLO_ACTIONS, SOLO_ARCHETYPES, SOLO_BUYS, SOLO_LADDER,
  SOLO_LIFE_EVENTS, SOLO_PERKS, SOLO_PLAYER_ID, SOLO_SPONSORS, soloOfferPitch,
} from './soloCareer.ts';
import type { SoloCareerState, SoloMomentKind, SoloMomentResult, SoloRolePromise } from './soloCareer.ts';
import { STUDY_NAME } from './week.ts';

const player = (role: PlayerRole, rolePromise: SoloRolePromise = 'ESTRELA', clubId: string | null = 'furia'): SoloCareerState => ({
  ...createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role, archetype: 'AGRO_ENTRY', seed: 7 }),
  contract: clubId ? { clubId, rolePromise, salaryK: 10, monthsLeft: 24 } : null,
});

type Scene = (m: LiveMatchState) => LiveMatchState;
const asCt: Scene = (m) => ({ ...m, userSide: 'CT', units: m.units.map((u) => ({ ...u, side: u.side === 'TR' ? 'CT' as const : 'TR' as const })) });
const executing: Scene = (m) => ({ ...m, roundPhase: 'execute' });
const planted: Scene = (m) => ({ ...m, roundPhase: 'postplant', c4State: 'planted', c4Site: 'A', c4TimerSec: 14 });
/** Deixa vivos os n primeiros rivais. Sozinho, é clutch. */
const against = (enemies: number, alone: boolean): Scene => (m) => ({
  ...m, ...(alone && { clutch: { unitId: SOLO_PLAYER_ID, against: enemies } }),
  units: m.units.map((u, i) => {
    const alive = u.id === SOLO_PLAYER_ID || (i < 5 ? !alone : i < 5 + enemies);
    return { ...u, alive, hp: alive ? 100 : 0 };
  }),
});
const eco = (before: number): Scene => (m) => ({
  ...m, ecoSide: m.userSide, roundElapsedSec: 8, scoreTR: 3, scoreCT: 5,
  solo: { ...m.solo!, resolved: Array.from({ length: before }, (_, i) => ({ kind: 'ECO_DEAGLE', round: m.round - 8 * (before - i) }) as SoloMomentResult) },
});
/** O round do pistol é fixo: quem varia é a partida. */
const pistol = (round: 1 | 13): Scene => (m) => ({ ...m, id: `${m.id}-${m.round}`, round, roundElapsedSec: 8, scoreTR: round === 1 ? 0 : 7, scoreCT: round === 1 ? 0 : 5 });
/** Cada gatilho e cada conjunto de escolhas. */
const SCENES: [SoloMomentKind, PlayerRole, Scene][] = [
  ['CLUTCH', 'ENTRY', (m) => executing(against(2, true)(m))], ['CLUTCH', 'ENTRY', (m) => planted(against(2, true)(m))],
  ['CLUTCH', 'ENTRY', (m) => planted(against(1, true)(asCt(m)))], ['ENTRY', 'ENTRY', executing],
  ['RETAKE', 'ENTRY', (m) => planted(asCt(m))], ['RETAKE', 'ENTRY', (m) => planted(against(1, false)(asCt(m)))],
  ['ECO_DEAGLE', 'ENTRY', eco(0)], ['ECO_DEAGLE', 'ENTRY', eco(1)], ['ECO_DEAGLE', 'ENTRY', eco(2)],
  ['CALL_IGL', 'IGL', (m) => ({ ...m, scoreTR: 11, scoreCT: 11 })],
  ['PICK_AWP', 'AWP', (m) => ({ ...m, roundElapsedSec: 16, units: m.units.map((u) => (u.id === SOLO_PLAYER_ID ? { ...u, weapon: 'AWP' } : u)) })],
  ['LURK', 'LURKER', executing], ['ANCORA', 'ANCHOR', (m) => executing(asCt(m))],
  ['PISTOL', 'ENTRY', pistol(1)], ['PISTOL', 'ENTRY', pistol(13)],
  ['MATCH_POINT', 'ENTRY', (m) => ({ ...m, roundElapsedSec: 8, scoreTR: 12, scoreCT: 7 })], ['MATCH_POINT', 'ENTRY', (m) => ({ ...m, roundElapsedSec: 8, scoreTR: 9, scoreCT: 12 })],
  ['PRORROGACAO', 'ENTRY', (m) => ({ ...m, roundElapsedSec: 8, round: 25, scoreTR: 12, scoreCT: 12, id: `${m.id}-${m.round}` })],
];
const ROUNDS = Array.from({ length: 60 }, (_, i) => i + 1);

function momentTexts(): string[] {
  const texts: string[] = [];
  const called = new Map<string, Set<string>>();
  for (const [kind, role, scene] of SCENES) {
    const state = player(role);
    const start = createSoloMatch(state, 'de_mirage')!;
    for (const round of ROUNDS) {
      const match = scene({ ...start, round });
      const moment = generateSoloKeyMoment(match, state.player);
      if (!moment) continue;
      expect(moment.kind).toBe(kind);
      texts.push(moment.title, moment.situation, ...moment.choices.flatMap((c) => [c.label, c.description]));
      for (const c of moment.choices) {
        const { callout, success } = resolveSoloKeyMoment(match, state, moment.id, c.id).result!;
        const key = `${kind} ${success}`;
        called.set(key, (called.get(key) ?? new Set()).add(callout));
      }
    }
  }
  // Onze momentos, certo e errado, duas falas cada: o teste só vale se todas saíram.
  expect([...called].map(([key, lines]) => [key, lines.size]).filter(([, n]) => n !== 2)).toEqual([]);
  expect(called.size).toBe(22);
  return [...texts, ...[...called.values()].flatMap((lines) => [...lines])];
}

/** Partidas de uma temporada inteira: sem clube, na base e como titular de cada clube do mundo. */
function fixtures() {
  const weeks = Array.from({ length: SEASON_WEEKS }, (_, i) => i + 1);
  const star = player('ENTRY');
  const all = [player('ENTRY', 'ESTRELA', null), player('ENTRY', 'ACADEMIA'), ...star.clubs.map((c) => ({ ...star, contract: { ...star.contract!, clubId: c.id } }))]
    .flatMap((s) => weeks.map((week) => getSoloFixture({ ...s, week }))).filter((f) => f !== null);
  // O calendário precisa ter passado por todas as fases, senão falta texto para conferir.
  expect([...new Set(all.filter((f) => f.kind === 'OFICIAL').map((f) => f.stageLabel.split(' • ')[1]))].sort())
    .toEqual(['FASE DE GRUPOS', 'GRANDE FINAL', 'QUARTAS DE FINAL', 'SELETIVA', 'SEMIFINAL']);
  return all;
}

function tableTexts(): string[] {
  const roles: SoloRolePromise[] = ['ACADEMIA', 'RESERVA', 'ROTACAO', 'TITULAR', 'ESTRELA'];
  const weeks = fixtures();
  return [
    ...SOLO_LIFE_EVENTS.flatMap((e) => [e.title, e.body, ...e.choices.flatMap((c) => [c.label, c.outcome])]),
    ...[...Object.values(SOLO_ARCHETYPES), ...Object.values(SOLO_ACTIONS)].flatMap((x) => [x.label, x.description]),
    ...Object.values(SOLO_BUYS).flatMap((x) => [x.label, x.description]), ...Object.values(STUDY_NAME), 'Seu cansaço', 'Mira treinada', 'Utilitária treinada', 'Retomada treinada',
    ...SOLO_PERKS.flatMap((p) => [p.name, p.description]), ...SOLO_LADDER.flatMap((x) => [x.label, x.hint]), ...SOLO_SPONSORS.map((x) => x.name),
    ...roles.flatMap((rolePromise) => [
      soloOfferPitch({ kind: 'RENOVACAO', clubName: 'FURIA', rolePromise, international: false }),
      ...[true, false].map((international) => soloOfferPitch({ kind: 'PROPOSTA', clubName: 'FURIA', rolePromise, international })),
    ]),
    ...weeks.map((f) => f.stageLabel), ...weeks.filter((f) => f.kind !== 'OFICIAL').map((f) => f.tournamentName),
    ...weeks.filter((f) => f.kind === 'MIX').map((f) => f.opponentName),
  ];
}

/** Marca fictícia é nome próprio. */
const NAMES = ['Grampo Mousepads', 'Eco Headsets', 'Quadra Streetwear'];
/** Nestes idiomas o texto é igual ao português. */
const SAME: Partial<Record<Locale, RegExp>> = {
  en: /^MIX • ELO|• SEMIFINAL$/, de: /^MIX • ELO/, fr: /^(Dormir|Defuse ninja)$|^MIX • ELO/,
  es: /^(Ir|Dormir|Defuse ninja|AWP de impacto|Eco Letal|Eco heroica de Deagle|Circuito de Academias)$|^MIX • ELO|• (SEMIFINAL|FASE DE GRUPOS)$/i,
};
/** Palavra que só o português tem entre estes idiomas: se aparece, uma frase foi traduzida pela metade. */
const LEFTOVER = /(?<![\p{L}])(para|pelo|pela|contra|não|você|uma|dos|com|foi|mais|sem|quem|seu|sua|time|jogo|bomba)(?![\p{L}])/iu;
/** Palavras do próprio idioma que se escrevem como em português: "bomba" nos dois, e "para" é dinheiro em turco. */
const OWN: Partial<Record<Locale, RegExp>> = { pl: /(?<!\p{L})bomba(?!\p{L})/giu, tr: /(?<!\p{L})(bomba|para)(?!\p{L})/giu };

describe('textos do Solo', () => {
  const before = getLocale();
  afterAll(() => setLocale(before));
  const texts = [...new Set([...tableTexts(), ...momentTexts()])].filter((x) => !NAMES.includes(x));

  it.each(['en', 'es', 'fr', 'de', 'ru', 'zh-CN', 'ja', 'kk', 'pl', 'tr'] as Locale[])('%s: nada fica em português', async (code) => {
    await setLocale(code);
    expect(texts.filter((x) => td(x) === x && !SAME[code]?.test(x))).toEqual([]);
    if (code !== 'es' && code !== 'fr' && code !== 'en') expect(texts.map((x) => td(x)).filter((x) => LEFTOVER.test(OWN[code] ? x.replace(OWN[code], '') : x))).toEqual([]);
  });
});
