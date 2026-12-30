// O banco do Ultimate: o estilo do rival sai das cartas dele e é o que entra em campo em todo modo da casa; o técnico
// certo pesa; e a chance que a tela mostra é a da partida que abre.
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, MapId, MapMeta, TeamStyle } from '../../types.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { counterOf, matchupPp, rivalRead, TEAM_STYLES } from '../coach.ts';
import { averagePp } from '../prep.ts';
import { averageOverall, createUtCard } from './cards.ts';
import { COACH_PP } from './coaching.ts';
import { lineupTeamwork, UT_COACHES, UT_SPECIAL_COACHES } from './chemistry.ts';
import { benchOf, buildUtMatch } from './matchFlow.ts';
import * as U from './utEngine.ts';
import type { UtCard, UtRival, UtState } from './utEngine.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (mapId: string) => metaFiles[`/public/maps3d/${mapId}_meta.json`];

const FRIDAY = Date.UTC(2026, 11, 25, 15);
/** Clube que já passou das primeiras semanas (prêmio na hora, chances cheias) e tem caixa. O clube novo está em pacing.test.ts. */
const club = (seed = 5): UtState => ({ ...U.createUtState({ clubName: 'Brasa', clubTag: 'brs', seed, now: FRIDAY - 90 * 86_400_000 }), utCoins: 85_000 });
const calling = (coachId: string | null, s = club()): UtState => U.setCoach(s, coachId).state;
const ended = (match: LiveMatchState, won: boolean): LiveMatchState =>
  ({ ...match, finished: true, winner: won ? 'USER' : 'OPPONENT', scoreTR: won ? 13 : 7, scoreCT: won ? 7 : 13, userSide: 'TR' });
const bans = (s: UtState): MapId[] => {
  const list: MapId[] = [];
  while (!U.arenaVeto(s, list).mapId) list.push(U.arenaVeto(s, list).available[0]);
  return list;
};
const drafting = (s = club()): UtState => U.startUtDraft(s, FRIDAY).state;
const drafted = (s = drafting()): UtState => {
  const { offers, coachOffers, mapOffers } = s.draft!;
  const picks = [...Object.entries(offers).map(([role, cards]) => [role, cards[0].id]), ['COACH', coachOffers[0]], ['MAPA', mapOffers[0]]];
  return picks.reduce((state, [slot, id]) => U.pickDraftSlot(state, slot as U.DraftSlot, id).state, s);
};
/** Os rivais da casa: os da Arena e as Squad Battles de doze clubes. Com menos, falta um jogo parelho em algum estilo. */
const houses: UtRival[] = [
  ...U.communityOpponents().map((o) => U.houseRival(o.id)!),
  ...Array.from({ length: 12 }, (_, i) => club(i + 1)).flatMap((s) => s.squadBattles.map(U.battleRival)),
];
/** O rival da casa daquele estilo mais parelho com o clube: longe disso, a mesma vantagem rende menos chance. */
const evenRival = (s: UtState, style: TeamStyle): UtRival => {
  const gap = (rival: UtRival) => Math.abs(U.utChance(U.clubFixture(s, rival, 'de_mirage', FRIDAY))! - 0.5);
  return houses.filter((r) => U.readSquad(r.squad).style === style).reduce((a, b) => (gap(b) < gap(a) ? b : a));
};

/** Todo modo contra a casa: quem a tela anuncia e a partida que abre. */
function houseModes(s: UtState): [string, UtRival, LiveMatchState][] {
  const weekend = U.startWeekendMajor(s, FRIDAY).state;
  const totw = U.totwBattle(U.weekOf(FRIDAY));
  const featured = U.getFeaturedSquads(s, FRIDAY)[0];
  const { level } = U.FEATURED_DIFFICULTIES[0];
  const draft = drafted(drafting(s));
  return [
    ['Squad Battles', U.battleRival(s.squadBattles[0]), U.createSquadBattleMatch(s, s.squadBattles[0].id, undefined, FRIDAY)!],
    ['Seleção da Semana', U.battleRival(totw), U.createSquadBattleMatch(s, totw.id, 'de_nuke', FRIDAY)!],
    ['elenco em destaque', U.featuredRival(featured, level), U.createFeaturedMatch(s, featured.id, U.FEATURED_DIFFICULTIES[0].id, 'de_mirage', FRIDAY)!],
    ['Rivals', U.rivalsFixture(s, FRIDAY).rival, U.createRivalsMatch(s, FRIDAY)!],
    ['Weekend Major', U.weekendMajorFixture(weekend, FRIDAY)!.rival, U.createWeekendMajorMatch(weekend, FRIDAY)!],
    ['Draft', U.draftFixture(draft)!.rival, U.createDraftMatch(draft, FRIDAY)!],
    ['Major de treino', U.practiceRival(s)!, U.createPracticeSwissMatch(s, 'de_mirage', FRIDAY)!],
    ['treino da Arena', houses[3], U.createTrainingMatch(s, houses[3].id, 'de_dust2', 3, FRIDAY)!],
    ['mesa', U.arenaTableRival(s, 'MESA', FRIDAY), U.openArenaTable(s, 'MESA', bans(s), FRIDAY).state.liveMatch!],
  ];
}

describe('leitura do rival', () => {
  it('o estilo anunciado é o que o rival joga, em todo modo da casa', () => {
    for (const seed of [5, 9, 23]) {
      for (const [mode, rival, match] of houseModes(calling('zews', club(seed)))) {
        const { style, numbers } = U.readSquad(rival.squad);
        expect(match.coach!.rivalStyle, mode).toBe(style);
        expect(match.coach!.rivalNumbers, mode).toEqual(numbers);
        expect(match.coach!.opening!.rival, mode).toBe(style);
      }
    }
  });

  it('a carta que puxa o time explica o estilo, e os quatro aparecem na casa', () => {
    for (const { squad } of houses) {
      const read = U.readSquad(squad);
      expect(!!read.lead).toBe(read.style !== 'PADRAO');
      if (read.lead) expect(squad.map((c) => c.playerId)).toContain(read.lead.id);
      // A ordem das cartas não muda a leitura.
      expect(U.readSquad([...squad].reverse())).toEqual(read);
    }
    expect(new Set(houses.map((r) => U.readSquad(r.squad).style))).toEqual(new Set(TEAM_STYLES));
  });
});

describe('técnico', () => {
  it('abre a partida no estilo dele, com a ficha dele e a leitura do rival desde o primeiro round', () => {
    for (const { id, style, work } of UT_COACHES) {
      for (const [mode, , match] of houseModes(calling(id))) {
        // No Draft o técnico é o que foi escolhido lá.
        const coach = mode === 'Draft' ? U.findCoach(match.coach!.opening!.coachId)! : { id, style, work };
        expect(match.coach!.plans, mode).toMatchObject({ TR: { style: coach.style }, CT: { style: coach.style } });
        expect(match.prep, mode).toMatchObject([{ id: 'coach', when: coach.work.when, label: coach.work.label }]);
        expect(rivalRead(match), mode).toBe(match.coach!.rivalStyle);
      }
    }
  });

  it('sem técnico o time joga o padrão, sem ficha e sem saber o que vem', () => {
    const match = U.createRivalsMatch(calling(null), FRIDAY)!;
    expect(match.coach!.plans).toMatchObject({ TR: { style: 'PADRAO' }, CT: { style: 'PADRAO' } });
    expect(match).not.toHaveProperty('prep');
    expect(rivalRead(match)).toBeNull();
    expect(match.coach!.opening).toMatchObject({ coachId: null, points: 0 });
  });

  it('num jogo parelho o certo põe mais de nove pontos de chance, o errado tira, e a tela diz qual é qual', () => {
    const s = club();
    for (const style of TEAM_STYLES.filter((x) => x !== 'PADRAO')) {
      const rival = evenRival(s, style);
      const options = U.coachOptions(U.clubFixture(s, rival, 'de_mirage', FRIDAY), [...U.coachesOf(s), null]);
      const none = options.find((o) => !o.coach)!.chance;
      const best = options.reduce((a, b) => (b.chance > a.chance ? b : a));
      const worst = options.reduce((a, b) => (b.chance < a.chance && b.coach ? b : a));
      expect(best.coach!.style).toBe(counterOf(style));
      expect(best.pp).toBeGreaterThan(0);
      expect(best.chance - none).toBeGreaterThan(0.09);
      expect(worst.chance).toBeLessThan(none);
      expect(worst.pp).toBeLessThan(0);
      for (const { coach, pp } of options) expect(pp).toBe(matchupPp(coach?.style ?? 'PADRAO', style));
    }
  });

  it('nenhum estilo é a resposta para tudo: contra o padrão os seis valem o mesmo, fora o idioma', () => {
    const squad = U.getActiveSquad(club());
    // Quem fala a língua de dois do quinteto ajuda na conversa, mesmo sem ter para quem traduzir.
    const talks = (c: U.UtCoach) => !!U.coachValue(c, squad, {}).translates || lineupTeamwork(squad, { coachId: c.id }).clutchBonus > lineupTeamwork(squad).clutchBonus;
    const silent = UT_COACHES.filter((c) => !talks(c)).map((c) => U.coachValue(c, squad, {}).even);
    expect(silent.length).toBeGreaterThan(3);
    expect(new Set(silent.map((n) => n.toFixed(6))).size).toBe(1);
    for (const coach of [...UT_COACHES, ...UT_SPECIAL_COACHES]) {
      const { even, beats, loses } = U.coachValue(coach, squad, {});
      expect(even).toBeGreaterThan(3);
      expect(beats.points - loses.points).toBeGreaterThan(8);
      expect([beats.style, loses.style]).toEqual([TEAM_STYLES.find((s) => counterOf(s) === coach.style), counterOf(coach.style)]);
      // Correr e esperar custam ritmo na engine: o treino desses paga a conta.
      const [card] = U.createRivalsMatch(calling(coach.id, { ...club(), unlockedCoaches: ['guerri'] }), FRIDAY)!.prep!;
      const [least, most] = coach.style === 'ANTI_STRAT' ? [-0.2, 0.2] : [2.5, 3.5];
      const pays = averagePp(card) - COACH_PP - (coach.extraPp ?? 0);
      expect(pays, coach.nick).toBeGreaterThan(least);
      expect(pays, coach.nick).toBeLessThan(most);
    }
  });

  it('o que sai em DME ganha do melhor livre na maioria dos clubes que fecham o desafio, e nunca por mais de um ponto', () => {
    const PACKS = [['BRONZE', 3], ['BRONZE', 6], ['OURO_RMR', 10], ['OURO_RMR', 20], ['MAJOR_FOIL', 8], ['LENDAS_BR', 8]] as const;
    for (const signs of UT_SPECIAL_COACHES) {
      const { id } = U.SBC_CHALLENGES.find((c) => c.reward.coachId === signs.id)!;
      let clubs = 0, better = 0;
      for (let n = 0; n < 48; n++) {
        const [pack, count] = PACKS[n % PACKS.length];
        let s = club(n + 1);
        for (let i = 0; i < count; i++) s = U.openStorePack({ ...s, utCoins: 999_999, packPace: undefined }, pack, FRIDAY, n * 100 + i).state;
        s = U.autoBuildSquad(s, 'FORCA', FRIDAY).state;
        if (!U.suggestSbcCards(s, id, FRIDAY).valid) continue;
        /** Em pontos de chance, contra um rival de cada estilo. */
        const against = (c: U.UtCoach) => {
          const { even, beats, loses } = U.coachValue(c, U.getActiveSquad(s), U.powerContext(s, FRIDAY));
          return TEAM_STYLES.map((style) => [beats, loses].find((x) => x.style === style)?.points ?? even);
        };
        const free = UT_COACHES.map(against);
        const gains = against(signs).map((points, i) => points - Math.max(...free.map((f) => f[i])));
        expect(Math.max(...gains), `${signs.nick}, clube ${n}`).toBeLessThanOrEqual(1);
        clubs++;
        better += Number(gains[TEAM_STYLES.indexOf('PADRAO')] > 0);
      }
      expect(clubs).toBeGreaterThan(20);
      expect(better / clubs, signs.nick).toBeGreaterThan(0.5);
    }
  }, 60_000);

  it('o técnico que sai em DME só senta depois de liberado', () => {
    const s = club();
    expect(U.coachesOf(s).map((c) => c.id)).toEqual(UT_COACHES.map((c) => c.id));
    const free = { ...s, unlockedCoaches: ['guerri'] };
    expect(U.coachesOf(free).map((c) => c.id)).toContain('guerri');
    expect(U.createRivalsMatch(calling('guerri', free), FRIDAY)!.coach!.opening!.coachId).toBe('guerri');
  });
});

describe('chance escrita', () => {
  it('é a da partida que abre, no mapa em que ela abre', () => {
    for (const coachId of [null, 'sidde']) {
      const s = calling(coachId);
      for (const [mode, rival, match] of houseModes(s)) {
        if (mode === 'Draft') continue;
        expect(match.coach!.opening!.chance, mode).toBeCloseTo(U.utChance(U.clubFixture(s, rival, match.mapId, FRIDAY))!, 10);
      }
    }
  });

  it('vem da escalação em campo: atributo evoluído entra, carta melhor sobe a chance e a casa tem banco', () => {
    const s = club();
    const rival = houses[5];
    const five = U.getActiveSquad(s);
    const grown = (by: number): UtCard[] => five.map((c, i) => (i ? c : { ...c, overall: c.overall + by, attributes: c.attributes.map((a) => a + by) as unknown as UtCard['attributes'] }));
    const open = (squad: UtCard[]) => buildUtMatch({ id: 'x', mapId: 'de_mirage', stageLabel: '', squad, context: {}, rival, elo: 1000, now: FRIDAY })!;
    const [today, tomorrow] = [open(five), open(grown(6))];
    const unit = (m: LiveMatchState) => m.units.find((u) => u.id === today.units.find((x) => x.side === today.userSide && x.nick === five[0].nick)!.id)!;
    expect(unit(tomorrow).attributes).toEqual(grown(6)[0].attributes);
    expect(tomorrow.coach!.opening!.chance).toBeGreaterThan(today.coach!.opening!.chance + 0.03);
    // O nível pedido pelo modo e o banco da casa entram na força dela.
    const lifted = buildUtMatch({ id: 'x', mapId: 'de_mirage', stageLabel: '', squad: five, context: {}, rival: { ...rival, level: averageOverall(rival.squad) + 5 }, elo: 1000, now: FRIDAY })!;
    expect(lifted.coach!.opening!.chance).toBeLessThan(today.coach!.opening!.chance - 0.1);
  });

  it('quinteto incompleto não tem chance nem técnico para escolher', () => {
    const s = U.setSquadCard(club(), 'AWP', null).state;
    expect(U.utChance(U.clubFixture(s, houses[0], undefined, FRIDAY))).toBeNull();
    expect(U.coachOptions(U.clubFixture(s, houses[0], undefined, FRIDAY), [null])).toEqual([]);
  });
});

describe('o que fica depois do jogo', () => {
  it('o recibo guarda a chance da largada e os rounds do técnico, assistida ou simulada', () => {
    const s = calling('hally');
    const match = U.createRivalsMatch(s, FRIDAY)!;
    const played = U.runUtMatch(match, metaOf(match.mapId));
    const { record } = U.finishUtMatch({ ...s, liveMatch: match }, played, FRIDAY);
    const { bench } = record!;
    expect(bench).toMatchObject({ coachId: 'hally', mine: 'AGRESSIVO', chance: match.coach!.opening!.chance });
    expect(bench!.points).toBeGreaterThan(0);
    for (const [won, total] of [bench!.style, bench!.work]) {
      expect(total).toBeGreaterThan(0);
      expect(won).toBeLessThanOrEqual(total);
    }
    // Treino simulado: a mesma partida da tela, com o mesmo banco.
    const training = U.trainOffline(s, 'casa-3', metaOf('de_nuke'), 12, FRIDAY)!;
    expect(training.bench).toMatchObject({ coachId: 'hally', chance: U.createTrainingMatch(s, 'casa-3', 'de_nuke', 12, FRIDAY)!.coach!.opening!.chance });
    expect(U.applyArenaAttack(s, training).state.history[0].bench).toEqual(training.bench);
  });

  it('partida aberta antes desta versão fecha sem banco no recibo', () => {
    const s = club();
    const match = U.createRivalsMatch(s, FRIDAY)!;
    const old: LiveMatchState = { ...match, coach: { ...match.coach!, opening: undefined } };
    expect(benchOf(old)).toEqual({});
    const { record, ok } = U.finishUtMatch({ ...s, liveMatch: old }, ended(old, true), FRIDAY);
    expect(ok).toBe(true);
    expect(record).not.toHaveProperty('bench');
  });
});

describe('Draft', () => {
  it('a chave é conhecida na inscrição e não muda enquanto se joga', () => {
    let s = drafting();
    const rivals = U.draftRivals(s);
    expect(rivals).toHaveLength(U.DRAFT_ROUNDS.length);
    s = drafted(s);
    for (const rival of rivals) {
      expect(U.draftFixture(s)!.rival).toEqual(rival);
      const match = U.createDraftMatch(s, FRIDAY)!;
      s = U.finishUtMatch({ ...s, liveMatch: match }, ended(match, true), FRIDAY).state;
    }
    expect(s.draft!.status).toBe('ENCERRADO');
  });

  it('a previsão separa as escolhas: técnico, mapa e carta mudam quantas vitórias esperar', () => {
    const s = drafting();
    const rivals = U.draftRivals(s);
    const wins = (change: Partial<U.UtDraft>) => U.draftForecast({ ...s.draft!, ...change }, rivals, FRIDAY).wins;
    const { chances } = U.draftForecast(s.draft!, rivals, FRIDAY);
    expect(wins({})).toBeCloseTo(chances.reduce((sum, _, i) => sum + chances.slice(0, i + 1).reduce((a, b) => a * b, 1), 0), 10);
    const spread = (list: number[]) => Math.max(...list) - Math.min(...list);
    // Rivais de estilos misturados empatam os técnicos. Na média de oito drafts, escolher muda a conta.
    const drafts = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {
      const other = drafting(club(seed));
      const against = U.draftRivals(other);
      return spread(other.draft!.coachOffers.map((coachId) => U.draftForecast({ ...other.draft!, coachId }, against, FRIDAY).wins));
    });
    expect(drafts.reduce((a, b) => a + b, 0) / drafts.length).toBeGreaterThan(0.1);
    for (const [role, offers] of Object.entries(s.draft!.offers)) {
      expect(spread(offers.map((c) => wins({ picks: { ...s.draft!.picks, [role]: c.id } }))), role).toBeGreaterThan(0.03);
    }
    expect(Math.max(...s.draft!.coachOffers.map((coachId) => wins({ coachId })))).toBeGreaterThan(wins({}) + 0.1);
    // A chance da próxima partida é a que ela abre.
    const ready = drafted(s);
    expect(U.draftForecast(ready.draft!, rivals, FRIDAY).chances[0]).toBeCloseTo(U.createDraftMatch(ready, FRIDAY)!.coach!.opening!.chance, 10);
  });
});

describe('carta e clube', () => {
  it('a reserva diz quanto muda no lugar do titular, e a evolução quanto cresce', () => {
    const s = club();
    const five = U.getActiveSquad(s);
    const worse = { ...five[1], id: 'reserva', playerId: 'outro', overall: five[1].overall - 8 };
    expect(U.cardPoints(s, worse, FRIDAY)).toMatchObject({ out: { id: five[1].id } });
    expect(U.cardPoints(s, worse, FRIDAY)!.points).toBeLessThan(-3);
    const grown = { ...five[1], overall: five[1].overall + 5 };
    expect(U.cardPoints(s, grown, FRIDAY)).toMatchObject({ out: null });
    expect(U.cardPoints(s, grown, FRIDAY)!.points).toBeGreaterThan(2);
    // O mesmo jogador não entra duas vezes.
    expect(U.cardPoints(s, { ...worse, playerId: five[2].playerId }, FRIDAY)).toBeNull();
  });

  it('os pontos que a tela diz são os da partida: a força por trás da chance anda o que a troca prometeu', () => {
    const week = U.teamOfTheWeek(U.weekOf(FRIDAY)).map((p) => U.getUtTemplate(`base-${p.playerId}`)!);
    const best = PLAYER_ROLES.flatMap((role) => U.UT_CARD_CATALOG.filter((t) => t.role === role).sort((a, b) => b.overall - a.overall).slice(0, 5));
    // Longe do parelho a mesma força rende menos chance: a comparação volta à régua da força, que é a da promessa.
    const odds = (p: number) => Math.log(p / (1 - p)), perPoint = odds(0.5 + U.evenPoints(1) / 100);
    const lead = (s: UtState) => odds(U.utChance(U.clubFixture(s, houses[0], undefined, FRIDAY))!) / perPoint;
    let swaps = 0;
    // Clube novo com os cinco da semana no banco, e clube com o melhor do jogo, onde a engine já não conta tudo.
    for (const added of [week, best]) for (const seed of [5, 9, 23]) {
      const deep = { ...club(seed), clubCards: [...club(seed).clubCards, ...added.map((t, i) => createUtCard(t, 1, `x${i}`))] };
      const s = added === best ? U.autoBuildSquad(deep, 'FORCA', FRIDAY).state : deep;
      for (const card of s.clubCards) {
        const worth = U.cardPoints(s, card, FRIDAY), next = U.setSquadCard(s, card.role, card.id);
        if (!worth?.out || !next.ok) continue;
        swaps++;
        expect(U.evenPoints(lead(next.state) - lead(s)), `clube ${seed}: ${card.nick}`).toBeCloseTo(worth.points, 6);
      }
    }
    expect(swaps).toBeGreaterThan(60);
  });

  it('quem está Em Chamas pesa na semana dele: o melhor quinteto de hoje conta com ele, e o de sempre não', () => {
    const s = club(), hot = U.teamOfTheWeek(U.weekOf(FRIDAY)).find((p) => p.role === 'AWP')!;
    const awp = U.getActiveSquad(s).find((c) => c.role === 'AWP')!;
    // Um ponto de overall a menos que o titular, e três a mais enquanto a semana durar.
    const star: UtCard = { ...awp, id: 'quente', playerId: hot.playerId, nick: hot.nick, overall: awp.overall - 1 };
    const deep = { ...s, clubCards: [...s.clubCards, star] };
    expect(U.cardPoints(deep, star, FRIDAY)!.points).toBeGreaterThan(1);
    expect(U.cardPoints(deep, star, FRIDAY + 7 * 86_400_000)!.points).toBeLessThan(0);
    expect(U.autoBuildSquad(deep, 'FORCA', FRIDAY).state.activeSquad.AWP).toBe('quente');
    expect(U.autoBuildSquad(deep, 'FORCA', null).state.activeSquad.AWP).toBe(awp.id);
  });

  it('nome e sigla que cabem no campo entram inteiros no clube', () => {
    const [clubName, clubTag] = ['N'.repeat(U.CLUB_NAME_MAX), 'T'.repeat(U.CLUB_TAG_MAX)];
    expect(U.createUtState({ clubName, clubTag, seed: 1 })).toMatchObject({ clubName, clubTag });
  });
});
