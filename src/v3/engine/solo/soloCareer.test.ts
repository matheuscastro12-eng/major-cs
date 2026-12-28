import { describe, expect, it } from 'vitest';
import { createVetoState } from '../../data/initialState.ts';
import { FORMER_CLUBS, getClubById, REAL_CLUBS } from '../../data/realTeams.ts';
import { MAP_IDS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta, VetoState } from '../../types.ts';
import { computeHltvPostMatchSummary, getOpponentScore, getUserScore, tickLiveMatch } from '../liveMatch.ts';
import { advanceReel } from '../highlightReel.ts';
import { adviseVeto, answerVeto, mapSkillEdge } from '../mapVeto.ts';
import type { SaveStorage } from '../storage.ts';
import { getLocale, setLocale, td } from '../../i18n';
import {
  advanceSoloWeek, AIM_FORM, answerSoloEvent, answerSoloPhone, chooseSoloAction, computeHltvRace, computeMajorMvpRace, createSoloCareer, createSoloMatch,
  finishSoloMatch, generateSoloKeyMoment, getScoutRadar, getSoloAttributes, getSoloClub, getSoloClubs, getSoloDuel, getSoloFixture, getSoloForm, getSoloNegotiation, getSoloNextGoal, getSoloReputation, getSoloSession,
  getSoloSimMap, getSoloSquadStatus, getSoloTrustGoal, getSoloVetoSides, loadSoloCareer, mergeRows, previewSoloAction, previewSoloEvent, previewSoloPhone, previewSoloSigning,
  resolveSoloKeyMoment, respondSoloOffer, runSoloWeek, saveSoloCareer, SCOUTED_MAPS, simulateSoloMatch, SOLO_ACTIONS, SOLO_ARCHETYPES, SOLO_LIFE_EVENTS, SOLO_PERKS,
  SOLO_LADDER, SOLO_NICK_MAX, SOLO_PLAYER_ID, SOLO_SAVE_KEY, SOLO_TIRED_AT, SOLO_TIRED_YIELD, soloAbsWeek, soloOfferPitch, soloPerkOverall, soloSkillLevels, tickSoloMatch, unlockSoloPerk,
} from './soloCareer.ts';
import type { CreateSoloInput, SoloAction, SoloCareerState, SoloContract, SoloFixture, SoloGauge, SoloMomentKind, SoloMomentResult, SoloReceiptRow } from './soloCareer.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const meta = metaFiles['/public/maps3d/de_mirage_meta.json'];

const input: CreateSoloInput = { nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed: 7 };
const rookie = (extra: Partial<CreateSoloInput> = {}) => createSoloCareer({ ...input, ...extra });
const signed = (clubId: string, contract: Partial<SoloContract> = {}, state = rookie()): SoloCareerState => ({
  ...state, coachTrust: 80, contract: { clubId, rolePromise: 'ESTRELA', salaryK: 10, monthsLeft: 24, ...contract },
});
const live = (state: SoloCareerState): LiveMatchState => {
  const match = createSoloMatch(state, 'de_mirage');
  expect(match).not.toBeNull();
  return match!;
};
const solo = (m: LiveMatchState) => m.units.find((u) => u.id === SOLO_PLAYER_ID)!;
/** A mesma carreira com estes mapas já jogados: é o que o olheiro lê. */
const seenIn = (kind: SoloFixture['kind'], maps: number, rating: number, state = rookie()): SoloCareerState => {
  const [game] = simulateSoloMatch(state).history;
  return { ...state, careerStats: { ...state.careerStats, maps }, history: Array.from({ length: maps }, (_, i) => ({ ...game, id: `visto-${i}`, rating, fixture: { ...game.fixture, kind } })) };
};
/** Treina e vira semanas até a primeira proposta chegar. */
const untilOffer = (state: SoloCareerState): SoloCareerState => {
  let s = state;
  for (let i = 0; i < 20 && !s.offers.length; i++) s = advanceSoloWeek(runSoloWeek(s, i % 3 === 2 ? ['DESCANSO_MENTAL', 'DM_AIM'] : ['DM_AIM', 'ESTUDO_DEMO']));
  return s;
};
/** Deixa vivos só o jogador e os n primeiros rivais. */
const clutch = (m: LiveMatchState, enemies: number): LiveMatchState => ({
  ...m, roundPhase: 'execute', clutch: { unitId: SOLO_PLAYER_ID, against: enemies },
  units: m.units.map((u, i) => {
    const alive = u.id === SOLO_PLAYER_ID || (i >= 5 && i < 5 + enemies);
    return { ...u, alive, hp: alive ? 100 : 0, hasC4: u.id === SOLO_PLAYER_ID };
  }),
});
const forced = (m: LiveMatchState, won: boolean): LiveMatchState => ({
  ...m, finished: true, winner: won ? 'USER' : 'OPPONENT', scoreTR: won ? 13 : 7, scoreCT: won ? 7 : 13,
  units: m.units.map((u) => (u.id === SOLO_PLAYER_ID ? { ...u, kills: 24, deaths: 12, stats: { ...u.stats, damage: 1900, kastRounds: 16 } } : u)),
});

describe('criação do jogador', () => {
  it('monta o jogador com arquétipo, aparência e save próprio', () => {
    const s = rookie({ appearance: { hairStyle: 'CACHEADO', headsetStyle: 'NEON' } });
    expect(s.player).toMatchObject({ nick: 'faísca', age: 17, nationality: 'BR', city: 'Recife', region: 'BR/SA', role: 'ENTRY' });
    expect(s.player.appearance).toMatchObject({ hairStyle: 'CACHEADO', headsetStyle: 'NEON', skinTone: 'PARDA' });
    expect(s.player.overall).toBeGreaterThan(55);
    expect(s.player.overall).toBeLessThan(72);
    expect(s.player.potential).toBeGreaterThanOrEqual(88);
    expect([s.wealth, s.contract, s.elo]).toEqual([0, null, 1300]);
    expect(SOLO_SAVE_KEY).toBe('rtm-v3-solo-career');
    const other = rookie({ archetype: 'ANCORA_MURO' });
    expect(s.player.attributes[1] - other.player.attributes[1]).toBe(SOLO_ARCHETYPES.AGRO_ENTRY.bonus[1]);
  });

  it('limita a idade, recusa nick vazio e começa na academia do próprio continente', () => {
    expect(rookie({ age: 30 }).player.age).toBe(19);
    expect(rookie({ age: 9 }).player.age).toBe(16);
    expect(() => rookie({ nick: '  ' })).toThrow();
    expect(rookie({ nick: 'x'.repeat(40) }).player.nick).toHaveLength(SOLO_NICK_MAX);
    const br = rookie({ startPath: 'ACADEMIA' });
    expect(getSoloSquadStatus(br)).toBe('ACADEMIA');
    expect(getClubById(br.contract!.clubId)).toMatchObject({ tier: 3, region: 'BR/SA' });
    const sweden = rookie({ nationality: 'se', city: 'Stockholm' });
    expect(sweden.player).toMatchObject({ nationality: 'SE', region: 'EU' });
  });

  it('não carrega nada do Ultimate Team', () => {
    expect(JSON.stringify(rookie())).not.toMatch(/rarity|pack|utCoins|foil/i);
  });
});

describe('rotina da semana', () => {
  it('aceita duas ações e ignora a terceira', () => {
    const two = runSoloWeek(rookie(), ['DM_AIM', 'ESTUDO_DEMO']);
    expect(two.weekActions).toEqual(['DM_AIM', 'ESTUDO_DEMO']);
    expect(chooseSoloAction(two, 'STREAM')).toBe(two);
    expect(advanceSoloWeek(two).weekActions).toEqual([]);
  });

  it('cada ação tem o próprio efeito', () => {
    const base = signed('pain');
    const total = (s: SoloCareerState, at: number) => s.player.attributes[at] + s.player.progress[at];
    const aim = chooseSoloAction(base, 'DM_AIM');
    expect(total(aim, 0)).toBeGreaterThan(total(base, 0));
    expect(aim.player.fatigue).toBeGreaterThan(base.player.fatigue);
    const tactic = chooseSoloAction(base, 'TREINO_TATICO');
    expect([tactic.coachTrust > base.coachTrust, tactic.chemistry > base.chemistry]).toEqual([true, true]);
    const rest = chooseSoloAction({ ...base, player: { ...base.player, fatigue: 70 } }, 'DESCANSO_MENTAL');
    expect(rest.player.fatigue).toBe(42);
    const stream = chooseSoloAction(base, 'STREAM');
    expect(stream.followers).toBeGreaterThan(base.followers);
    expect(stream.wealth).toBeGreaterThan(base.wealth);
    expect(stream.mediaHype).toBeGreaterThan(base.mediaHype);
  });

  it('exausto quase não evolui', () => {
    const s = rookie();
    const tired = { ...s, player: { ...s.player, fatigue: 90 } };
    const gain = (a: SoloCareerState) => chooseSoloAction(a, 'DM_AIM').player.progress[0];
    expect(gain(tired)).toBeLessThan(gain(s) / 2);
  });

  it('seguidores trazem patrocínio que paga toda semana', () => {
    const s = chooseSoloAction({ ...rookie(), followers: 30_000 }, 'STREAM');
    expect(s.sponsors).toEqual(['padaria', 'mousepad']);
    const next = advanceSoloWeek(s);
    expect(next.wealth - s.wealth).toBeGreaterThanOrEqual(430);
  });

  it('perks custam XP, respeitam a árvore e somam atributo de verdade', () => {
    const s = { ...rookie(), xp: 2500 };
    expect(unlockSoloPerk(rookie(), 'GELADO_1VX').player.perks).toEqual([]);
    expect(unlockSoloPerk(s, 'PULSO_PALCO')).toBe(s);
    const cold = unlockSoloPerk(s, 'GELADO_1VX');
    expect(cold.xpSpent).toBe(SOLO_PERKS.find((p) => p.id === 'GELADO_1VX')!.cost);
    expect(getSoloAttributes(cold.player)[4]).toBe(s.player.attributes[4] + 4);
    expect(unlockSoloPerk(cold, 'GELADO_1VX')).toBe(cold);
    expect(unlockSoloPerk(cold, 'PULSO_PALCO').player.perks).toContain('PULSO_PALCO');
  });

  it('dilema muda a carreira uma vez', () => {
    const s = { ...signed('pain'), pendingEvent: SOLO_LIFE_EVENTS.find((e) => e.id === 'coach')! };
    const next = answerSoloEvent(s, 'aceitar');
    expect(next.coachTrust).toBe(89);
    expect(next.pendingEvent).toBeNull();
    expect(answerSoloEvent(next, 'aceitar')).toBe(next);
    expect(answerSoloEvent(s, 'nao-existe')).toBe(s);
  });
});

describe('escada até o topo', () => {
  /** Joga simulando e aceita a primeira proposta melhor. */
  const climb = (start: SoloCareerState, weeks: number, onWeek: (s: SoloCareerState) => void = () => {}) => {
    let s = start;
    for (let i = 0; i < weeks; i++) {
      s = runSoloWeek(s, i % 3 === 2 ? ['DESCANSO_MENTAL', 'TREINO_TATICO'] : ['DM_AIM', 'ESTUDO_DEMO']);
      if (s.pendingEvent) s = answerSoloEvent(s, s.pendingEvent.choices[0].id);
      const [offer] = [...s.offers].sort((a, b) => b.prestige - a.prestige);
      if (offer) s = respondSoloOffer(s, offer.id, 'ACEITAR');
      s = advanceSoloWeek(s);
      onWeek(s);
    }
    return s;
  };

  /** A primeira semana em que isto vale. */
  const climbTo = (when: (s: SoloCareerState) => boolean, start = rookie()): SoloCareerState => {
    let found: SoloCareerState | undefined;
    climb(start, 60, (s) => { if (!found && when(s)) found = s; });
    return found!;
  };

  it('do mix sai a primeira proposta, de um clube real', () => {
    let first: SoloCareerState | null = null;
    climb(rookie(), 15, (s) => { if (!first && s.offers.length) first = s; });
    expect(first).not.toBeNull();
    const [offer] = first!.offers;
    expect(getClubById(offer.clubId)?.name).toBe(offer.clubName);
    expect(offer.salaryK).toBeGreaterThan(0);
    expect(offer.monthsLeft).toBeGreaterThanOrEqual(12);
    const pro = respondSoloOffer(first!, offer.id, 'ACEITAR');
    expect(pro.contract).toMatchObject({ clubId: offer.clubId, rolePromise: offer.rolePromise });
    expect(pro.wealth).toBeGreaterThan(first!.wealth);
    expect(pro.offers).toEqual([]);
    expect(pro.milestones).toContain('primeiro-contrato');
  });

  it('em duas temporadas evolui e joga oficial', () => {
    const start = rookie();
    const end = climb(start, 52, (s) => {
      for (const v of [s.coachTrust, s.chemistry, s.mediaHype, s.player.morale, s.player.fatigue]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
      expect(s.player.overall).toBeLessThanOrEqual(s.player.potential);
      expect(s.clubs).toHaveLength(REAL_CLUBS.length);
      expect(new Set(s.clubs.map((c) => c.vrsRank)).size).toBe(REAL_CLUBS.length);
    });
    expect([end.season, end.week, end.player.age]).toEqual([3, 1, 19]);
    expect(end.player.overall).toBeGreaterThan(start.player.overall + 8);
    expect(end.milestones).toEqual(expect.arrayContaining(['primeira-vitoria', 'primeiro-contrato', 'estreia']));
    expect(getSoloNextGoal(end)?.id).not.toBe('primeira-vitoria');
  });

  it('quase toda carreira passa do Tier 3 em duas temporadas', () => {
    const climbed = [1, 2, 3, 4, 5, 6, 7, 8].filter((seed) => {
      let best = 3;
      climb(rookie({ seed }), 52, (s) => { best = Math.min(best, s.clubs.find((c) => c.id === s.contract?.clubId)?.tier ?? 3); });
      return best < 3;
    });
    expect(climbed.length).toBeGreaterThanOrEqual(6);
  });

  it('um jogo bom na base mexe pouco, e só campeonato oficial abre a porta dos clubes maiores', () => {
    const start = rookie({ startPath: 'ACADEMIA' }), rep = (kind: SoloFixture['kind'], maps: number, rating: number) => getSoloReputation(seenIn(kind, maps, rating, start));
    expect(rep('ACADEMIA', 1, 1.83) - rep('ACADEMIA', 0, 1)).toBeLessThan(1.5);
    expect(rep('ACADEMIA', 8, 1.3)).toBeGreaterThan(rep('ACADEMIA', 1, 1.3) + 1);
    expect(rep('OFICIAL', 8, 1.3)).toBeGreaterThan(rep('ACADEMIA', 8, 1.3) + 0.5);

    const above = (s: SoloCareerState) => getScoutRadar(s).filter((r) => r.tier < 3), asksMaps = (s: SoloCareerState) => above(s).filter((r) => !r.requirements[0].done);
    const [first, many] = [seenIn('ACADEMIA', 1, 1.83, start), seenIn('ACADEMIA', 40, 1.83, start)];
    expect(above(first).length).toBeGreaterThan(0);
    for (const r of above(first)) expect([r.status, r.interestPct <= 55, r.missing]).toEqual(['OBSERVANDO', true, expect.stringMatching(/oficiais que faltam/)]);
    // Quarenta mapas de base não viram campeonato.
    expect(asksMaps(many)).toEqual(above(many));
    expect(asksMaps(seenIn('OFICIAL', SCOUTED_MAPS[2], 1.83, start)).some((r) => r.tier === 2)).toBe(false);
  });

  it('ninguém sobe da base sem as partidas que o coach quer ver, e a tela conta quantas já foram', () => {
    const need = SCOUTED_MAPS[3];
    let s = rookie({ startPath: 'ACADEMIA' });
    for (let played = 0; played < need; played++) {
      expect(getSoloSquadStatus(s)).toBe('ACADEMIA');
      expect(getSoloTrustGoal(s)).toMatchObject({ kind: 'ELENCO', maps: { played, need } });
      // Confiança de sobra, e nenhum outro clube por perto.
      s = advanceSoloWeek({ ...s, coachTrust: 90, offers: [] });
    }
    expect([s.week, s.contract?.rolePromise]).toEqual([need + 1, 'RESERVA']);
    expect(getSoloTrustGoal(s)).toMatchObject({ kind: 'TITULAR' });
    expect(getSoloTrustGoal(s)?.maps).toBeUndefined();
  });

  it('titular fraco numa função não abre a porta de um clube grande', () => {
    for (const role of ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const) {
      // Já viram tudo dele: só a reputação decide.
      const s = seenIn('OFICIAL', 40, 1, { ...rookie({ role }), mediaHype: 0 }), rep = getSoloReputation(s);
      expect(rep).toBeLessThan(75);
      expect(getScoutRadar(s).filter((r) => r.tier < 3 && r.status === 'PRONTO')).toEqual([]);
    }
  });

  it('a proposta que já está na mesa continua de pé com a regra nova', () => {
    const known = climbTo((x) => x.offers.some((o) => o.tier < 3)), [offer] = known.offers.filter((o) => o.tier < 3);
    // O save de antes: o clube grande propôs a quem só tinha jogado na base.
    const old: SoloCareerState = { ...seenIn('ACADEMIA', 2, 1.1, known), offers: [{ ...offer, expiresAbsWeek: soloAbsWeek(known) + 2 }] };
    expect(getScoutRadar(old).find((r) => r.clubId === offer.clubId)).toMatchObject({ status: 'PROPOSTA', missing: null });
    expect(advanceSoloWeek(old).offers.map((o) => o.id)).toContain(offer.id);
    expect(respondSoloOffer(old, offer.id, 'ACEITAR').contract).toMatchObject({ clubId: offer.clubId });
  });

  it('a cadeira na base não cumpre o degrau do clube grande', () => {
    const big = REAL_CLUBS.find((c) => c.tier === 2)!, kid = signed(big.id, { rolePromise: 'ACADEMIA' }, { ...rookie(), clubs: rookie().clubs });
    const tier = kid.clubs.find((c) => c.id === big.id)!.tier;
    expect(tier).toBe(2);
    const step = SOLO_LADDER.find((x) => x.id === 'tier-2')!;
    expect(step.done({ ...kid, coachTrust: 40 })).toBe(false);
    expect(step.done(signed(big.id, { rolePromise: 'RESERVA' }))).toBe(true);
  });

  it('clube de fora e clube de casa trocam vantagens diferentes', () => {
    const star = { ...rookie(), player: { ...rookie().player, attributes: rookie().player.attributes.map(() => 90) as never, overall: 90 }, mediaHype: 60 };
    const seen = { home: false, abroad: false };
    let s: SoloCareerState = seenIn('OFICIAL', 20, 1.2, star);
    for (let i = 0; i < 30 && !(seen.home && seen.abroad); i++) {
      s = advanceSoloWeek({ ...s, offers: [] });
      for (const o of s.offers) {
        expect(o.international).toBe(o.region !== 'BR/SA');
        seen[o.international ? 'abroad' : 'home'] = true;
        const pro = respondSoloOffer(s, o.id, 'ACEITAR');
        expect(pro.chemistry).toBe(o.international ? 28 : 45);
      }
    }
    expect(seen).toEqual({ home: true, abroad: true });
  });

  it('negocia uma vez só, e recusar tira a proposta da mesa', () => {
    const s = untilOffer(rookie()), [offer] = s.offers;
    const talked = respondSoloOffer(s, offer.id, 'NEGOCIAR');
    const after = talked.offers.find((o) => o.id === offer.id);
    if (after) {
      expect(after.negotiated).toBe(true);
      expect(after.salaryK).toBeGreaterThanOrEqual(offer.salaryK);
      expect(respondSoloOffer(talked, offer.id, 'NEGOCIAR')).toBe(talked);
    }
    expect(respondSoloOffer(s, offer.id, 'RECUSAR').offers.some((o) => o.id === offer.id)).toBe(false);
    expect(respondSoloOffer(s, 'x', 'ACEITAR')).toBe(s);
  });

  it('a confiança do coach decide entre banco e titular', () => {
    const bench = signed('furia', { rolePromise: 'RESERVA' });
    expect(getSoloSquadStatus({ ...bench, coachTrust: 40 })).toBe('RESERVA');
    expect(getSoloFixture({ ...bench, coachTrust: 40 })?.kind).toBe('ACADEMIA');
    expect(getSoloSquadStatus({ ...bench, coachTrust: 70 })).toBe('TITULAR');
    expect(getSoloFixture({ ...bench, coachTrust: 70 })?.kind).toBe('OFICIAL');
  });

  it('contrato vence: renovação antes, mercado livre depois', () => {
    let s = signed('pain', { monthsLeft: 4 });
    for (let i = 0; i < 4; i++) s = advanceSoloWeek(s);
    expect(s.offers.some((o) => o.kind === 'RENOVACAO' && o.clubId === 'pain')).toBe(true);
    let free = signed('pain', { monthsLeft: 1 });
    for (let i = 0; i < 4; i++) free = advanceSoloWeek({ ...free, offers: [] });
    expect(free.contract).toBeNull();
    expect(getSoloFixture(free)?.kind).toBe('MIX');
  });
});

describe('corrida da HLTV', () => {
  it('atualiza toda semana e põe quem joga muito no Top 20', () => {
    let s: SoloCareerState = signed('vitality');
    const before = computeHltvRace(s);
    expect(before.eligible).toBe(false);
    for (let i = 0; i < 8; i++) {
      s = advanceSoloWeek(s);
      s = { ...s, contract: { ...s.contract!, monthsLeft: 24 } };
    }
    const view = computeHltvRace(s);
    expect(view.top20).toHaveLength(20);
    expect(view.top20.map((e) => e.rank)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(view.top20.every((e, i) => !i || e.score <= view.top20[i - 1].score)).toBe(true);
    const { seasonStats: t } = s;
    const monster = computeHltvRace({ ...s, seasonStats: { ...t, ratingSum: t.weight * 1.6, impactSum: t.weight * 1.7, trophyPoints: 20, mvps: 2 } });
    expect(monster.user.rank).toBe(1);
    expect(monster.gapToTop20).toBe(0);
    const poor = computeHltvRace({ ...s, seasonStats: { ...t, ratingSum: t.weight * 0.7, impactSum: t.weight * 0.6, trophyPoints: 0, mvps: 0 } });
    expect(poor.user.rank).toBeGreaterThan(20);
    expect(poor.gapToTop20).toBeGreaterThan(0);
  });

  it('temporada sem jogo ainda mostra os números de carreira, e não zeros', () => {
    const check = (s: SoloCareerState) => {
      const { basis, top20 } = computeHltvRace(s);
      expect([s.week, basis]).toEqual([1, 'CARREIRA']);
      for (const e of top20) expect([e.nick, e.rating]).toEqual([e.nick, getClubById(e.clubId!)!.players.find((p) => p.id === e.playerId)!.stats.rating]);
      expect(top20.every((e, i) => e.rating > 1 && (!i || e.rating <= top20[i - 1].rating))).toBe(true);
      expect(computeHltvRace(advanceSoloWeek(s)).basis).toBe('TEMPORADA');
    };
    let s = rookie();
    check(s);
    while (s.season === 1) s = advanceSoloWeek(s);
    check(s);
  });

  it('acompanha o MVP do Major só nas semanas de Major', () => {
    let s: SoloCareerState = signed('vitality');
    while (s.week < 8) s = advanceSoloWeek(s);
    expect(s.majorName).toBe('Major Austin');
    expect(computeMajorMvpRace(s)).toEqual([]);
    expect(getSoloFixture(s)).toMatchObject({ tournamentKind: 'MAJOR', majorStage: 'CHALLENGERS' });
    s = finishSoloMatch(s, forced(live(s), true));
    s = advanceSoloWeek(s);
    expect(s.majorRun).toMatchObject({ cycle: 'austin', stage: 'LEGENDS', eliminated: false });
    const race = computeMajorMvpRace(s);
    expect(race).toHaveLength(10);
    expect(race.some((e) => e.isUser)).toBe(true);
    // Legends vencida é título, e com esse rating o MVP também vem.
    const final = finishSoloMatch(s, forced(live(s), true));
    expect(final.awards[0]).toMatchObject({ kind: 'TROFEU', label: 'Major Austin' });
    expect(final.milestones).toContain('major-campeao');
    expect(advanceSoloWeek(final).awards.some((a) => a.kind === 'MVP_MAJOR')).toBe(true);
  });

  it('fecha a temporada com prêmio e zera a corrida', () => {
    let s: SoloCareerState = { ...signed('vitality'), week: 26 };
    s = { ...s, seasonStats: { ...s.seasonStats, weeks: 20, weight: 22, ratingSum: 22 * 1.5, impactSum: 22 * 1.6, trophyPoints: 30, mvps: 3 } };
    const next = advanceSoloWeek(s);
    expect(next.awards.find((a) => a.kind === 'HLTV_TOP20')?.rank).toBe(1);
    expect([next.season, next.week, next.seasonStats.weeks]).toEqual([2, 1, 0]);
    expect(next.milestones).toEqual(expect.arrayContaining(['top20', 'numero-1']));
  });
});

describe('partida 3D solo', () => {
  it('põe o jogador na vaga da função, com colegas e rivais reais', () => {
    const s = signed('furia');
    const m = live(s);
    expect(m.units.slice(0, 5).map((u) => u.role)).toEqual(['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR']);
    expect(m.units[2]).toMatchObject({ id: SOLO_PLAYER_ID, nick: 'faísca' });
    expect(m.units.slice(0, 5).map((u) => u.nick)).toEqual(expect.arrayContaining(['FalleN', 'KSCERATO']));
    expect(getClubById(m.opponent.id)).toBeDefined();
    expect(m.units).toHaveLength(10);
    expect(new Set(live(rookie()).units.map((u) => u.id)).size).toBe(10);
  });

  it('clutch 1v2 gera três escolhas com risco e chance, e perk aumenta a chance', () => {
    const s = signed('furia');
    const m = clutch(live(s), 2);
    const moment = generateSoloKeyMoment(m, s.player)!;
    expect(moment).toMatchObject({ kind: 'CLUTCH', title: `Clutch 1v2 no Site ${m.targetSite}`, enemiesAlive: 2 });
    expect(moment.choices).toHaveLength(3);
    expect(new Set(moment.choices.map((c) => c.risk))).toEqual(new Set(['BAIXO', 'MEDIO', 'ALTO']));
    for (const c of moment.choices) {
      expect(c.successPct).toBeGreaterThanOrEqual(5);
      expect(c.successPct).toBeLessThanOrEqual(95);
      expect(c.reward).not.toBe(c.penalty);
    }
    const cold = generateSoloKeyMoment(m, { ...s.player, perks: ['GELADO_1VX'] })!;
    expect(cold.choices[0].successPct).toBeGreaterThan(moment.choices[0].successPct + 9);
    expect(generateSoloKeyMoment(m, s.player)).toEqual(moment);
  });

  it('reconhece retake, eco, call no 11-11 e entrada', () => {
    const s = signed('furia');
    const m = live(s);
    const kind = (change: Partial<LiveMatchState>) => generateSoloKeyMoment({ ...m, ...change }, s.player);
    const asCt: Partial<LiveMatchState> = { userSide: 'CT', units: m.units.map((u) => ({ ...u, side: u.side === 'TR' ? 'CT' as const : 'TR' as const })) };
    expect(kind({ ...asCt, roundPhase: 'postplant', c4State: 'planted', c4Site: 'A', c4TimerSec: 14 })?.title).toBe('Retake com 14s na C4');
    expect(kind({ ecoSide: 'TR', roundElapsedSec: 8 })?.title).toBe('Eco heroica de Deagle');
    expect(kind({ round: 23, scoreTR: 11, scoreCT: 11 })?.title).toBe('Sua call no 11–11');
    const entries = Array.from({ length: 12 }, (_, i) => kind({ round: i + 1, roundPhase: 'execute' })?.title);
    expect(entries).toContain('A entrada é sua');
    expect(kind({ roundPhase: 'ended' })).toBeNull();
    expect(generateSoloKeyMoment({ ...m, solo: undefined }, s.player)).toBeNull();
  });

  it('momento repetido dá a vez aos outros e, quando volta, não conta a mesma história', async () => {
    const s = signed('furia');
    const m = live(s);
    const past = (...list: [SoloMomentKind, number][]) => list.map(([kind, round]) => ({ kind, round }) as SoloMomentResult);
    const eco = (round: number, resolved: SoloMomentResult[]) =>
      generateSoloKeyMoment({ ...m, round, ecoSide: 'TR', roundElapsedSec: 8, scoreTR: 3, scoreCT: 5, solo: { ...m.solo!, resolved } }, s.player);
    const [first, second, third] = [
      eco(2, []), eco(8, past(['ECO_DEAGLE', 2])), eco(12, past(['ECO_DEAGLE', 2], ['ECO_DEAGLE', 8], ['ENTRY', 9], ['CLUTCH', 10])),
    ].map((x) => x!);
    // Cedo demais: um momento só no meio, e menos de seis rounds.
    expect(eco(6, past(['ECO_DEAGLE', 2], ['ENTRY', 4]))).toBeNull();
    expect(eco(6, past(['ECO_DEAGLE', 2], ['ENTRY', 4], ['CLUTCH', 4]))?.kind).toBe('ECO_DEAGLE');
    expect([first, second, third].map((x) => x.kind)).toEqual(['ECO_DEAGLE', 'ECO_DEAGLE', 'ECO_DEAGLE']);
    for (const key of ['title', 'situation'] as const) expect(new Set([first, second, third].map((x) => x[key])).size).toBe(3);
    expect(second.situation).toContain('3–5');
    // O clutch é da situação: vem sempre que ela vem.
    const alone = clutch({ ...m, round: 9, solo: { ...m.solo!, resolved: past(['CLUTCH', 8]) } }, 2);
    expect(generateSoloKeyMoment(alone, s.player)?.kind).toBe('CLUTCH');

    const before = getLocale();
    for (const code of ['en', 'fr', 'de', 'ru', 'zh-CN', 'ja', 'kk', 'pl', 'tr'] as const) {
      await setLocale(code);
      for (const x of [first, second, third]) for (const text of [x.title, x.situation]) expect([code, td(text)]).not.toEqual([code, text]);
    }
    await setLocale(before);
  });

  /** Mesma situação com rounds diferentes até sair o resultado pedido. */
  function resolveUntil(success: boolean, choiceId: string) {
    const s = signed('furia');
    for (let round = 1; round < 60; round++) {
      const m = { ...clutch(live(s), 2), round };
      const moment = generateSoloKeyMoment(m, s.player)!;
      const done = resolveSoloKeyMoment(m, s, moment.id, choiceId);
      if (done.result!.success === success) return { s, m, moment, done };
    }
    throw new Error('resultado não apareceu');
  }

  it('clutch vencido fecha o round, entra nas estatísticas e na narração', () => {
    const { s, m, moment, done } = resolveUntil(true, 'isolar');
    const result = done.result!;
    expect(result).toMatchObject({ kills: 2, died: false, success: true });
    expect(solo(done.match).kills).toBe(solo(m).kills + 2);
    expect(solo(done.match).tilt).toBeGreaterThan(solo(m).tilt);
    expect(done.match.killFeed.slice(0, 2).every((k) => k.killer === 'faísca')).toBe(true);
    expect(done.match.liveComms[0]).toMatchObject({ speaker: 'CASTER', text: result.callout });
    expect(done.state.coachTrust).toBe(s.coachTrust + result.coachTrustDelta);
    expect(done.state.mediaHype).toBeGreaterThan(s.mediaHype);
    expect(done.state.xp).toBeGreaterThan(s.xp);
    const after = tickLiveMatch(done.match, 0.2, meta);
    expect(after.roundLog[after.roundLog.length - 1]).toMatchObject({ winner: 'USER' });
    expect(solo(after).stats.clutchesWon).toBe(1);
    const rating = (x: LiveMatchState) => computeHltvPostMatchSummary(x).players.find((p) => p.id === SOLO_PLAYER_ID)!.rating;
    expect(rating(after)).toBeGreaterThan(rating(m));
    // O mesmo momento não vale duas vezes.
    expect(resolveSoloKeyMoment(done.match, done.state, moment.id, 'isolar').result).toBeNull();
  });

  it('clutch perdido custa o round, uma morte e a confiança', () => {
    const { s, m, done } = resolveUntil(false, 'avancar');
    expect(done.result).toMatchObject({ kills: 0, died: true });
    expect(solo(done.match).deaths).toBe(solo(m).deaths + 1);
    expect(solo(done.match).tilt).toBeLessThan(solo(m).tilt);
    expect(done.state.coachTrust).toBeLessThan(s.coachTrust);
    const after = tickLiveMatch(done.match, 0.2, meta);
    expect(after.roundLog[after.roundLog.length - 1]).toMatchObject({ winner: 'OPPONENT' });
  });

  it('a taxa real de sucesso acompanha a chance mostrada', () => {
    const s = signed('furia');
    let wins = 0;
    let shown = 0;
    const n = 400;
    const base = clutch(live(s), 2);
    for (let i = 0; i < n; i++) {
      const m = { ...base, id: `taxa-${i}` };
      const moment = generateSoloKeyMoment(m, s.player)!;
      shown = moment.choices[0].successPct;
      wins += Number(resolveSoloKeyMoment(m, s, moment.id, 'isolar').result!.success);
    }
    expect(Math.abs((100 * wins) / n - shown)).toBeLessThan(8);
  });

  it('defuse ninja encerra o round para o CT', () => {
    const s = signed('furia');
    const base = clutch(live(s), 1);
    const ct: LiveMatchState = {
      ...base, userSide: 'CT', roundPhase: 'postplant', c4State: 'planted', c4Site: 'A', c4TimerSec: 12,
      units: base.units.map((u) => ({ ...u, hasC4: false, side: u.side === 'TR' ? 'CT' : 'TR' })),
    };
    for (let round = 1; round < 60; round++) {
      const m = { ...ct, round };
      const done = resolveSoloKeyMoment(m, s, generateSoloKeyMoment(m, s.player)!.id, 'ninja');
      if (!done.result!.success) continue;
      const after = tickLiveMatch(done.match, 0.2, meta);
      expect(after.roundLog[0]).toMatchObject({ winner: 'USER', reason: 'DEFUSE' });
      return;
    }
    throw new Error('nenhum defuse');
  });

  it('a cena da eco abre com a Deagle na mão, antes da escolha', () => {
    const s = signed('furia');
    const m = tickSoloMatch({ ...live(s), round: 2, ecoSide: 'TR', roundElapsedSec: 5.9 }, s.player, 1, meta);
    expect([m.solo!.pending?.kind, solo(m).weapon]).toEqual(['ECO_DEAGLE', 'Desert Eagle']);
  });

  it('nos melhores momentos nenhuma decisão da carreira é pulada', () => {
    let state = signed('furia');
    let m = live(state);
    let answered = 0;
    for (let t = 0; t < 60_000 && !m.finished; t++) {
      m = advanceReel(m, 2, (x, sec) => tickSoloMatch(x, state.player, sec / x.speed, meta), (x) => !!x.solo?.pending);
      const pending = m.solo!.pending;
      if (!pending) continue;
      expect(advanceReel(m, 2, (x, sec) => tickSoloMatch(x, state.player, sec, meta))).toBe(m);
      ({ match: m, state } = resolveSoloKeyMoment(m, state, pending.id, pending.choices[0].id));
      answered++;
    }
    expect(m.finished).toBe(true);
    expect(answered).toBeGreaterThan(0);
    expect(m.solo!.resolved).toHaveLength(answered);
  });

  it('partida inteira: pausa em cada momento, termina e fecha a semana uma vez', () => {
    let state = signed('furia');
    let m = live(state);
    const seen: string[] = [];
    for (let t = 0; t < 9000 && !m.finished; t++) {
      m = tickSoloMatch(m, state.player, 1, meta);
      const pending = m.solo!.pending;
      if (!pending) continue;
      expect(m.paused).toBe(true);
      expect(tickSoloMatch(m, state.player, 1, meta)).toBe(m);
      seen.push(pending.id);
      const done = resolveSoloKeyMoment(m, state, pending.id, pending.choices[seen.length % 3].id);
      expect(done.match.paused).toBe(false);
      ({ match: m, state } = done);
    }
    expect(m.finished).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen).size).toBe(seen.length);
    expect(finishSoloMatch(state, { ...m, finished: false })).toBe(state);

    const closed = finishSoloMatch(state, m);
    expect(closed.history[0]).toMatchObject({
      playedLive: true, scoreUser: getUserScore(m), scoreOpponent: getOpponentScore(m), kills: solo(m).kills, deaths: solo(m).deaths,
    });
    expect(closed.history[0].moments).toHaveLength(seen.length);
    expect(closed.careerStats.maps).toBe(1);
    expect(closed.seasonStats.weeks).toBe(1);
    expect(closed.xp).toBeGreaterThan(state.xp);
    expect(closed.news[0].id).not.toBe(state.news[0].id);
    expect(finishSoloMatch(closed, m)).toBe(closed);
    expect(createSoloMatch(closed)).toBeNull();
  }, 30_000);

  it('o frente a frente com o rival de geração sai da partida, e é o mesmo que o recibo guarda', () => {
    const start = rookie({ startPath: 'ACADEMIA' }), s = [0, 1, 2, 3].map((n) => ({ ...start, week: 1 + n })).find((x) => getSoloFixture(x)?.duel)!;
    const m = forced(live(s), true), duel = getSoloDuel(s, m)!, [mine, his] = [SOLO_PLAYER_ID, s.nemesis.playerId].map((id) => computeHltvPostMatchSummary(m).players.find((p) => p.id === id)!.rating);
    expect(duel).toEqual({ nick: s.nemesis.nick, rating: his, won: mine >= his });
    expect(finishSoloMatch(s, m).history[0].duel).toEqual(duel);
    // Sem o rival do outro lado não há duelo.
    const alone = [0, 1, 2, 3].map((n) => ({ ...start, week: 1 + n })).find((x) => getSoloFixture(x) && !getSoloFixture(x)!.duel)!;
    expect(getSoloDuel(alone, forced(live(alone), true))).toBeUndefined();
  });

  it('só o IGL chama o jogo, e o domínio do mapa pesa na força do time', () => {
    expect(live(rookie({ role: 'IGL' })).coach).toBeDefined();
    expect(live(rookie()).coach).toBeUndefined();
    const s = signed('furia');
    const { us, them } = getSoloVetoSides(s)!;
    const force = (id: MapId) => createSoloMatch(s, id)!.units[0].skill;
    const edge = (id: MapId) => us.mapWinrates[id] - them.mapWinrates[id];
    const [worst, best] = [...MAP_IDS].sort((a, b) => edge(a) - edge(b)).filter((_, i, all) => i === 0 || i === all.length - 1);
    expect(force(best) - force(worst)).toBeCloseTo((edge(best) - edge(worst)) / 10, 6);
    expect(getSoloVetoSides(s)).toEqual(getSoloVetoSides(s));
  });

  it('a semana simulada joga no mapa do veto, e o domínio dele pesa como na jogada', () => {
    const decided = (mapId: MapId): VetoState => ({ ...createVetoState('BO1'), completed: true, pickedMaps: [mapId] });
    const wins = { good: 0, bad: 0 };
    const rating = { good: 0, bad: 0 };
    for (let seed = 1; seed <= 200; seed++) {
      const s = signed('furia', {}, rookie({ seed }));
      const { us, them } = getSoloVetoSides(s)!;
      const maps = [...MAP_IDS].sort((a, b) => mapSkillEdge(us, them, b) - mapSkillEdge(us, them, a));
      for (const [side, mapId] of [['good', maps[0]], ['bad', maps[6]]] as const) {
        const [record] = simulateSoloMatch(s, decided(mapId)).history;
        expect(record).toMatchObject({ mapId, playedLive: false });
        wins[side] += Number(record.result === 'V');
        rating[side] += record.rating / 200;
      }
    }
    expect(wins.good).toBeGreaterThan(wins.bad);
    expect(rating.good).toBeGreaterThan(rating.bad);
  });

  it('veto pela metade o assistente termina, sem trazer de volta o mapa banido; sem veto, ele faz tudo', () => {
    const s = signed('furia');
    const { us, them } = getSoloVetoSides(s)!;
    const start = createVetoState('BO1');
    for (const ban of MAP_IDS) {
      const half = answerVeto(start, ban, us, them);
      const mapId = getSoloSimMap(s, half)!;
      expect(half.available).toContain(mapId);
      expect(advanceSoloWeek(s, half).history[0].mapId).toBe(mapId);
    }
    expect(getSoloSimMap(s)).toBe(getSoloSimMap(s, answerVeto(start, adviseVeto(start, us, them)!, us, them)));
    expect(advanceSoloWeek(s).history[0].mapId).toBe(getSoloSimMap(s));
    expect(getSoloSimMap(simulateSoloMatch(s))).toBeNull();
  });

  it('partida em andamento trava a semana', () => {
    const s = signed('furia');
    const playing = { ...s, liveMatch: live(s) };
    expect(advanceSoloWeek(playing)).toBe(playing);
    expect(chooseSoloAction(playing, 'DM_AIM')).toBe(playing);
  });
});

describe('recibos', () => {
  const actions = Object.keys(SOLO_ACTIONS) as SoloAction[];
  const diff = (rows: SoloReceiptRow[], gauge: SoloGauge) => rows.filter((r) => r.gauge === gauge).reduce((n, r) => n + r.to - (r.from ?? r.to), 0);

  it('o que a tela promete antes do clique é o que o recibo registra depois', () => {
    const s = { ...signed('pain'), pendingEvent: SOLO_LIFE_EVENTS.find((e) => e.id === 'coach')! };
    for (const action of actions) {
      const after = chooseSoloAction(s, action);
      expect(after.receipts![0]).toMatchObject({ kind: 'ROTINA', action, week: s.week, rows: previewSoloAction(s, action) });
      expect(diff(after.receipts![0].rows, 'XP')).toBe(after.xp - s.xp);
      expect(diff(after.receipts![0].rows, 'FADIGA')).toBe(after.player.fatigue - s.player.fatigue);
      expect(diff(after.receipts![0].rows, 'DINHEIRO')).toBe(after.wealth - s.wealth);
    }
    for (const choice of s.pendingEvent.choices) expect(answerSoloEvent(s, choice.id).receipts![0].rows).toEqual(previewSoloEvent(s, choice.id));
    const market = untilOffer(rookie());
    const [offer] = market.offers;
    expect(respondSoloOffer(market, offer.id, 'ACEITAR').receipts![0]).toMatchObject({ kind: 'ASSINOU', name: offer.clubName, rows: previewSoloSigning(market, offer.id) });
  });

  it('no celular também, e a pressão entra no recibo', () => {
    const pressed = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      // Sem clube não há torcida rival provocando.
      let s = seed % 2 ? rookie({ seed }) : signed('pain', {}, rookie({ seed }));
      for (let week = 0; week < 8; week++) {
        for (const m of s.immersion.phone.messages.filter((x) => !x.answeredId)) {
          for (const r of m.replies) {
            const promised = previewSoloPhone(s, m.id, r.id);
            const next = answerSoloPhone(s, m.id, r.id);
            const { rows } = next.receipts![0];
            const trust = diff(rows, 'COACH');
            expect({ morale: diff(rows, 'MORAL'), pressure: diff(rows, 'PRESSAO'), hype: diff(rows, 'HYPE'), ...(trust && { trust }) }).toEqual(promised);
            expect(next.immersion.phone.messages.find((x) => x.id === m.id)!.moved).toEqual(promised);
            if (promised.pressure) pressed.add(r.id);
          }
        }
        s = advanceSoloWeek(s);
      }
    }
    expect([...pressed]).toEqual(expect.arrayContaining(['foco', 'correria', 'responder', 'classe', 'silenciar']));
  });

  it('cada ponto de pressão no celular pesa na força do próximo jogo', () => {
    const s = signed('pain');
    const form = (pressure: number) => getSoloForm({ ...s, immersion: { ...s.immersion, phone: { ...s.immersion.phone, pressure } } });
    for (let p = 10; p < 90; p++) expect(form(p).total).toBeGreaterThan(form(p + 1).total);
    expect(form(35).parts.find((x) => x.key === 'CELULAR')!.value).toBe(0);
  });

  it('duas sessões iguais entram somadas', () => {
    const s = signed('pain');
    const two = runSoloWeek(s, ['DM_AIM', 'DM_AIM']);
    const aim = mergeRows(two.receipts!).find((r) => r.gauge === 'ATRIBUTO' && r.at === 0)!;
    expect([aim.from, aim.to]).toEqual([soloSkillLevels(s.player)[0], soloSkillLevels(two.player)[0]]);
  });

  it('dois treinos por semana viram ponto: em duas semanas descansado, em quatro exausto', () => {
    const weeksToPoint = (fatigue: number) => {
      let s = signed('pain');
      s = { ...s, player: { ...s.player, progress: s.player.progress.map(() => 0) as never } };
      const start = s.player.attributes[0];
      for (let week = 1; week <= 12; week++) {
        s = runSoloWeek({ ...s, weekActions: [], player: { ...s.player, fatigue } }, ['DM_AIM', 'DM_AIM']);
        if (s.player.attributes[0] > start) return week;
      }
      return Infinity;
    };
    expect(weeksToPoint(20)).toBeLessThanOrEqual(2);
    expect(weeksToPoint(90)).toBeLessThanOrEqual(4);
    expect(weeksToPoint(90)).toBeGreaterThan(weeksToPoint(20));
  });

  it('o rendimento sai da fadiga de antes da sessão, a mesma que a tela mostra', () => {
    const at = (fatigue: number) => { const s = signed('pain'); return { ...s, player: { ...s.player, fatigue } }; };
    const gain = (fatigue: number) => diff(chooseSoloAction(at(fatigue), 'DM_AIM').receipts![0].rows.slice(0, 1), 'ATRIBUTO');
    expect(getSoloSession(at(SOLO_TIRED_AT - 1), 'DM_AIM')).toEqual({ tired: false, repeated: false, yield: 1 });
    expect(getSoloSession(at(SOLO_TIRED_AT), 'DM_AIM').yield).toBe(SOLO_TIRED_YIELD);
    expect(gain(SOLO_TIRED_AT - 1)).toBeCloseTo(gain(20), 2);
    expect(gain(SOLO_TIRED_AT) / gain(20)).toBeCloseTo(SOLO_TIRED_YIELD, 1);
  });

  it('negociar segue a chance mostrada, e o recibo guarda a chance do que aconteceu', () => {
    const s = untilOffer(rookie());
    const [offer] = s.offers;
    const odds = getSoloNegotiation(s, offer);
    expect(odds.better + odds.same + odds.lose).toBeCloseTo(1);
    const seen = { NEGOCIOU_MELHOR: 0, NEGOCIOU_IGUAL: 0, NEGOCIOU_PERDEU: 0 };
    for (let seed = 1; seed <= 600; seed++) {
      const after = respondSoloOffer({ ...s, seed }, offer.id, 'NEGOCIAR');
      const receipt = after.receipts![0];
      const kind = receipt.kind as keyof typeof seen;
      seen[kind]++;
      const left = after.offers.find((o) => o.id === offer.id);
      expect(!left).toBe(kind === 'NEGOCIOU_PERDEU');
      expect(receipt.odds).toBeCloseTo({ NEGOCIOU_MELHOR: odds.better, NEGOCIOU_IGUAL: odds.same, NEGOCIOU_PERDEU: odds.lose }[kind]);
      if (kind === 'NEGOCIOU_MELHOR') expect(left).toMatchObject({ salaryK: odds.salaryK, signingBonus: odds.signingBonus, rolePromise: odds.rolePromise });
      if (left) expect(left.pitch).toBe(soloOfferPitch(left));
    }
    expect(seen.NEGOCIOU_MELHOR / 600).toBeCloseTo(odds.better, 1);
    expect(seen.NEGOCIOU_PERDEU / 600).toBeCloseTo(odds.lose, 1);
  });

  it('toda habilidade da loja mexe em alguma coisa que o jogo lê', () => {
    const s = { ...signed('pain'), xp: 99_999 };
    for (const perk of SOLO_PERKS) {
      const owner = { ...s, player: { ...s.player, perks: perk.requires ? [perk.requires] : [] } };
      const after = unlockSoloPerk(owner, perk.id);
      const [receipt] = after.receipts!;
      expect(receipt.rows.filter((r) => r.gauge === 'ATRIBUTO').map((r) => [r.at, Math.round(r.to - r.from!)])).toEqual(expect.arrayContaining(perk.attributes.map(([at, by]) => [at, by])));
      expect(diff(receipt.rows, 'XP')).toBe(-perk.cost);
      expect(diff(receipt.rows, 'OVR')).toBe(soloPerkOverall(owner, perk.id));
      expect(perk.attributes.length + Object.keys(perk.moments).length).toBeGreaterThan(0);
    }
  });

  it('a conta da partida fecha: a soma das causas é o que mudou', () => {
    let played = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = { ...signed('pain', {}, rookie({ seed })), coachTrust: 60, chemistry: 50, mediaHype: 40 };
      const calm = { ...s, player: { ...s.player, morale: 55, fatigue: 30 } };
      const after = advanceSoloWeek(calm).receipts!.find((r) => r.kind === 'PARTIDA');
      if (!after) continue;
      played++;
      const steps = (after.notes ?? []).filter((n) => n.code === 'DEGRAU').reduce((n, x) => n + x.value!, 0);
      for (const gauge of ['XP', 'MORAL', 'COACH', 'QUIMICA', 'HYPE', 'SEGUIDORES', 'DINHEIRO', 'FADIGA', 'RANKING', 'PRESSAO'] as const) {
        const parts = after.causes!.reduce((n, c) => n + diff(c.rows, gauge), gauge === 'XP' ? steps : 0);
        expect([gauge, parts]).toEqual([gauge, diff(after.rows, gauge)]);
      }
    }
    expect(played).toBeGreaterThan(6);
  });

  it('a força mostrada é a soma das parcelas', () => {
    const s = signed('pain');
    const form = getSoloForm({ ...s, player: { ...s.player, fatigue: 90 }, weekActions: ['DM_AIM'] });
    expect(form.parts.reduce((n, p) => n + p.value, 0)).toBeCloseTo(form.total);
    expect(form.parts.find((p) => p.key === 'MIRA')?.value).toBe(AIM_FORM);
    expect(form.parts.find((p) => p.key === 'FADIGA')!.value).toBeLessThan(0);
  });

  it('save de antes dos recibos continua valendo, e a fila não cresce sem fim', () => {
    const old: SoloCareerState = JSON.parse(JSON.stringify({ ...signed('pain'), receipts: undefined }));
    expect('receipts' in old).toBe(false);
    let s = chooseSoloAction(old, 'STREAM');
    expect(s.receipts).toHaveLength(1);
    for (let i = 0; i < 12; i++) s = advanceSoloWeek(runSoloWeek({ ...s, weekActions: [] }, ['DM_AIM', 'DESCANSO_MENTAL']));
    expect(s.receipts).toHaveLength(16);
    expect(new Set(s.receipts!.map((r) => r.n)).size).toBe(16);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('save', () => {
  it('vai e volta idêntico, e save corrompido vira null', () => {
    const data = new Map<string, string>();
    const storage: SaveStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
    const s = advanceSoloWeek(signed('furia'));
    expect(saveSoloCareer(s, storage)).toBe(true);
    expect(loadSoloCareer(storage)).toEqual(s);
    data.set(SOLO_SAVE_KEY, '{quebrado');
    expect(loadSoloCareer(storage)).toBeNull();
    data.set(SOLO_SAVE_KEY, '{"version":9}');
    expect(loadSoloCareer(storage)).toBeNull();
    // Sem localStorage nenhum, nada quebra.
    expect(saveSoloCareer(s)).toBe(false);
    expect(loadSoloCareer()).toBeNull();
  });

  it('save de antes de um clube sair do circuito abre, mostra o clube e segue jogando', () => {
    const data = new Map<string, string>();
    const storage: SaveStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
    const s = advanceSoloWeek(signed('furia')), last = s.clubs.length - 1;
    const gone = FORMER_CLUBS.find((c) => c.players.some((p) => p.isStarter))!;
    // O jogador está num clube que saiu, e a corrida cita alguém dele e alguém que não existe mais.
    const old: SoloCareerState = {
      ...s, contract: { ...s.contract!, clubId: gone.id }, clubs: s.clubs.map((c, i) => (i === last ? { ...c, id: gone.id } : c)),
      race: s.race.map((r, i) => (i === 3 ? { ...r, playerId: gone.players[0].id } : i === 9 ? { ...r, playerId: 'clube-ninguem' } : r)),
    };
    expect(saveSoloCareer(old, storage)).toBe(true);
    const back = loadSoloCareer(storage)!;
    expect(getSoloClub(back)?.name).toBe(gone.name);
    expect(getSoloClubs(back).map((c) => c.id)).toContain(gone.id);
    expect([back.race.length, new Set(back.race.map((r) => r.playerId)).size]).toEqual([s.race.length, s.race.length]);
    expect(back.race.map((r) => r.playerId)).toContain(gone.players[0].id);
    expect(back.race.map((r) => r.playerId)).not.toContain('clube-ninguem');
    expect(computeHltvRace(back).top20).toHaveLength(20);
    expect(advanceSoloWeek(back).week).toBe(back.week + 1);
  });
});
