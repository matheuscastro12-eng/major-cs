// Os seis sistemas do Ultimate Team: química de lineup, ícones e EVO, ciclo competitivo, DMEs, mercado e cosméticos, passe e Squad Battles.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import type { LiveMatchState, MapId, MapMeta, PlayStyleId } from '../../types.ts';
import { headshotBonus, playStyleEdge } from '../playStyles.ts';
import { WeaponLibrary } from '../render3d/weapons3d.ts';
import { cardFromId, createUtCard, getUtTemplate, UT_CARD_CATALOG } from './cards.ts';
import { finishDraftMatch } from './draft.ts';
import { finishFeaturedMatch } from './featuredBattles.ts';
import { MARKET_SIZE } from './market.ts';
import { linesOfMatch } from './performance.ts';
import { mirrorMatch, utClubInfo, utLineup, verifyOnlineClub } from './pvp.ts';
import { finishRivalsMatch } from './rivalsMatch.ts';
import * as U from './utEngine.ts';
import type { UtCard, UtMatchLine, UtState } from './utEngine.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (mapId: string) => metaFiles[`/public/maps3d/${mapId}_meta.json`];

const FRIDAY = Date.UTC(2026, 11, 25, 15);
const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** Longe da virada de temporada, para a troca de semana ser a única coisa que acontece. */
const EARLY = FRIDAY - 3 * WEEK;

let copies = 0;
const card = (templateId: string): UtCard => {
  const template = getUtTemplate(templateId);
  if (!template) throw new Error(`modelo desconhecido: ${templateId}`);
  return createUtCard(template, 1, `u${++copies}`);
};
const cards = (...ids: string[]) => ids.map(card);
/** Clube que já passou das primeiras semanas (prêmio na hora, chances cheias) e tem caixa. O clube novo está em pacing.test.ts. */
const club = (seed = 5): UtState => ({ ...U.createUtState({ clubName: 'Brasa', clubTag: 'brs', seed, now: FRIDAY - 90 * 86_400_000 }), utCoins: 85_000 });
const give = (state: UtState, ...added: UtCard[]): UtState => ({ ...state, clubCards: [...state.clubCards, ...added] });
const field = (state: UtState, squad: UtCard[]): UtState =>
  ({ ...give(state, ...squad), activeSquad: Object.fromEntries(squad.map((c) => [c.role, c.id])) as UtState['activeSquad'] });
/** A partida já encerrada, sem gastar simulação. */
const ended = (match: LiveMatchState | null, won: boolean, score = 7): LiveMatchState => {
  if (!match) throw new Error('partida não criada');
  return { ...match, finished: true, winner: won ? 'USER' : 'OPPONENT', scoreTR: won ? 13 : score, scoreCT: won ? score : 13, userSide: 'TR' };
};
const stored = (value: unknown) => U.loadUtState({ getItem: () => JSON.stringify(value), setItem: () => {} });

const FURIA = ['base-furia-fallen', 'base-furia-molodoy', 'base-furia-yekindar', 'base-furia-kscerato', 'base-furia-yuurih'];
const BRAZIL = ['base-furia-fallen', 'base-pain-saffee', 'base-mibr-insani', 'base-furia-kscerato', 'base-furia-yuurih'];
const STRANGERS = ['base-vitality-zywoo', 'base-mongolz-910', 'base-big-gr1ks', 'base-tyloo-jee', 'base-navi-w0nderful'];

describe('química de lineup', () => {
  it('soma as três notas e avisa função em falta e repetida', () => {
    const good = U.computeLineupChemistry(cards(...BRAZIL));
    expect(good).toMatchObject({ languageScore: 40, roleBalanceScore: 35, roleWarnings: [] });
    expect(good.links).toHaveLength(10);
    const bad = U.computeLineupChemistry(cards(...STRANGERS));
    expect(bad.roleWarnings.map((w) => `${w.code} ${w.role}`)).toEqual(['SEM_FUNCAO IGL', 'FUNCAO_REPETIDA AWP', 'SEM_FUNCAO ENTRY', 'SEM_FUNCAO LURKER', 'SEM_FUNCAO ANCHOR']);
    for (const c of [good, bad]) expect(c.total).toBe(c.languageScore + c.roleBalanceScore + c.mapPoolScore);
    expect(good.total).toBeGreaterThan(bad.total + 40);
    expect(U.computeLineupChemistry([])).toMatchObject({ total: 0, tradeKillBonus: 0, flashAssistBonus: 0, clutchBonus: 0 });
  });

  it('colegas de clube dividem mapas, e o mapa treinado vale bônus na partida', () => {
    const squad = cards(...FURIA);
    const chem = U.computeLineupChemistry(squad);
    const [best] = chem.sharedMaps;
    expect(best.players).toBe(5);
    expect(U.lineupTeamwork(squad, {}, best.mapId).tradeKillBonus - chem.tradeKillBonus).toBeCloseTo(U.HOME_MAP_BONUS, 5);
    for (const c of UT_CARD_CATALOG) expect(new Set(U.strongMapsOf(c)).size).toBe(3);
  });

  it('fica nos limites para qualquer quinteto do catálogo', () => {
    const rng = makeRng(3);
    for (let i = 0; i < 300; i++) {
      const c = U.computeLineupChemistry(Array.from({ length: 5 }, () => createUtCard(UT_CARD_CATALOG[Math.floor(rng() * UT_CARD_CATALOG.length)], 1, `r${i}-${rng()}`)), {}, 'de_nuke');
      expect(c.total).toBeGreaterThanOrEqual(0);
      expect(c.total).toBeLessThanOrEqual(100);
      for (const key of ['tradeKillBonus', 'flashAssistBonus', 'clutchBonus'] as const) {
        expect(c[key]).toBeGreaterThanOrEqual(0);
        expect(c[key]).toBeLessThanOrEqual(U.MAX_TEAMWORK[key]);
      }
    }
  });

  it('os três bônus chegam à partida dos dois lados e mudam o resultado dos duelos', () => {
    const s = field(club(), cards(...BRAZIL));
    const match = U.createSquadBattleMatch(s, s.squadBattles[0].id, 'de_mirage', FRIDAY)!;
    expect(match.teamwork).toEqual(U.lineupTeamwork(U.getActiveSquad(s), {}, 'de_mirage'));
    expect(match.rivalTeamwork).toEqual(U.lineupTeamwork(s.squadBattles[0].squad, {}, 'de_mirage'));
    // Exagerado de propósito: com as mesmas partidas, o lado com entrosamento ganha mais rounds.
    const rounds = (bonus: Partial<LiveMatchState>) => {
      let diff = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const m = U.runUtMatch({ ...match, teamwork: undefined, rivalTeamwork: undefined, ...bonus, rngState: seed * 7919 }, metaOf('de_mirage'));
        diff += (m.userSide === 'TR' ? 1 : -1) * (m.scoreTR - m.scoreCT);
      }
      return diff;
    };
    const strong = { tradeKillBonus: 90, flashAssistBonus: 60, clutchBonus: 90 };
    const [mine, theirs] = [rounds({ teamwork: strong }), rounds({ rivalTeamwork: strong })];
    expect(mine).toBeGreaterThan(theirs + 12);
  });

  it('no PvP cada jogador vê o próprio entrosamento', () => {
    const s = field(club(), cards(...BRAZIL));
    const match = U.createSquadBattleMatch(s, s.squadBattles[0].id, 'de_nuke', FRIDAY)!;
    const mirrored = mirrorMatch(match, utClubInfo('x', 'X', 'X', 1000));
    expect([mirrored.teamwork, mirrored.rivalTeamwork]).toEqual([match.rivalTeamwork, match.teamwork]);
  });
});

describe('ícones, edições especiais e PlayStyles', () => {
  it('os oito ícones têm era, bio e PlayStyle, e o servidor reconstrói todos', () => {
    expect(U.UT_ICON_CATALOG.map((t) => t.editionTitle)).toEqual([
      'FalleN Prime', 'coldzera 2016', 's1mple 2021', 'dev1ce Astralis 2018', 'gla1ve Astralis 2018', 'olofmeister 2015', 'NiKo Prime', 'ZywOo Major MVP',
    ]);
    for (const t of [...U.UT_ICON_CATALOG, ...U.UT_MAJOR_MVP_CATALOG]) {
      expect(cardFromId(`${t.templateId}~1`)).toMatchObject({ overall: t.overall, playStyles: t.playStyles });
      expect(t.playStyles!.length).toBeGreaterThan(0);
      expect(t.overall).toBeLessThanOrEqual(99);
    }
    for (const t of U.UT_ICON_CATALOG) expect(t.era && t.bio && t.rarity === 'LENDA').toBeTruthy();
    expect(getUtTemplate('totw-furia-kscerato')).toMatchObject({ edition: 'TOTW', overall: getUtTemplate('base-furia-kscerato')!.overall + 5 });
    for (const bad of ['totw-ninguem', 'majormvp-fa-nqz', 'icon-x']) expect(getUtTemplate(bad)).toBeUndefined();
    // Edição especial não sai em pack: a chance publicada continua valendo.
    expect(UT_CARD_CATALOG.some((t) => t.edition)).toBe(false);
  });

  it('ícone se liga a qualquer um, nas três químicas', () => {
    // Quatro brasileiros sem inglês: só o ícone se entende com eles.
    const four = ['base-mibr-nqz', 'base-fa-lucaozy', 'base-fa-mlhzin', 'base-fa-danoco'];
    const [icon, legend] = [cards('icon-gla1ve-2018', ...four), cards('lenda-gla1ve', ...four)];
    expect(U.computeUtChemistry(icon).total).toBeGreaterThan(U.computeUtChemistry(legend).total);
    expect(U.computeCsChemistry(icon).languageScore).toBeGreaterThan(U.computeCsChemistry(legend).languageScore);
    expect(U.computeLineupChemistry(icon).links.filter((l) => l.kind === 'ICONE')).toHaveLength(4);
    // A mesma pessoa em duas versões históricas não entra duas vezes.
    const s = give(club(), ...cards('icon-gla1ve-2018', 'lenda-gla1ve'));
    const [a, b] = s.clubCards.slice(-2);
    expect(U.setSquadCard(U.setSquadCard(s, 'IGL', a.id).state, 'AWP', b.id).ok).toBe(false);
  });

  it('cada PlayStyle age só na sua situação', () => {
    const base = U.createSquadBattleMatch(club(), club().squadBattles[0].id, 'de_mirage', FRIDAY)!;
    const edge = (style: PlayStyleId, change: Partial<LiveMatchState> = {}, smoke = false, who = 0) => {
      const units = base.units.map((u, i) => ({ ...u, playStyles: i === 0 ? [style] : undefined }));
      const m = { ...base, ...change, units };
      return playStyleEdge(m, m.units[who], smoke);
    };
    expect([edge('ICE_VEINS'), edge('ICE_VEINS', { c4State: 'planted' })]).toEqual([0, 5]);
    expect([edge('SMOKE_CRIMINAL'), edge('SMOKE_CRIMINAL', {}, true)]).toEqual([0, 10]);
    expect([edge('CLUTCH_MINISTER'), edge('CLUTCH_MINISTER', { clutch: { unitId: base.units[0].id, against: 2 } })]).toEqual([0, 8]);
    expect([edge('IGL_MASTERMIND', {}, false, 3), edge('IGL_MASTERMIND', {}, false, 7)]).toEqual([1.5, 0]);
    expect([edge('FLASH_ARCHITECT'), edge('FLASH_ARCHITECT', { roundPhase: 'execute' }, false, 2)]).toEqual([0, 2.5]);
    expect(headshotBonus({ ...base.units[0], playStyles: ['ONE_TAPPER'] })).toBeCloseTo(0.08);
  });

  it('o PlayStyle da carta entra na escalação', () => {
    const [icon, plain] = utLineup(cards('icon-s1mple-2021', 'base-furia-kscerato'), 'u');
    expect(icon.playStyles).toEqual(['ICE_VEINS', 'ONE_TAPPER']);
    expect(plain).not.toHaveProperty('playStyles');
  });
});

describe('EVO', () => {
  const line = (cardId: string, over: Partial<UtMatchLine> = {}): UtMatchLine => ({ cardId, kills: 15, entryKills: 0, clutches: 0, flashAssists: 0, headshots: 5, awpKills: 0, ...over });
  const play = (s: UtState, l: UtMatchLine, mapId: MapId = 'de_mirage', won = true) => U.recordEvoMatchProgress(s, { matchId: 'm', mapId, won, lines: [l] });

  it('kills de entry na Mirage sobem overall e liberam One Tapper', () => {
    const entry = card('base-pain-snow');
    let s = U.startCardEvolution(give(club(), entry), entry.id, 'abre-alas').state;
    const now = () => s.clubCards.find((c) => c.id === entry.id)!;
    expect(now()).toMatchObject({ untradeable: true, quickSellCoins: 0, overall: entry.overall });
    ({ state: s } = play(s, line(entry.id, { entryKills: 5 }), 'de_nuke'));
    expect(now()).toMatchObject({ overall: entry.overall + 3, evo: { stage: 1, progress: [0], completed: false } });
    // Outro mapa não conta na segunda etapa.
    ({ state: s } = play(s, line(entry.id, { entryKills: 9 }), 'de_nuke'));
    expect(U.evoObjectives(now())).toMatchObject([{ current: 0, target: 15 }]);
    ({ state: s } = play(s, line(entry.id, { entryKills: 9 })));
    const last = play(s, line(entry.id, { entryKills: 9 }));
    s = last.state;
    expect(last.upgrades).toMatchObject([{ overall: entry.overall + 7, playStyle: 'ONE_TAPPER', completed: true }]);
    expect(now()).toMatchObject({ playStyles: ['ONE_TAPPER'], evo: { completed: true } });
    expect(now().attributes[0]).toBe(Math.min(99, entry.attributes[0] + 9));
    expect(play(s, line(entry.id, { entryKills: 9 })).state).toBe(s);
    // O save guarda a carta evoluída.
    expect(stored(s)!.clubCards).toEqual(s.clubCards);
  });

  it('recusa carta fora da trilha e protege a carta que evolui', () => {
    const [entry, star, icon] = cards('base-pain-snow', 'base-furia-kscerato', 'icon-niko-prime');
    const s = give(club(), entry, star, icon);
    expect(U.startCardEvolution(s, star.id, 'abre-alas').message).toMatch(/Overall/);
    expect(U.startCardEvolution(s, icon.id, 'abre-alas').ok).toBe(false);
    expect(U.startCardEvolution(s, entry.id, 'prancheta').message).toMatch(/Só para IGL/);
    expect(U.startCardEvolution(s, entry.id, 'nao-existe').state).toBe(s);
    const on = U.startCardEvolution(s, entry.id, 'abre-alas').state;
    expect(U.startCardEvolution(on, entry.id, 'ministerio-do-clutch').ok).toBe(false);
    expect(U.startEvolution(on, entry.id).ok).toBe(false);
    expect(U.listCardForAuction(on, entry.id, 500, 900).ok).toBe(false);
    expect(U.eligibleEvoTracks(entry).map((t) => t.id)).toContain('abre-alas');
    const cria = s.clubCards.find((c) => U.startEvolution(s, c.id).ok)!;
    expect(U.startCardEvolution(U.startEvolution(s, cria.id).state, cria.id, 'ministerio-do-clutch').message).toMatch(/Cria da Base/);
  });

  it('toda trilha tem carta elegível e termina com PlayStyle', () => {
    for (const track of U.EVO_TRACKS) {
      expect(UT_CARD_CATALOG.some((t) => !U.evoProblem(createUtCard(t, 1, 'x'), track))).toBe(true);
      expect(track.stages.at(-1)!.playStyle).toBeDefined();
    }
  });

  it('a partida de verdade alimenta a trilha, o passe e o histórico', () => {
    let s = club();
    const evolving = U.getActiveSquad(s).find((c) => U.eligibleEvoTracks(c).some((t) => t.id === 'ministerio-do-clutch'))!;
    s = U.startCardEvolution(s, evolving.id, 'fumaca-na-inferno').ok ? U.startCardEvolution(s, evolving.id, 'fumaca-na-inferno').state
      : U.startCardEvolution(s, evolving.id, 'ministerio-do-clutch').state;
    const match = U.runUtMatch(U.createSquadBattleMatch(s, s.squadBattles[0].id, 'de_mirage', FRIDAY)!, metaOf('de_mirage'));
    const lines = linesOfMatch(match);
    expect(lines.map((l) => l.cardId).sort()).toEqual(U.getActiveSquad(s).map((c) => c.id).sort());
    expect(lines.reduce((n, l) => n + l.flashAssists, 0)).toBeGreaterThan(0);
    const done = U.finishUtMatch(s, match, FRIDAY);
    const mine = lines.find((l) => l.cardId === evolving.id)!;
    const after = done.state.clubCards.find((c) => c.id === evolving.id)!;
    const { target } = U.getEvoTrack(after.evo!.trackId)!.stages[0].objectives[0];
    const counted = after.evo!.trackId === 'fumaca-na-inferno' ? mine.kills : mine.clutches;
    // Bater a meta fecha a etapa, e a contagem da seguinte começa do zero.
    expect(after.evo).toMatchObject(counted >= target ? { stage: 1, progress: [0] } : { stage: 0, progress: [counted] });
    expect(done.state.seasonPass!.xp).toBeGreaterThanOrEqual(50);
    expect(done.state.history[0]).toMatchObject({ id: match.id, mode: 'SQUAD_BATTLE' });
  });
});

describe('Division Rivals', () => {
  const win = (s: UtState, now = FRIDAY) => finishRivalsMatch(s, ended(U.createRivalsMatch(s, now), true), now);

  it('três vitórias pagam a primeira meta, uma vez só', () => {
    let s = club();
    expect(U.claimRivalsWeeklyReward(s, FRIDAY)).toMatchObject({ ok: false, state: s });
    for (let i = 0; i < 3; i++) s = win(s).state;
    expect(U.getRivalsWeek(s, FRIDAY)).toMatchObject({ wins: 3, losses: 0, claimed: [] });
    const reward = U.rivalsWeeklyReward(s.rivalsWeek!.division, 3);
    const paid = U.claimRivalsWeeklyReward(s, FRIDAY);
    expect(paid.state.utCoins).toBe(s.utCoins + reward.coins!);
    expect(paid.state.unopenedPacks.BRONZE).toBe((s.unopenedPacks.BRONZE ?? 0) + 1);
    expect(U.claimRivalsWeeklyReward(paid.state, FRIDAY).ok).toBe(false);
  });

  it('a semana virou: o que faltava resgatar entra sozinho e a conta zera', () => {
    let s = club();
    for (let i = 0; i < 3; i++) s = win(s, EARLY).state;
    const next = win(s, EARLY + WEEK).state;
    expect(next.rivalsWeek).toMatchObject({ wins: 1, claimed: [] });
    expect(next.utCoins).toBe(s.utCoins + 1_800 + U.rivalsWeeklyReward(s.rivalsWeek!.division, 3).coins!);
  });

  it('a partida online também conta na semana, e o treino da Arena não', () => {
    const s = club();
    const opponent = { clubName: 'X', clubTag: 'X', elo: 1000, division: 'DIV_10' as const, avgOverall: 70, chemistry: 10 };
    const online = U.applyOnlineResult(s, {
      matchId: 'pvp-1', won: true, forfeit: false, mapId: 'de_nuke', scoreYou: 13, scoreOpponent: 2, opponent, eloDelta: 16, coins: 3500, points: 30, summary: null, highlights: [],
    }, FRIDAY).state;
    expect(online.rivalsWeek).toMatchObject({ wins: 1 });
    expect(online.seasonPass!.xp).toBeGreaterThan(0);
    const training = U.applyArenaAttack(s, U.trainOffline(s, 'casa-3', metaOf('de_nuke'), 1)!).state;
    expect(training).not.toHaveProperty('seasonPass');
    expect(training).not.toHaveProperty('rivalsWeek');
  });
});

describe('Weekend Major', () => {
  const run = (wins: number, games = U.WEEKEND_MAJOR_MATCHES) => {
    let s = U.startWeekendMajor(club(), FRIDAY).state;
    for (let i = 0; i < games; i++) s = U.finishUtMatch(s, ended(U.createWeekendMajorMatch(s, FRIDAY), i < wins), FRIDAY).state;
    return s;
  };

  it('só abre no fim de semana, uma campanha por vez, e fecha em quinze partidas', () => {
    expect(U.startWeekendMajor(club(), FRIDAY - DAY).ok).toBe(false);
    const s = run(13);
    expect(s.weekendMajor).toMatchObject({ wins: 13, losses: 2 });
    expect(U.createWeekendMajorMatch(s, FRIDAY)).toBeNull();
    expect(U.startWeekendMajor(s, FRIDAY).ok).toBe(false);
    const paid = U.claimWeekendMajorReward(s, FRIDAY);
    expect(paid).toMatchObject({ ok: true, tier: 'CHAMPIONS', trophy: 'Champions • Weekend Major 2026-12-25' });
    expect(paid.cards).toMatchObject([{ rarity: 'LENDA', untradeable: true }]);
    expect(U.isIcon(paid.cards[0])).toBe(true);
    expect(paid.state.weekendMajorTrophies).toMatchObject([{ tier: 'CHAMPIONS', wins: 13, losses: 2 }]);
    expect(paid.state.unlockedCosmetics).toEqual(['luva-legends', 'sticker-champions-ouro', 'faca-ouro']);
    expect(U.claimWeekendMajorReward(paid.state, FRIDAY).ok).toBe(false);
    // O troféu fica depois do fim de semana seguinte.
    expect(U.startWeekendMajor(paid.state, FRIDAY + WEEK).state.weekendMajorTrophies).toHaveLength(1);
  });

  it('campanha pela metade só paga depois do prazo, e a do suíço não se mistura', () => {
    const s = run(2, 3);
    expect(U.claimWeekendMajorReward(s, FRIDAY).message).toMatch(/Ainda restam 12/);
    expect(U.claimWeekendMajorReward(s, FRIDAY + 3 * DAY)).toMatchObject({ ok: true, tier: 'CONTENDER', trophy: null });
    expect(U.startWeekendMajor(s, FRIDAY + WEEK).message).toMatch(/Resgate/);
    expect(s.swiss).toBeUndefined();
    expect([0, 5, 9, 13].map((w) => U.weekendMajorTier(w).tier)).toEqual(['CONTENDER', 'CHALLENGER', 'LEGENDS', 'CHAMPIONS']);
  });

  it('play joga de verdade no mapa sorteado e recusa outro mapa', () => {
    const s = U.startWeekendMajor(club(), FRIDAY).state;
    const { mapId } = U.weekendMajorFixture(s, FRIDAY)!;
    const other = mapId === 'de_nuke' ? 'de_mirage' : 'de_nuke';
    expect(U.playWeekendMajorMatch(s, metaOf(other), FRIDAY)).toMatchObject({ ok: false, state: s });
    const played = U.playWeekendMajorMatch(s, metaOf(mapId), FRIDAY);
    expect(Math.max(played.record!.scoreUser, played.record!.scoreOpponent)).toBe(13);
    expect(played.state.weekendMajor!.results).toHaveLength(1);
    expect(U.playWeekendMajorMatch({ ...s, liveMatch: U.createWeekendMajorMatch(s, FRIDAY) }, metaOf(mapId), FRIDAY).ok).toBe(false);
  });
});

describe('UT Draft', () => {
  const build = (s: UtState) => {
    const { offers, coachOffers, mapOffers } = s.draft!;
    for (const [role, list] of Object.entries(offers)) s = U.pickDraftSlot(s, role as UtCard['role'], list[0].id).state;
    s = U.pickDraftSlot(s, 'COACH', coachOffers[0]).state;
    return U.pickDraftSlot(s, 'MAPA', mapOffers[0]).state;
  };

  it('quatro opções por vaga, sem nome repetido, e com edições especiais no meio', () => {
    let special = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const { draft } = U.startUtDraft(club(seed), FRIDAY).state;
      const all = Object.values(draft!.offers).flat();
      expect(Object.values(draft!.offers).map((o) => o.length)).toEqual([4, 4, 4, 4, 4]);
      expect(new Set(all.map((c) => c.nick.toLowerCase())).size).toBe(20);
      for (const [role, list] of Object.entries(draft!.offers)) expect(list.every((c) => c.role === role)).toBe(true);
      special += all.filter((c) => c.edition).length;
    }
    expect(special).toBeGreaterThan(25);
  });

  it('monta, vence as quatro rodadas e recebe o prêmio máximo', () => {
    const start = club();
    let s = U.startUtDraft(start, FRIDAY).state;
    expect(s.utCoins).toBe(start.utCoins - U.DRAFT_ENTRY_COINS);
    expect(U.startUtDraft(s, FRIDAY).ok).toBe(false);
    expect(U.pickDraftSlot(s, 'IGL', s.draft!.offers.AWP[0].id).ok).toBe(false);
    expect(U.createDraftMatch(s, FRIDAY)).toBeNull();
    s = build(s);
    expect(s.draft!.status).toBe('JOGANDO');
    expect(U.pickDraftSlot(s, 'MAPA', s.draft!.mapOffers[1]).ok).toBe(false);
    for (let i = 0; i < 4; i++) s = finishDraftMatch(s, ended(U.createDraftMatch(s, FRIDAY), true), FRIDAY).state;
    expect(s.draft).toMatchObject({ status: 'ENCERRADO', wins: 4 });
    expect(s.draft!.results.map((r) => r.round)).toEqual([...U.DRAFT_ROUNDS]);
    const paid = U.claimDraftReward(s, FRIDAY);
    expect(paid.cards).toMatchObject([{ edition: 'TOTW' }]);
    expect(U.claimDraftReward(paid.state, FRIDAY).ok).toBe(false);
    // As cartas do Draft nunca entram no clube: só o prêmio entra.
    expect(paid.state.clubCards).toHaveLength(start.clubCards.length + 1);
    expect(U.startUtDraft(paid.state, FRIDAY).state.draft!.number).toBe(2);
  });

  it('derrota encerra na hora, e o jogo de verdade usa o quinteto do Draft', () => {
    const s = build(U.startUtDraft(club(), FRIDAY).state);
    const match = U.createDraftMatch(s, FRIDAY)!;
    expect(match.units.slice(0, 5).map((u) => u.nick).sort()).toEqual(U.getDraftSquad(s.draft!).map((c) => c.nick).sort());
    const lost = finishDraftMatch(s, ended(match, false), FRIDAY).state;
    expect(lost.draft).toMatchObject({ status: 'ENCERRADO', wins: 0 });
    const played = U.playDraftMatch(s, metaOf(s.draft!.mapId!), FRIDAY);
    expect(played.state.draft!.results).toHaveLength(1);
  });
});

describe('DMEs temáticos', () => {
  const SOLUTIONS: Record<string, string[]> = {
    'quinteto-br-80': BRAZIL,
    'base-europeia-78': ['base-vitality-apex', 'base-mouz-torzsi', 'base-astralis-staehr', 'base-faze-frozen', 'base-g2-matys'],
    'veteranos-de-major': ['base-mongolz-blitz', 'base-vitality-zywoo', 'base-spirit-donk', 'base-furia-kscerato', 'base-navi-b1t'],
    'lenda-fallen-prime': ['mvp-furia-fallen', 'base-furia-molodoy', 'base-furia-yekindar', 'mvp-furia-kscerato', 'mvp-furia-yuurih'],
    'prancheta-do-guerri': BRAZIL,
    'reciclagem-destaque': ['destaque-pain-biguzera', 'destaque-pain-saffee', 'destaque-pain-snow', 'base-pain-taioba', 'base-bestia-drop'],
  };

  it('todos têm solução com cartas do catálogo', () => {
    for (const challenge of U.SBC_CHALLENGES) {
      const five = cards(...SOLUTIONS[challenge.id]);
      const result = U.evaluateSbcSubmission(give(club(), ...five), challenge.id, five.map((c) => c.id))!;
      expect(result.reasons, challenge.id).toEqual([]);
      expect(result.checks).toHaveLength(challenge.requirements.length);
    }
  });

  it('explica o que falta e não consome nada', () => {
    const five = cards(...STRANGERS);
    const s = give(club(), ...five);
    const ids = five.map((c) => c.id);
    const result = U.evaluateSbcSubmission(s, 'quinteto-br-80', ids)!;
    expect(result.checks.map((c) => c.met)).toEqual([false, true, false, false]);
    expect(result.reasons.join(' ')).toMatch(/5 de nacionalidade BR: 0 de 5/);
    expect(U.completeSbc(s, 'quinteto-br-80', ids)).toMatchObject({ ok: false, state: s });
    expect(U.completeSbc(s, 'quinteto-br-80', [...ids.slice(0, 4), 'de-outro'])).toMatchObject({ ok: false, state: s });
    expect(U.evaluateSbcSubmission(s, 'nao-existe', ids)).toBeNull();
  });

  it('entrega FalleN Prime uma vez, e conta como missão da semana', () => {
    const five = cards(...SOLUTIONS['lenda-fallen-prime']);
    const s = give(club(), ...five);
    const done = U.completeSbc(s, 'lenda-fallen-prime', five.map((c) => c.id), { now: FRIDAY });
    expect(done.rewardCards).toMatchObject([{ editionTitle: 'FalleN Prime', untradeable: true }]);
    expect(done.state.clubCards.some((c) => five.includes(c))).toBe(false);
    expect(done.state.unlockedCosmetics).toEqual(['sticker-professor-holo']);
    expect(U.getMissions(done.state, FRIDAY).find((m) => m.id === 's-dme')!.done).toBe(true);
    const again = cards(...SOLUTIONS['lenda-fallen-prime']);
    expect(U.completeSbc(give(done.state, ...again), 'lenda-fallen-prime', again.map((c) => c.id)).message).toMatch(/já completou/);
  });

  it('titular só sai com confirmação, e a vaga fica aberta', () => {
    const s = field(club(), cards(...BRAZIL));
    const ids = U.getActiveSquad(s).map((c) => c.id);
    expect(U.completeSbc(s, 'prancheta-do-guerri', ids)).toMatchObject({ ok: false, state: s });
    expect(U.setCoach(s, 'guerri').ok).toBe(false);
    const done = U.completeSbc(s, 'prancheta-do-guerri', ids, { confirmActiveSquad: true }).state;
    expect(Object.values(done.activeSquad)).toEqual([null, null, null, null, null]);
    expect(U.setCoach(done, 'guerri').state.coachId).toBe('guerri');
    expect(verifyOnlineClub({ clubName: 'X', squad: BRAZIL.map((id) => `${id}~1`), coachId: 'guerri' })!.coachId).toBe('guerri');
  });

  it('carta em EVO não entra', () => {
    const five = cards(...SOLUTIONS['reciclagem-destaque']);
    const s = U.startCardEvolution(give(club(), ...five), five[2].id, 'abre-alas').state;
    expect(U.evaluateSbcSubmission(s, 'reciclagem-destaque', five.map((c) => c.id))!.reasons).toEqual(['Carta em evolução não entra em DME.']);
  });
});

describe('mercado de transferências', () => {
  it('mostra lances, prazo e histórico, e a venda entra no histórico', () => {
    const s = { ...club(), utCoins: 10_000_000 };
    const [first] = U.getMarketListings(s, FRIDAY);
    expect(first).toMatchObject({ bidCount: 0, isUserHighBidder: false, minNextBid: first.startBid });
    expect(first.expiresAt).toBe(FRIDAY + first.expiresAtSec * 1000);
    expect(first.priceHistory).toHaveLength(6);
    expect(U.priceHistory(s, first.card)).toEqual(first.priceHistory);
    const bid = U.placeMarketBid(s, first.id, first.minNextBid).state;
    expect(U.getMarketListings(bid, FRIDAY)[0]).toMatchObject({ bidCount: 1, isUserHighBidder: true, currentBid: first.minNextBid });
    const bought = U.buyNowListing(bid, first.id).state;
    expect(U.priceHistory(bought, first.card).at(-1)).toEqual({ label: 'Dia 1', price: first.buyNowPrice });
    expect(bought.utCoins).toBe(s.utCoins - first.buyNowPrice);
  });

  it('fecha o que venceu com o jogo fechado, sem contar o mesmo tempo duas vezes', () => {
    const own = card('base-furia-kscerato');
    let s = give(club(), own);
    const { min, max } = U.auctionPriceRange(own);
    s = U.listCardForAuction(s, own.id, min, max).state;
    s = U.resolveExpiredAuctions(s, FRIDAY).state;
    expect(s.market.clockSec).toBe(0);
    // A tela passou dez minutos por conta própria: sobram cinquenta.
    s = U.tickAuctionMarket(s, 600).state;
    const back = U.resolveExpiredAuctions(s, FRIDAY + 3_700_000);
    expect(back.state.market.clockSec).toBeCloseTo(3_700, 3);
    expect(back.events.some((e) => e.nick === own.nick && (e.kind === 'VENDIDA' || e.kind === 'NAO_VENDIDA'))).toBe(true);
    expect(U.resolveExpiredAuctions(back.state, FRIDAY + 3_700_000).events).toEqual([]);
  });

  /** Três cartas à venda, baratas e caras, e um lance na frente. */
  const busy = (seed: number) => {
    let s = U.resolveExpiredAuctions({ ...club(seed), utCoins: 900_000 }, FRIDAY).state;
    for (const [i, { templateId }] of UT_CARD_CATALOG.slice(0, 3).entries()) {
      const own = card(templateId), { min, max } = U.auctionPriceRange(own);
      s = U.listCardForAuction(give(s, own), own.id, min, i ? max : min * 2).state;
    }
    const [l] = U.getMarketListings(s, FRIDAY).filter((x) => !x.isUserListing).sort((a, b) => a.secondsLeft - b.secondsLeft);
    return U.placeMarketBid(s, l.id, l.minNextBid).state;
  };
  const at = (s: U.UtState, seconds: number) => U.resolveExpiredAuctions(s, FRIDAY + seconds * 1000);
  /** A tela aberta, um segundo de cada vez. */
  const open = (s: U.UtState, seconds: number) => {
    const events: U.UtAuctionEvent[] = [];
    let state = s;
    for (let k = 1; k <= seconds; k++) {
      const second = at(state, k);
      state = second.state;
      events.push(...second.events);
    }
    return { state, events };
  };

  it('olhar uma vez ou a cada segundo dá no mesmo: a tela não precisa gravar para o relógio andar', () => {
    for (const seed of [1, 2, 3]) {
      const s = busy(seed);
      for (const k of [1, 59, 1800, 3599]) expect(at(s, k), `clube ${seed}, ${k} s`).toMatchObject(open(s, k));
    }
  });

  it('o que é da pessoa fecha igual, com a tela aberta ou de volta em uma hora ou em um mês', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = busy(seed), { state, events } = open(s, 3600);
      expect(events).toHaveLength(4);
      expect(state.utCoins).toBe(s.utCoins + events.reduce((sum, e) => sum + e.coins, 0));
      expect(state.clubCards).toHaveLength(s.clubCards.length + events.filter((e) => e.kind === 'NAO_VENDIDA' || e.kind === 'ARREMATADA').length);
      for (const hours of [1, 2.5, 26, 720]) {
        const back = at(s, hours * 3600);
        expect(back.events).toEqual(events);
        expect(back.state).toMatchObject({ utCoins: state.utCoins, clubCards: state.clubCards });
        // O estoque que ela encontra está no meio da disputa, e olhar de novo não sorteia outro.
        expect(back.state.market.listings).toHaveLength(MARKET_SIZE);
        expect(back.state.market.listings.every((l) => l.expiresAtSec > back.state.market.clockSec)).toBe(true);
        expect(back.state.market.listings.some((l) => l.currentBid)).toBe(true);
        expect(U.inAuction(back.state)).toBe(false);
        expect(at(s, hours * 3600)).toEqual(back);
      }
    }
  });

  it('relógio do aparelho atrasado não mexe em nada', () => {
    const s = busy(1);
    expect(at(s, -90_000)).toMatchObject({ state: s, events: [] });
  });
});

describe('cosméticos', () => {
  const all = (s: UtState): UtState => ({ ...s, unlockedCosmetics: U.UT_COSMETICS.map((c) => c.id) });
  const dressed = () => ['sticker-champions-ouro', 'luva-legends', 'faca-ouro', 'banner-mirage'].reduce((s, id) => U.equipUtCosmetic(s, id).state, all(club()));

  it('zero pay-to-win: nada equipado muda força, química ou partida', () => {
    const [plain, rich] = [club(), dressed()];
    expect(U.getActiveSquad(rich)).toEqual(U.getActiveSquad(plain));
    expect(U.getSquadChemistry(rich)).toEqual(U.getSquadChemistry(plain));
    expect(U.getLineupChemistry(rich)).toEqual(U.getLineupChemistry(plain));
    const match = (s: UtState) => U.createSquadBattleMatch(s, s.squadBattles[0].id, 'de_mirage', FRIDAY)!;
    expect(match(rich)).toEqual(match(plain));
  });

  it('compra só o que é da loja, equipa só o que é seu', () => {
    const s = club();
    expect(U.equipUtCosmetic(s, 'faca-noturna').ok).toBe(false);
    expect(U.unlockUtCosmetic(s, 'faca-ouro').message).toMatch(/Weekend Major/);
    const bought = U.unlockUtCosmetic(s, 'faca-noturna');
    expect(bought.state.utCoins).toBe(s.utCoins - 60_000);
    expect(U.unlockUtCosmetic(bought.state, 'faca-noturna').ok).toBe(false);
    expect(U.unlockUtCosmetic(bought.state, 'luva-carmesim').message).toMatch(/Faltam/);
    const on = U.equipUtCosmetic(bought.state, 'faca-noturna').state;
    expect(U.getEquippedCosmetics(on)).toEqual({ stickerId: null, gloveId: null, knifeId: 'faca-noturna', bannerId: null });
    expect(U.viewmodelCosmetics(on)).toHaveProperty('knife');
    expect(U.viewmodelCosmetics(U.equipUtCosmetic(on, null, 'KNIFE').state)).toBeNull();
    expect(U.cosmeticSticker(dressed())).toMatchObject({ tier: 'GOLD' });
    expect(U.getProfileBanner(dressed())!.id).toBe('banner-mirage');
    // Todo item tem um lugar de onde sai.
    const prizes = [...U.SEASON_PASS_TIERS, ...U.WEEKEND_MAJOR_TIERS, ...U.SBC_CHALLENGES].flatMap((t) => t.reward.cosmeticIds ?? []);
    for (const c of U.UT_COSMETICS) expect(c.price !== null || prizes.includes(c.id), c.id).toBe(true);
    for (const id of prizes) expect(U.getUtCosmetic(id), id).toBeDefined();
  });

  it('luva e faca pintam clones: a arma dos outros não muda', () => {
    const library = new WeaponLibrary();
    const cosmetics = U.viewmodelCosmetics(dressed())!;
    const before = library.materials.gloveTR.color.getHexString();
    const colors = (options: Parameters<WeaponLibrary['create']>[1]) => {
      const found: string[] = [];
      library.create('KNIFE', options).group.traverse((o) => {
        const { material } = o as unknown as { material?: { color?: { getHexString: () => string } } };
        if (material?.color) found.push(`#${material.color.getHexString()}`);
      });
      return found;
    };
    expect(colors({ hands: 'TR', cosmetics })).toEqual(expect.arrayContaining([cosmetics.glove!.main, cosmetics.knife!.blade]));
    expect(colors({ hands: 'TR' })).not.toContain(cosmetics.knife!.blade);
    expect(library.materials.gloveTR.color.getHexString()).toBe(before);
    library.dispose();
  });
});

describe('Passe de Temporada', () => {
  it('vinte níveis gratuitos, resgatados uma vez, com carta especial no fim', () => {
    expect(U.SEASON_PASS_TIERS).toHaveLength(20);
    let s = U.addSeasonPassXp(club(), U.XP_PER_LEVEL * 3 + 10, FRIDAY);
    expect(U.seasonPassLevel(s.seasonPass!)).toBe(3);
    expect(U.claimSeasonPassTier(s, 4, FRIDAY)).toMatchObject({ ok: false, state: s });
    const paid = U.claimSeasonPassTier(s, 1, FRIDAY).state;
    expect(paid.utCoins).toBe(s.utCoins + 1_500);
    expect(U.claimSeasonPassTier(paid, 1, FRIDAY).ok).toBe(false);
    expect(U.claimSeasonPassTier(paid, 3, FRIDAY).state.unlockedCosmetics).toEqual(['banner-arena']);
    s = U.addSeasonPassXp(paid, 1e6, FRIDAY);
    expect(U.claimSeasonPassTier(s, 20, FRIDAY).cards).toMatchObject([{ editionTitle: 'NiKo Prime', untradeable: true }]);
    for (const t of U.SEASON_PASS_TIERS) expect(U.describeReward(t.reward)).not.toBe('');
  });

  it('missão do dia zera no dia seguinte, a da semana fica, e a temporada nova paga o esquecido', () => {
    let s = club();
    s = finishRivalsMatch(s, ended(U.createRivalsMatch(s, FRIDAY), true), FRIDAY).state;
    const mission = (state: UtState, id: string, now: number) => U.getMissions(state, now).find((m) => m.id === id)!.current;
    expect([mission(s, 'd-vencer', FRIDAY), mission(s, 's-vencer', FRIDAY)]).toEqual([1, 1]);
    expect([mission(s, 'd-vencer', FRIDAY + DAY), mission(s, 's-vencer', FRIDAY + DAY)]).toEqual([0, 1]);
    // 120 da vitória e 80 da missão diária.
    expect(s.seasonPass).toMatchObject({ seasonId: '2026-T4', xp: 200 });
    s = U.addSeasonPassXp(s, U.XP_PER_LEVEL, FRIDAY);
    const january = U.addSeasonPassXp(s, 50, FRIDAY + 2 * WEEK);
    expect(january.seasonPass).toMatchObject({ seasonId: '2027-T1', xp: 50, claimed: [] });
    expect(january.utCoins).toBe(s.utCoins + 1_500);
  });
});

describe('Squad Battles em destaque', () => {
  it('todo elenco tem cinco cartas de pessoas diferentes', () => {
    for (const squad of U.FEATURED_SQUADS) expect(new Set(U.featuredCards(squad).map((c) => c.playerId)).size, squad.id).toBe(5);
    expect(U.featuredCards(U.FEATURED_SQUADS.find((s) => s.id === 'awp-caos')!).every((c) => c.role === 'AWP')).toBe(true);
  });

  it('a dificuldade muda a força do rival e multiplica os pontos', () => {
    const s = club();
    const [{ id }] = U.getFeaturedSquads(s, FRIDAY);
    const skill = (d: U.FeaturedDifficulty) => U.createFeaturedMatch(s, id, d, 'de_mirage', FRIDAY)!.units.slice(5).reduce((n, u) => n + u.skill, 0) / 5;
    expect(U.FEATURED_DIFFICULTIES.map((d) => skill(d.id)).every((v, i, a) => !i || v > a[i - 1])).toBe(true);
    const points = U.FEATURED_DIFFICULTIES.map((d) => finishFeaturedMatch(s, ended(U.createFeaturedMatch(s, id, d.id, 'de_mirage', FRIDAY), true), FRIDAY).state.featuredBattles!.points);
    expect(points).toEqual([1_240, 1_984, 2_976, 3_968]);
  });

  it('joga cada elenco uma vez, sobe no ranking, troca os quatro e paga a semana', () => {
    let s = club();
    expect(U.refreshFeaturedSquads(s, EARLY).ok).toBe(false);
    const position = () => U.squadBattlesRanking(s, EARLY).find((r) => r.isUser)!.position;
    const last = position();
    for (const { id } of U.getFeaturedSquads(s, EARLY)) {
      s = U.finishUtMatch(s, ended(U.createFeaturedMatch(s, id, 'MAJOR', 'de_nuke', EARLY), true), EARLY).state;
      expect(U.createFeaturedMatch(s, id, 'AMADOR', 'de_nuke', EARLY)).toBeNull();
    }
    expect(last).toBe(50);
    expect(position()).toBeLessThan(last);
    s = U.refreshFeaturedSquads(s, EARLY).state;
    expect(U.getFeaturedSquads(s, EARLY).every((f) => !f.played)).toBe(true);
    const paid = U.claimSquadBattlesReward(s, EARLY);
    expect(paid.state.utCoins).toBeGreaterThan(s.utCoins);
    expect(U.claimSquadBattlesReward(paid.state, EARLY).ok).toBe(false);
    // Quem esquece recebe quando a semana vira.
    const later = U.refreshFeaturedSquads(s, EARLY + WEEK);
    expect(U.getSquadBattlesWeek(s, EARLY + WEEK).points).toBe(0);
    expect(later.ok).toBe(false);
    const [next] = U.getFeaturedSquads(s, EARLY + WEEK);
    const rolled = finishFeaturedMatch(s, ended(U.createFeaturedMatch(s, next.id, 'AMADOR', 'de_nuke', EARLY + WEEK), true), EARLY + WEEK).state;
    expect(rolled.featuredBattles!.points).toBe(1_240);
    expect(rolled.utCoins - s.utCoins).toBe(U.featuredPay(1).coins + paid.state.utCoins - s.utCoins);
  });

  it('play simula até o fim', () => {
    const s = club();
    const [{ id }] = U.getFeaturedSquads(s, FRIDAY);
    const played = U.playSquadBattleMatch(s, id, 'AMADOR', metaOf('de_mirage'), FRIDAY);
    expect(played.ok).toBe(true);
    expect(played.state.featuredBattles!.points).toBeGreaterThan(0);
  });
});

describe('save do Ultimate Team', () => {
  it('save antigo abre igual, e cada campo novo quebrado some sozinho', () => {
    const old = club(8);
    const KEYS = ['rivalsWeek', 'weekendMajor', 'weekendMajorTrophies', 'draft', 'featuredBattles', 'seasonPass', 'unlockedCosmetics', 'equippedCosmetics', 'unlockedCoaches'];
    for (const key of KEYS) expect(old).not.toHaveProperty(key);
    expect(stored(old)).toEqual(old);
    for (const key of KEYS) for (const bad of [7, 'x', null, { a: 1 }, [3]]) {
      if (key === 'equippedCosmetics' && typeof bad === 'object' && bad && !Array.isArray(bad)) continue;
      expect(stored({ ...old, [key]: bad }), `${key} = ${JSON.stringify(bad)}`).toEqual(old);
    }
    const [first, ...rest] = old.clubCards;
    expect(stored({ ...old, clubCards: [{ ...first, evo: { trackId: 'sumiu' }, playStyles: 'x' }, ...rest], market: { ...old.market, sales: 3, syncedAt: 'ontem' } })).toEqual(old);
  });

  it('save com tudo em andamento vai e volta igual', () => {
    let s = U.startWeekendMajor(U.startUtDraft(club(), FRIDAY).state, FRIDAY).state;
    s = finishRivalsMatch(s, ended(U.createRivalsMatch(s, FRIDAY), true), FRIDAY).state;
    const [{ id }] = U.getFeaturedSquads(s, FRIDAY);
    s = finishFeaturedMatch(s, ended(U.createFeaturedMatch(s, id, 'ELITE', 'de_nuke', FRIDAY), false), FRIDAY).state;
    s = U.equipUtCosmetic(U.unlockUtCosmetic(s, 'banner-mirage').state, 'banner-mirage').state;
    s = U.resolveExpiredAuctions(s, FRIDAY).state;
    expect(stored(s)).toEqual(s);
  });

  it('partida que perdeu a validade sai do save em vez de travar o clube', () => {
    const s = club();
    const match = ended(U.createRivalsMatch(s, FRIDAY), true);
    const late = U.finishUtMatch({ ...s, liveMatch: match }, match, FRIDAY + WEEK);
    expect(late).toMatchObject({ ok: false, state: { liveMatch: null, utCoins: s.utCoins } });
  });
});
