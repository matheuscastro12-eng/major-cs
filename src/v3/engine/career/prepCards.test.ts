import { afterEach, describe, expect, it } from 'vitest';
import { createVetoState } from '../../data/initialState.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { getLocale, LOCALES, setLocale, td } from '../../i18n/index.tsx';
import type { MapId, MatchTopic } from '../../types.ts';
import { averagePp, MAX_BENCH_PP } from '../prep.ts';
import { career } from './depth/testKit.ts';
import type { TrainingBlockKind } from './depth/types.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

/** Semana com os mapas da série na mão. */
const week = () => { const s = career(); return F.completeFmVeto({ ...s, veto: createVetoState(s.veto.format) }); };
const rivalOf = (s: FmCareerState) => F.getNextFmOpponent(s)!;
const facing = (s: FmCareerState, id: string): FmCareerState => ({ ...s, nextOpponentId: id });
const cards = (s: FmCareerState, map = s.selectedMapId) => F.careerPrep(s, rivalOf(s), map);
const cardOf = (s: FmCareerState, id: string) => cards(s).find((c) => c.id === id);
const chance = (s: FmCareerState) => F.explainFmChance(s, s.selectedMapId)!;
/** A semana com estes blocos já feitos, de segunda em diante. */
const trained = (s: FmCareerState, ...kinds: TrainingBlockKind[]): FmCareerState =>
  ({ ...s, diary: { ...F.getDiary(s), day: 5, weekTraining: { weekAbs: F.absWeek(s), doneMask: (1 << kinds.length) - 1, applied: kinds.map((kind) => ({ kind })) } } });
/** O livro do mapa dominado de ponta a ponta. */
const mastered = (s: FmCareerState, map: MapId): FmCareerState => Array.from({ length: 30 }).reduce<FmCareerState>((n) => F.learnBook(n, map, 60), s);
const rivals = (s: FmCareerState) => s.clubs.filter((c) => c.id !== s.userClubId).map((c) => facing(s, c.id));

describe('a ficha é a mesma em todo lugar', () => {
  it('a partida ao vivo recebe a lista que o assistente soma', () => {
    const s = trained(F.studyRival(week()), 'RETAKE', 'RETAKE', 'UTILITARIO');
    const m = F.startFmCareerMatch(s).liveMatch!;
    expect(m.prep).toEqual(cards(s));
    expect(m.playbook).toBeUndefined();
    expect(m.antiStratBonus).toBeFalsy();
    // A parcela do preparo na chance é a soma da lista, na mesma moeda.
    const sum = cards(s).reduce((n, c) => n + averagePp(c), 0);
    const flat = { ...s, weeklyPlan: { ...s.weeklyPlan, proficiency: { utility: 50, retake: 50, antiEco: 50 } } };
    const less = cards(flat).reduce((n, c) => n + averagePp(c), 0);
    expect(chance(s).parts.PREP / chance(flat).parts.PREP).toBeCloseTo(sum / less, 1);
  });

  it('as parcelas fecham com a chance que a tela escreve', () => {
    for (const s of rivals(F.studyRival(week())).slice(0, 20)) {
      const at = chance(s);
      expect(Object.values(at.parts).reduce((a, b) => a + b, 50)).toBeCloseTo(at.chance * 100, 5);
      expect(F.chancePoints(at).reduce((sum, [, n]) => sum + n, 50)).toBe(Math.round(at.chance * 100));
    }
  });

  it('nome curto, com tradução em todo idioma', () => {
    const books = [
      ...Object.keys(F.PISTOL_PROTOCOLS).map((k) => ({ pistol: { CT: k, TR: k } })), ...Object.keys(F.ANTI_ECO_PROTOCOLS).map((antiEco) => ({ antiEco })),
    ] as Parameters<typeof F.setMapPlaybook>[2][];
    const base = week();
    const map = base.selectedMapId;
    const names = new Set<string>(['Treino deles']);
    // O nome da jogada tem o próprio teste.
    const add = (s: FmCareerState) => cards(s).filter((c) => !c.play).forEach((c) => names.add(c.label));
    for (const s of rivals(base)) {
      add(s);
      const seen = { ...s, demoRoom: { ...s.demoRoom, revealed: F.getHiddenVices(rivalOf(s), s.season).map((v) => v.id) } };
      for (const id of MAP_IDS) F.rivalAnswers(seen, rivalOf(s), id).forEach((a) => names.add(a.card.label));
    }
    for (const change of books) add(mastered(F.setMapPlaybook(base, map, change), map));
    for (const level of [10, 90]) add({ ...base, weeklyPlan: { ...base.weeklyPlan, proficiency: { utility: level, retake: level, antiEco: level } } });
    for (const kind of ['RETAKE', 'UTILITARIO', 'DEMO_REVIEW', 'AIM_DM', 'SCRIM'] as const) add(trained(base, kind, kind));
    for (const topic of ['RETAKE', 'POSTPLANT', 'EXECUTE', 'SITE_A', 'SITE_B', 'OPENING', 'TRADES', 'ANTI_ECO'] as const)
      add({ ...base, workPlan: { topic, answer: 'TALK', before: { won: 1, total: 4 }, opponentId: 'x', mapId: map, openedAbsWeek: 1 } });
    const ids = F.getUserClub(base).players.map((p) => p.id);
    for (const amount of [-60, 60]) add(Array.from({ length: 6 }).reduce<FmCareerState>((n) => F.growPairs(n, ids, amount), base));
    expect(names.size).toBeGreaterThan(40);
    expect([...names].filter((n) => n.length > 24)).toEqual([]);
    const before = getLocale();
    for (const { code } of LOCALES) if (code !== 'pt-BR' && code !== 'pt-PT') {
      setLocale(code);
      expect([code, [...names].filter((n) => td(n) === n)]).toEqual([code, []]);
    }
    setLocale(before);
  });
  afterEach(() => setLocale('pt-BR'));
});

describe('cada alavanca muda a chance e volta ao normal', () => {
  const base = week();
  const map = base.selectedMapId;
  const gain = (on: FmCareerState, off = base) => (chance(on).chance - chance(off).chance) * 100;

  it('estudar o rival rende, e a melhor resposta rende mais que a pior', () => {
    const studied = F.studyRival(base);
    const list = F.rivalAnswers(studied, rivalOf(studied), map);
    const pick = (id: string) => F.chooseAnswer(studied, id, map);
    expect(gain(pick(list[0].id))).toBeGreaterThan(1);
    expect(gain(pick(list[0].id))).toBeLessThan(10);
    expect(chance(pick(list[0].id)).parts.PREP).toBeGreaterThan(chance(pick(list.at(-1)!.id)).parts.PREP);
    expect(chance(pick(list[0].id)).parts.PREP).toBeCloseTo(chance(studied).parts.PREP, 5);
  });

  it('sem estudar, a resposta do mapa de calor vale menos da metade', () => {
    const [option] = F.openDemoReview(base, map).demoReview!.options;
    const at = (s: FmCareerState) => averagePp(F.rivalAnswers(s, rivalOf(s), map).find((a) => a.id === option.id)!.card);
    expect(at(base)).toBeLessThan(at(F.studyRival(base)) / 2);
  });

  it('um dia já faz ficha, o segundo é o que mais paga, e o quinto quase não acrescenta', () => {
    const at = (days: number) => cardOf(trained(base, ...Array.from({ length: days }, (): TrainingBlockKind => 'AIM_DM')), 'drill-OPENING')?.pp ?? 0;
    const step = [1, 2, 3, 4, 5].map((n) => at(n) - at(n - 1));
    expect(step[0]).toBeGreaterThan(0);
    expect(step[1]).toBeGreaterThan(step[0] * 1.5);
    expect(step[2]).toBeLessThan(step[1]);
    expect(step[4]).toBeLessThan(step[0]);
    expect(step[4]).toBeGreaterThan(0);
    // A semana vira e o assunto volta ao normal.
    expect(cardOf({ ...trained(base, 'AIM_DM', 'AIM_DM'), week: base.week + 1 }, 'drill-OPENING')).toBeUndefined();
  });

  it('o assunto que responde ao treino do rival rende o dobro', () => {
    const block: Record<string, TrainingBlockKind> = { OPENING: 'AIM_DM', RETAKE: 'RETAKE', EXECUTE: 'UTILITARIO', TRADES: 'SCRIM' };
    const value = (s: FmCareerState, topic: MatchTopic) => averagePp(cardOf(trained(s, block[topic], block[topic]), `drill-${topic}`)!);
    const askers = rivals(base);
    for (const topic of ['OPENING', 'RETAKE', 'EXECUTE', 'TRADES'] as const) {
      const asked = askers.find((s) => F.rivalAsk(s, rivalOf(s)) === topic)!;
      const other = askers.find((s) => F.rivalAsk(s, rivalOf(s)) !== topic)!;
      expect(value(asked, topic) - value(other, topic)).toBeCloseTo(F.sharpnessOf(2), 1);
    }
  });

  it('o trabalho de domingo leva os dois dias dele para uma ficha só', () => {
    const base = rivals(week()).find((s) => F.rivalAsk(s, rivalOf(s)) !== 'RETAKE')!;
    const plan = { topic: 'RETAKE' as const, answer: 'DRILL' as const, before: { won: 1, total: 4 }, opponentId: 'x', mapId: map, openedAbsWeek: F.absWeek(base) - 1 };
    const level = (s: FmCareerState) => averagePp(cardOf(s, 'drill-RETAKE') ?? { pp: 0, when: 'RETAKE' });
    const drilled = { ...trained(base, 'RETAKE', 'RETAKE'), workPlan: plan };
    expect(cardOf(drilled, 'focus')!.pp).toBeGreaterThan(3);
    expect(level(drilled)).toBeCloseTo(level(base), 5);
    // Sem o treino feito, nada.
    expect(cardOf({ ...base, workPlan: plan }, 'focus')).toBeUndefined();
    // O número do botão de domingo é o da ficha.
    expect(cardOf(drilled, 'focus')!.pp).toBe(F.workPp('RETAKE', 'DRILL'));
    for (const answer of ['TALK', 'BOARD'] as const) expect(cardOf({ ...base, workPlan: { ...plan, answer } }, 'focus')!.pp).toBe(F.workPp('RETAKE', answer));
    // Contra quem pede o mesmo assunto, os dias de domingo não valem menos que dois dias de treino.
    const asking = rivals(week()).find((s) => F.rivalAsk(s, rivalOf(s)) === 'RETAKE')!;
    const lifted = averagePp(cardOf({ ...trained(asking, 'RETAKE', 'RETAKE'), workPlan: plan }, 'focus')!);
    expect(lifted).toBeCloseTo(F.sharpnessOf(2) * 2, 1);
  });

  it('livro: cada jogada tem a própria ficha, e tirar uma faz as outras saírem mais', () => {
    const plays = (s: FmCareerState) => cards(s).filter((c) => c.play);
    const [first, second] = F.getMapPlaybook(base, map).plays.TR;
    expect(plays(base).map((c) => c.play)).toEqual(expect.arrayContaining([first, second]));
    const next = F.togglePlay(base, first);
    expect(plays(next).some((c) => c.play === first)).toBe(false);
    const share = (s: FmCareerState) => plays(s).find((c) => c.play === second)!.share!;
    expect(share(next)).toBeGreaterThan(share(base));
    // Os rounds de TR com compra são os mesmos: só se dividem por menos jogadas.
    const total = (s: FmCareerState) => plays(s).reduce((n, c) => n + c.share!, 0);
    expect(total(next)).toBeCloseTo(total(base), 2);
    expect(next.prepDays![`book-${map}`]).toBe(F.absDay(base));
  });

  it('nenhuma semana joga a partida sozinha: tudo no máximo fica abaixo do teto', () => {
    const full = mastered({ ...F.studyRival(base), weeklyPlan: { ...base.weeklyPlan, proficiency: { utility: 100, retake: 100, antiEco: 100 } } }, map);
    const ready = trained(full, 'RETAKE', 'RETAKE', 'AIM_DM', 'AIM_DM', 'SCRIM');
    expect(cards(ready).reduce((n, c) => n + averagePp(c), 0)).toBeLessThan(MAX_BENCH_PP);
    expect(gain(ready)).toBeLessThan(25);
  });
});

describe('o treino deles', () => {
  const at = week();
  const field = rivals(at);
  const THEIRS = { OPENING: 'OPENING', EXECUTE: 'RETAKE', RETAKE: 'EXECUTE', TRADES: 'TRADES' } as const;
  const theirs = (s: FmCareerState, known = true) => F.careerPrep(s, rivalOf(s), s.selectedMapId, known).filter((c) => c.source === 'RIVAL');

  it('todo adversário treinou alguma coisa, e ela tira o mesmo da média seja qual for', () => {
    const topics = new Set<string>();
    for (const s of field) {
      const [card, ...more] = theirs(s);
      expect(more).toEqual([]);
      expect(averagePp(card)).toBeCloseTo(-2.5, 1);
      expect(card.logit).toBeLessThan(0);
      const drill = F.rivalDrill(s, rivalOf(s));
      expect(drill.ask).toBe(THEIRS[drill.topic]);
      topics.add(drill.topic);
    }
    expect([...topics].sort()).toEqual(Object.keys(THEIRS).sort());
  });

  it('o clube, o jeito dele e a semana decidem, e a conta se repete', () => {
    const weeks = (s: FmCareerState) => Array.from({ length: 12 }, (_, i) => F.rivalDrill({ ...s, week: s.week + i }, rivalOf(s)).topic);
    const [one] = field;
    expect(weeks(one)).toEqual(weeks(JSON.parse(JSON.stringify(one)) as FmCareerState));
    expect(new Set(weeks(one)).size).toBeGreaterThan(1);
    // Quem corre treina mira mais que qualquer outra coisa.
    const rush = field.filter((s) => F.rivalStyle(rivalOf(s)).style === 'AGRESSIVO').flatMap(weeks);
    expect(rush.length).toBeGreaterThan(20);
    expect(rush.filter((t) => t === 'OPENING').length / rush.length).toBeGreaterThan(0.4);
  });

  it('sem estudo a tela sabe que eles treinaram e quanto custa, mas não o quê', () => {
    for (const s of field.slice(0, 40)) {
      const [unseen] = F.seenPrep(s, rivalOf(s), s.selectedMapId).filter((c) => c.source === 'RIVAL');
      expect([unseen.when, unseen.label]).toEqual(['ALWAYS', 'Treino deles']);
      const [real] = theirs(s);
      expect(real.secret).toBe(true);
      // A chance escrita não muda por causa do segredo: estudar mostra o que é, e o que tira é o mesmo.
      const studied = F.studyRival(s);
      const [seen] = F.seenPrep(studied, rivalOf(s), s.selectedMapId).filter((c) => c.source === 'RIVAL');
      expect(seen).toEqual({ ...real, secret: undefined });
      expect(Math.abs(averagePp(seen) - averagePp(unseen))).toBeLessThan(0.1);
    }
  });
});

describe('o que a tela promete é o que a partida recebe', () => {
  it('o ganho do estudo e o do treino pedido batem com a chance depois', () => {
    // Um clube médio, com o jogo aberto: é onde cada ponto aparece inteiro.
    let s = F.completeFmVeto(career('m80'));
    const map = s.selectedMapId;
    const move = (kind: F.PrepMove['kind']) => F.prepMoves(s, map).find((m) => m.kind === kind);
    const study = move('STUDY') as { gain: number };
    expect(move('TRAIN')).toBeUndefined();
    // Com o ritmo padrão o estilo não entra: o que muda na chance é só a resposta. O treino deles tira o mesmo com ou sem estudo.
    const pct = () => chance(s).chance * 100;
    const before = pct();
    s = F.studyRival(s);
    expect(study.gain).toBeGreaterThan(1);
    expect(Math.abs(pct() - before - study.gain)).toBeLessThan(0.15);
    expect(move('STUDY')).toBeUndefined();

    // A agenda padrão pode já trazer o bloco: sem ele, a comissão pede os dias.
    s = [0, 1, 2, 3, 4].reduce((n, d) => F.setTrainingBlock(n, d, { kind: 'MEDIA_DAY' }), s);
    const train = move('TRAIN') as Extract<F.PrepMove, { kind: 'TRAIN' }>;
    expect(train).toMatchObject({ topic: F.rivalAsk(s, rivalOf(s)), days: [0, 1], booked: false });
    expect(train.gain).toBeGreaterThan(5);
    s = F.trainAsked(s);
    expect(F.getWeeklySchedule(s).blocks.slice(0, 2).map((b) => b.kind)).toEqual([train.block, train.block]);
    expect(move('TRAIN')).toMatchObject({ booked: true, days: [0, 1] });
    expect(F.trainAsked(s)).toBe(s);
    const { gain: booked } = move('TRAIN') as Extract<F.PrepMove, { kind: 'TRAIN' }>;
    const idle = pct();
    s = F.runScheduleDay(F.runScheduleDay(s, 0), 1);
    expect(move('TRAIN')).toBeUndefined();
    expect(Math.abs(pct() - idle - booked)).toBeLessThan(0.6);
  });

  it('os costumes do rival vão todos para o campo, e a tela só avisa os que o estudo achou', () => {
    const s = week();
    const map = s.selectedMapId;
    const own = F.getHiddenVices(rivalOf(s), s.season).filter((v) => v.mapId === null || v.mapId === map).map((v) => v.kind);
    expect(F.startFmCareerMatch(s).liveMatch!.rivalHabits).toEqual(own.map((kind) => ({ kind, known: false })));
    const studied = F.studyRival(s);
    const found = F.getRevealedVices(studied, 'ADVERSARIO').map((v) => v.kind);
    const habits = F.startFmCareerMatch(studied).liveMatch!.rivalHabits!;
    expect(habits.filter((h) => h.known).map((h) => h.kind)).toEqual(own.filter((k) => found.includes(k)));
    expect(habits.some((h) => h.known)).toBe(true);
  });

  it('quem repete o bomb aparece atacando ele no mapa de calor', () => {
    let checked = 0;
    for (const s of rivals(career())) for (const vice of F.getHiddenVices(rivalOf(s), s.season)) {
      if (vice.kind !== 'EXECUCAO_REPETIDA') continue;
      const rates = F.openDemoReview(s, vice.mapId!).demoReview!.attackRates;
      const seen = { ...s, demoRoom: { ...s.demoRoom, revealed: [vice.id] } };
      const label = F.rivalAnswers(seen, rivalOf(s), vice.mapId!).find((a) => a.habit)!.card.label;
      expect(label).toContain(rates.A > rates.B ? 'o A' : 'o B');
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
  });

  it('save de antes das fichas abre, prepara e joga', () => {
    const old = { ...week() };
    delete old.prepDays;
    expect(cards(old).length).toBeGreaterThan(0);
    expect(F.startFmCareerMatch(old).liveMatch!.prep!.length).toBe(cards(old).length);
  });
});
