import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import { advance, career, patch, playWeek, setPlayers, starters } from './testKit.ts';

const hire = (s: F.FmCareerState, role: F.StaffRole, level: number) => Array.from({ length: level }).reduce<F.FmCareerState>((n) => F.hireOrUpgradeStaff(n, role), s);
const know = (s: F.FmCareerState, id: string, knowledge: number) => patch(s, { knowledge: { ...F.getDepth(s).knowledge, [id]: knowledge } });

describe('olheiros e conhecimento parcial', () => {
  const s = career();
  // Longe de casa, fora do tier e sem fama: o caso mais escuro.
  const far = s.clubs.filter((c) => c.region === 'ASIA' && c.tier === 3).flatMap((c) => c.players).sort((a, b) => a.overall - b.overall)[0];

  it('o próprio elenco é conhecido; quem está longe começa no escuro', () => {
    for (const p of F.getUserClub(s).players) {
      const view = F.getScoutedPlayerView(s, p);
      expect(view).toMatchObject({ knowledge: 100, level: 'COMPLETO', overall: [p.overall, p.overall] });
      expect(view.attributes).toEqual(p.attributes.map((v) => [v, v]));
      expect(view.traits.hiddenPotential).not.toBeNull();
    }
    const view = F.getScoutedPlayerView(s, far);
    expect(view.level).toBe('DESCONHECIDO');
    expect(view.attributes.filter((a) => a === null)).toHaveLength(8);
    expect(view.potential).toBeNull();
    expect(Object.values(view.traits)).toEqual([null, null, null, null]);
    expect(F.formatScoutedRange(null)).toBe('?');
    expect(F.formatScoutedRange([72, 88])).toBe('72–88');
    const outside = s.clubs.filter((c) => c.region !== 'BR/SA' && c.tier !== F.getUserClub(s).tier).flatMap((c) => c.players);
    for (const p of outside) expect(F.getPlayerKnowledge(s, p)).toBeLessThan(100);
  });

  it('a faixa sempre contém o valor real e só encolhe', () => {
    const players = s.clubs.filter((c) => c.region !== 'BR/SA').slice(0, 6).flatMap((c) => c.players);
    for (const p of players) {
      let last = 99;
      for (let k = F.getPlayerKnowledge(s, p); k <= 100; k++) {
        const view = F.getScoutedPlayerView(know(s, p.id, k), p);
        const [min, max] = view.overall!;
        expect(min).toBeLessThanOrEqual(p.overall);
        expect(max).toBeGreaterThanOrEqual(p.overall);
        expect(max - min).toBeLessThanOrEqual(last);
        last = max - min;
        expect(view.attributes.every((r, i) => !r || (r[0] <= p.attributes[i] && p.attributes[i] <= r[1]))).toBe(true);
      }
      expect(last).toBe(0);
    }
  });

  it('entre 71 e 99 os traços aparecem aos poucos; o teto, só em 100', () => {
    const seen = [50, 75, 85, 95, 100].map((k) => Object.values(F.getScoutedPlayerView(know(s, far.id, k), far).traits).filter((v) => v !== null).length);
    expect(seen).toEqual([0, 1, 2, 3, 4]);
    expect(F.getPersonalityTraits(far.id)).toEqual(F.getPersonalityTraits(far.id));
  });

  it('olheiro em um jogador revela tudo, e o chefe acelera', () => {
    const weeks = (from: F.FmCareerState) => {
      let n = F.assignScoutToPlayer(from, far.id);
      expect(F.getUserClub(n).balanceK).toBe(F.getUserClub(from).balanceK - F.PLAYER_SCOUT_COST_K);
      expect(F.assignScoutToPlayer(n, far.id)).toBe(n);
      let count = 0;
      for (; F.getDepth(n).scouts.length && count < 20; count++) n = F.advanceScouts({ ...n, week: n.week + 1 });
      expect(F.getPlayerKnowledge(n, far)).toBe(100);
      // A tela promete este prazo.
      expect(count).toBe(F.weeksToKnow(from, far));
      expect(n.inbox[0]).toMatchObject({ from: 'OLHEIRO', subject: `Relatório completo: ${far.nick}` });
      return count;
    };
    expect(weeks(hire(s, 'OLHEIRO_CHEFE', 4))).toBeLessThan(weeks(s));
  });

  it('circuito revela só quem joga nele e respeita a capacidade', () => {
    // Sem análise de demo na agenda: só o olheiro ensina.
    const sent = F.startCircuitScouting(F.setTrainingFocus(s, 'DESCANSO'), 'REGIONAL_ASIA');
    expect(F.startCircuitScouting(sent, 'FPL')).toBe(sent);
    expect(F.startCircuitScouting(hire(sent, 'OLHEIRO_CHEFE', 2), 'FPL').depth!.scouts).toHaveLength(2);
    const done = advance(sent, 4);
    expect(F.getDepth(done).scouts).toHaveLength(0);
    const seen = Object.keys(F.getDepth(done).knowledge);
    const asia = new Set(F.circuitPlayers(s, 'REGIONAL_ASIA').map((p) => p.id));
    expect(seen.length).toBeGreaterThan(5);
    expect(seen.filter((id) => !asia.has(id))).toEqual([]);
    for (const c of Object.keys(F.SCOUT_CIRCUITS) as F.ScoutCircuit[]) expect(F.circuitPlayers(s, c).length).toBeGreaterThan(0);
  });
});

describe('vestiário', () => {
  it('hierarquia tem líder, e o IGL experiente pesa', () => {
    const s = career();
    const h = F.getSquadHierarchy(s);
    const igl = starters(s).find((p) => p.role === 'IGL')!;
    expect(h[igl.id].rank).toBe('LIDER');
    expect(Object.values(h).filter((x) => x.rank === 'LIDER').length).toBeLessThanOrEqual(2);
    const youth = F.getUserClub(s).players.find((p) => p.academy)!;
    expect(h[youth.id].rank).toBe('NOVATO');
  });

  it('jogar junto aproxima a dupla e o bônus chega à partida', () => {
    const s = career();
    const [a, b] = [starters(s).find((p) => p.role === 'ENTRY')!, starters(s).find((p) => p.role === 'ANCHOR')!];
    const before = F.getPairChemistry(s, a, b);
    const after = F.getPairChemistry(playWeek(s, true), a, b);
    expect(before.label).toBe('Entry e suporte');
    expect(after.affinity).toBeGreaterThan(before.affinity);
    expect(after.tradeKillBonus).toBeGreaterThan(before.tradeKillBonus);

    const bonded = F.growPairs(s, starters(s).map((p) => p.id), 60);
    const live = F.startFmCareerMatch(bonded).liveMatch!;
    expect(live.teamwork).toMatchObject(F.getTeamworkBonus(bonded));
    expect(live.teamwork!.tradeKillBonus).toBeGreaterThan(F.getTeamworkBonus(s).tradeKillBonus);
    expect(live.teamwork!.flashAssistBonus).toBeGreaterThan(0);
    expect(F.estimateFmWinProbability(bonded)!).toBeGreaterThan(F.estimateFmWinProbability(s)!);
  });

  it('estrangeiro recém-chegado perde força e entrosamento até aprender o idioma', () => {
    const s = career();
    expect(F.getTeamLanguage(s)).toBe('pt');
    const foreigner = starters(s).find((p) => F.nativeLanguageOf(p.nationality) !== 'pt')!;
    const fresh = patch(s, { languageAdaptation: { ...F.getDepth(s).languageAdaptation, [foreigner.id]: 20 } });
    const skill = (n: F.FmCareerState) => F.startFmCareerMatch(n).liveMatch!.units.find((u) => u.id === foreigner.id)!.skill;
    expect(skill(fresh)).toBeLessThan(skill(s));
    expect(F.getLockerRoomSnapshot(fresh).communication).toBeLessThan(F.getLockerRoomSnapshot(s).communication);
    expect(F.advanceLockerRoom(fresh).chemistry).toBeLessThan(fresh.chemistry);
    const later = advance(fresh, 6);
    const now = F.getUserClub(later).players.find((p) => p.id === foreigner.id)!;
    expect(F.getLanguageAdaptation(later, now)).toBeGreaterThan(28);
    const local = starters(s).find((p) => p.nationality === 'BR')!;
    expect(F.getLanguageAdaptation(s, local)).toBe(100);
  });

  it('retrato cobre o elenco: grupos sem repetição e dez duplas', () => {
    const s = career();
    const room = F.getLockerRoomSnapshot(s);
    expect(room.members).toHaveLength(F.getUserClub(s).players.length);
    expect(room.pairs).toHaveLength(10);
    const grouped = room.groups.flatMap((g) => g.memberIds);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(room.groups.length).toBeGreaterThan(0);
    expect(room.leaders.length).toBeGreaterThan(0);
  });
});

describe('promessas', () => {
  const s = career();
  const bench = () => F.getUserClub(s).players.find((p) => !p.isStarter)!;
  const tick = (n: F.FmCareerState, weeks: number) => Array.from({ length: weeks }).reduce<F.FmCareerState>((x) => {
    const e = F.evaluatePromisesWeekly(x);
    return { ...e, week: e.week + 1 };
  }, n);
  const statusOf = (n: F.FmCareerState) => F.getDepth(n).promises[0].status;

  it('recusa o que não faz sentido e não repete', () => {
    const entry = starters(s).find((p) => p.role === 'ENTRY')!;
    expect(F.makePlayerPromise(s, entry.id, 'TITULAR_AWP')).toBe(s);
    expect(F.makePlayerPromise(s, bench().id, 'SEM_BANCO')).toBe(s);
    expect(F.makePlayerPromise(s, 'ninguem', 'TITULAR_FIXO')).toBe(s);
    expect(F.makePlayerPromise(s, entry.id, 'TITULAR_FIXO', 1)).toBe(s);
    const made = F.makePlayerPromise(s, entry.id, 'TITULAR_FIXO');
    expect(F.makePlayerPromise(made, entry.id, 'TITULAR_FIXO')).toBe(made);
  });

  it('cumprida sobe a moral; quebrada derruba o jogador e o grupo', () => {
    const player = starters(s)[2];
    const calm = setPlayers(s, () => ({ morale: 60 }));
    const kept = tick(F.makePlayerPromise(calm, player.id, 'TITULAR_FIXO', 4), 4);
    expect(statusOf(kept)).toBe('CUMPRIDA');
    const broken = tick(F.makePlayerPromise(calm, bench().id, 'TITULAR_FIXO', 4), 4);
    expect(statusOf(broken)).toBe('QUEBRADA');
    const morale = (n: F.FmCareerState, id: string) => F.getUserClub(n).players.find((p) => p.id === id)!.morale;
    expect(morale(kept, player.id)).toBeGreaterThan(60);
    expect(morale(broken, bench().id)).toBeLessThan(55);
    expect(morale(broken, player.id)).toBeLessThan(60);
    expect(broken.chemistry).toBeLessThan(calm.chemistry);
    expect(broken.inbox[0].subject).toBe('Você não cumpriu');
  });

  it('trair um líder dói mais que trair um novato', () => {
    const calm = setPlayers(s, () => ({ morale: 60 }));
    const h = F.getSquadHierarchy(calm);
    const lose = (rank: F.SquadRank) => {
      const id = F.getUserClub(calm).players.find((p) => h[p.id].rank === rank)!.id;
      return tick(F.makePlayerPromise(calm, id, 'AUMENTO_SALARIAL', 2), 2);
    };
    expect(lose('LIDER').chemistry).toBeLessThan(lose('NOVATO').chemistry);
  });

  it('cada tipo tem o seu caminho para ser cumprido', () => {
    const awp = starters(s).find((p) => p.role === 'AWP')!;
    expect(statusOf(tick(F.makePlayerPromise(s, awp.id, 'TITULAR_AWP', 3), 3))).toBe('CUMPRIDA');
    expect(statusOf(tick(F.makePlayerPromise(s, awp.id, 'SEM_BANCO', 3), 3))).toBe('CUMPRIDA');
    const benched = F.toggleStarterStatus(F.makePlayerPromise(s, awp.id, 'SEM_BANCO', 3), awp.id);
    expect(statusOf(tick(benched, 1))).toBe('QUEBRADA');

    const raise = F.makePlayerPromise(s, awp.id, 'AUMENTO_SALARIAL');
    const { target } = F.getDepth(raise).promises[0];
    expect(statusOf(tick(setPlayers(raise, (p) => (p.id === awp.id ? { salaryK: target } : {})), 1))).toBe('CUMPRIDA');

    const major = F.makePlayerPromise(s, awp.id, 'VAGA_MAJOR');
    expect(statusOf(tick(major, 1))).toBe('ATIVA');
    expect(statusOf(tick({ ...major, majorSpot: 'austin' }, 1))).toBe('CUMPRIDA');
    expect(F.makePlayerPromise({ ...s, majorSpot: 'austin' }, awp.id, 'VAGA_MAJOR').depth!.promises).toHaveLength(0);

    const blocks: F.TrainingBlock[] = Array.from({ length: 5 }, () => ({ kind: 'AIM_DM', playerId: awp.id }));
    const trained = F.runWeeklySchedule(F.setWeeklySchedule(F.makePlayerPromise(s, awp.id, 'TREINO_INDIVIDUAL'), blocks));
    expect(statusOf(tick(trained, 1))).toBe('CUMPRIDA');
  });

  it('"sua chance vem" na caixa de entrada vira promessa de verdade, sem dobrar a moral', () => {
    const player = bench();
    const asked: F.FmCareerState = setPlayers({ ...s, inbox: [{
      id: 'msg-x', from: 'JOGADOR', senderName: player.nick, subject: 'Quero jogar', body: '', season: 1, week: 1, read: false, answered: false, playerId: player.id,
      choices: [{ id: 'prometer', label: '', moraleDelta: 8, chemistryDelta: 0, boardDelta: 0, responseSummary: '', promise: 'TITULAR_FIXO' }],
    }] }, () => ({ morale: 50 }));
    const after = F.answerInboxMessage(asked, 'msg-x', 'prometer');
    expect(F.activePromises(after, player.id).map((p) => p.kind)).toEqual(['TITULAR_FIXO']);
    expect(F.getUserClub(after).players.find((p) => p.id === player.id)!.morale).toBe(58);
  });
});
