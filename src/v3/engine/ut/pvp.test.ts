// O que o servidor deixa cada jogador ler. Um valor marcado em cada campo da partida, e a lista de quem pode vê-lo escrita aqui.
import { describe, expect, it } from 'vitest';
import { FORMER_PLAYERS } from '../../data/realTeams.ts';
import type { CallRecord, LiveMatchState, LiveUnit, PlayerRole, Side } from '../../types.ts';
import { callLines } from '../callStory.ts';
import { createLiveMatchFromLineups } from '../liveMatch.ts';
import { prepViews } from '../prep.ts';
import { addPairGames } from './chemistry.ts';
import { chemistryCard, chemistryPp, mirrorMatch, ONLINE_WIN_COINS, onlineCoins, redactMatch, utClubInfo, verifyOnlineClub } from './pvp.ts';
import { createUtState, getActiveSquad } from './utEngine.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const mark = (name: string) => `SEGREDO:${name}`;

/** Só quem ataca ou só quem defende pode ler. Todo campo que não está em lista nenhuma tem de sumir para os dois. */
const OF_SIDE: Record<Side, string[]> = {
  TR: ['roundPlanId', 'trStratLabel', 'trShape', 'executeAtClockSec', 'plantProgressSec', 'trSaving', 'hushed'],
  CT: ['ctSetupLabel', 'ctRotated', 'retakeAtC4Sec', 'ctHunting'],
};
const OF_NOBODY = [
  'rngState', 'sim', 'lagSec', 'tape', 'braveAtSec', 'firstZone', 'firstFightSought', 'openerId', 'shuffleInSec', 'queue', 'utilityPending', 'retakeGo',
  'noticedClockSec', 'defuseHoldSec', 'defuseTaps', 'smokeTimerSec', 'molotovTimerSec', 'tracerTimerSec', 'commSeq', 'replayFrame',
  'replayBuffer', 'highlights', 'feats', 'minigameRounds', 'solo', 'coach', 'playbook', 'board', 'prepSeen', 'rivalHabits', 'rivalLean',
  'pauseRound', 'pauses', 'antiStratBonus', 'antiStratLabel', 'psychologistLevel', 'coachSpeechBonus', 'coachSpeechRounds', 'roundBonus',
  'lastSpeechRound', 'lastSpeech',
];
/** O que de cada jogador do outro lado pode aparecer. */
const PUBLIC_UNIT: (keyof LiveUnit)[] = [
  'id', 'nick', 'side', 'role', 'hp', 'alive', 'weapon', 'armor', 'hasKit', 'money', 'kills', 'deaths', 'assists', 'skill', 'tilt', 'emotionalState', 'stats', 'playStyles',
];

const call = (side: Side): CallRecord => ({
  id: mark(`chamada-${side}`), round: 1, at: 8, side, call: 'FAKE', site: 'A', decoy: 'B', planted: false, orders: [], testedAt: 14, fooled: [mark(`iscado-${side}`)],
  foesThen: 777_001, foesThere: 777_002, arrivedAt: null, noticedAt: 777_003, won: null, saved: null,
});

/** A partida com uma marca em tudo o que alguém não pode ler. `home` ataca. */
function marked(phase: LiveMatchState['roundPhase'] = 'execute'): LiveMatchState {
  const m = createLiveMatchFromLineups({
    id: 'p', mapId: 'de_mirage', seed: 5, opponent: utClubInfo('ut-b', 'Fora', 'FORA', 1000), stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1,
  });
  expect(m.userSide).toBe('TR');
  const hidden = Object.fromEntries([...OF_SIDE.TR, ...OF_SIDE.CT, ...OF_NOBODY, 'teamwork', 'rivalTeamwork'].map((key) => [key, mark(key)]));
  return {
    ...m, ...hidden, roundPhase: phase, replayBuffer: [], highlights: [], targetSite: 'B', smokeTimerSec: 0, ctRotated: false,
    activeSmokes: [mark('fumaça')], activeMolotov: mark('fogo'), activeTracers: [[0, 7]], contacts: [{ tr: 1, ct: 8, in: 777_004, left: 1 }],
    defuseProgressSec: 777_005, defuserId: mark('defuser'), activePlanId: mark('plano'), activeCalloutLabel: mark('plano-nome'), tacticalBonus: 777_006,
    quickCall: { side: 'TR', call: 'FAKE' }, calls: [call('TR'), call('CT')],
    liveComms: [{ id: 'x', round: 1, clock: '1:20', speaker: 'IGL', text: mark('fala do IGL') }, { id: 'y', round: 1, clock: '1:20', speaker: 'CASTER', text: 'todo mundo ouve' }],
    units: m.units.map((u) => ({
      ...u, ...Object.fromEntries(['originLandmark', 'targetLandmark', 'form', 'age', 'tiltFactor', 'attributes', 'pos'].map((key) => [key, mark(`${u.id}.${key}`)])),
      route: [mark(`${u.id}.route`)], utilities: [mark(`${u.id}.utilities`)], hasC4: u.id === 'u2' || u.id === 'r2', progress: 0.5,
    } as unknown as LiveUnit)),
  } as LiveMatchState;
}
const secretsOf = (m: LiveMatchState) => [...new Set(JSON.stringify(m).match(/SEGREDO:[^"]+|777_?\d{3}|777\d{3}/g) ?? [])];
const home = utClubInfo('ut-a', 'Casa', 'CASA', 1000);
const none = { planId: null, comms: [] };

describe('o que cada jogador pode ler da partida', () => {
  it('campo marcado só chega a quem pode', () => {
    for (const phase of ['execute', 'ended'] as const) {
      const m = marked(phase);
      for (const [view, side, foes] of [[m, 'TR', 'r'], [mirrorMatch(m, home), 'CT', 'u']] as const) {
        const seen = redactMatch(view, none);
        const secrets = secretsOf(seen);
        const other: Side = side === 'TR' ? 'CT' : 'TR';
        for (const key of [...OF_SIDE[other], ...OF_NOBODY]) expect(secrets, `${side} lê ${key}`).not.toContain(mark(key));
        for (const key of OF_SIDE[side].filter((k) => k !== 'ctRotated')) expect(secrets, `${side} perdeu ${key}`).toContain(mark(key));
        // Espelhada, a equipe dele é a que a engine chama de rival.
        expect(seen.teamwork).toBe(mark(side === 'TR' ? 'teamwork' : 'rivalTeamwork'));
        expect(secrets).not.toContain(mark(side === 'TR' ? 'rivalTeamwork' : 'teamwork'));
        // Nada do que o rival tem por dentro, nem onde está.
        expect(secrets.filter((s) => new RegExp(`^SEGREDO:${foes}\\d`).test(s))).toEqual([]);
        for (const u of seen.units.slice(5)) for (const key of Object.keys(u) as (keyof LiveUnit)[]) {
          if (PUBLIC_UNIT.includes(key)) continue;
          expect([[], false, 1, 'TSpawn', 'CTSpawn'], `${side} lê ${key}`).toContainEqual(u[key]);
        }
        // Do próprio time ele sabe tudo, menos o lugar exato, que vem no registro do round.
        expect(secrets).toContain(mark(`${side === 'TR' ? 'u' : 'r'}0.utilities`));
        expect(secrets).not.toContain(mark(`${side === 'TR' ? 'u' : 'r'}0.pos`));
        // Chamada: a dele, e o que ela causou só depois do fim.
        expect(secrets).toContain(mark(`chamada-${side}`));
        expect(secrets).not.toContain(mark(`chamada-${other}`));
        expect(secrets.includes(mark(`iscado-${side}`))).toBe(phase === 'ended');
        expect(secrets.some((s) => ['777001', '777002', '777003'].includes(s))).toBe(phase === 'ended');
        for (const thing of ['fumaça', 'fogo', 'plano', 'plano-nome', 'fala do IGL']) expect(secrets).not.toContain(mark(thing));
        expect(secrets).not.toContain('777004');
        expect(seen.liveComms.map((c) => c.text)).toEqual(['todo mundo ouve']);
      }
    }
  });

  it('o CT não sabe que a execução saiu, nem para onde; o TR só sabe do defuse quando ouve', () => {
    const m = marked('execute');
    const ct = redactMatch(mirrorMatch(m, home), none);
    expect(ct).toMatchObject({ roundPhase: 'setup', targetSite: 'A' });
    expect(redactMatch(mirrorMatch({ ...m, ctRotated: true }, home), none).roundPhase).toBe('execute');
    expect(redactMatch(m, none)).toMatchObject({ roundPhase: 'execute', targetSite: 'B', defuseProgressSec: 0, defuserId: null });
    const sight = { sees: () => false, place: () => '', smokes: [], fire: null, defuse: true };
    expect(redactMatch(m, { ...none, sight }).defuserId).toBe(mark('defuser'));
  });

  it('o que o time vê aparece: quem está à vista, a fumaça achada, o tiro entre dois visíveis', () => {
    const m = marked('execute');
    const sight = { sees: (i: number) => i < 5 || i === 7, place: () => 'Connector', smokes: ['Jungle'], fire: 'Palace', defuse: false };
    const seen = redactMatch(m, { ...none, sight });
    expect(seen).toMatchObject({ activeTracers: [[0, 7]], contacts: [], activeSmokes: ['Jungle'], activeMolotov: 'Palace' });
    // O callout é só de quem está à vista: os outros quatro continuam na base, como na largada.
    expect(seen.units.slice(5).map((u) => u.targetLandmark)).toEqual(['CTSpawn', 'CTSpawn', 'Connector', 'CTSpawn', 'CTSpawn']);
    expect(redactMatch(m, none)).toMatchObject({ activeTracers: [], contacts: [], activeSmokes: [], activeMolotov: null });
  });

  it('a chamada conta onde o time está; o que ela causou no rival só aparece com o round decidido', () => {
    const tape = {} as LiveMatchState['tape'];
    const told = (phase: LiveMatchState['roundPhase'], change: Partial<CallRecord>) => {
      const m = { ...marked(phase), roundElapsedSec: 20 };
      const seen = { ...redactMatch({ ...m, calls: [{ ...call('TR'), foesThen: 3, foesThere: 1, fooled: ['r3'], noticedAt: 12, baitAt: 14, ...change }] }, none), tape };
      return callLines(seen, seen.calls![0]).map((l) => l.key);
    };
    expect(told('execute', {})).toEqual(['live.callGoing']);
    expect(told('execute', { baitAt: 30 })).toEqual(['live.callBaiting', 'live.callGoing']);
    expect(told('execute', { arrivedAt: 19 })).toEqual(['live.callArrived']);
    expect(told('ended', { arrivedAt: 19, won: true })).toEqual(['live.callBit', 'live.callNoticed', 'live.callMet', 'live.callWon']);
  });
});

describe('o elenco que entra no online', () => {
  it('carta de clube que saiu do circuito não vem mais em pacote, e continua jogando', () => {
    const old = FORMER_PLAYERS.slice(0, 5).map((p) => p.id);
    expect(verifyOnlineClub({ clubName: 'Antigos', squad: old.map((id) => `base-${id}~1`) })?.squad.map((c) => c.playerId)).toEqual(old);
  });
});

describe('a química no PvP', () => {
  const squad = (seed: number) => getActiveSquad(createUtState({ clubName: 'A', clubTag: 'A', seed }));

  it('o que um lado ganha o outro perde, e jogar junto aumenta', () => {
    const [mine, theirs] = [squad(1), squad(2)];
    expect(chemistryPp(mine, theirs)).toBe(0 - chemistryPp(theirs, mine) + 0);
    expect(chemistryPp(mine, mine)).toBe(0);
    let pairGames: Record<string, number> = {};
    for (let i = 0; i < 10; i++) pairGames = addPairGames(pairGames, mine);
    expect(chemistryPp(mine, mine, { pairGames })).toBeGreaterThan(0);
  });

  it('aparece entre o que está valendo, só para o dono dela', () => {
    const m = marked();
    const seen = redactMatch(m, { ...none, prep: [chemistryCard(2.5)] });
    expect(prepViews({ ...seen, activeCalloutLabel: null, coach: undefined }).map((v) => [v.id, v.pp, v.live])).toEqual([['chemistry', 2.5, true]]);
    expect(redactMatch(mirrorMatch({ ...m, prep: [chemistryCard(9)] }, home), none).prep).toBeUndefined();
  });
});

describe('as moedas de uma partida ranked', () => {
  it('desistência paga pelos rounds jogados: no veto nada, e o prêmio inteiro com 13', () => {
    expect(onlineCoins(true, false, 13, 4)).toBe(ONLINE_WIN_COINS);
    expect([[0, 0], [2, 1], [9, 4], [12, 11]].map(([us, them]) => onlineCoins(true, true, us, them))).toEqual([0, 580, ONLINE_WIN_COINS, ONLINE_WIN_COINS]);
    expect(onlineCoins(false, true, 9, 3)).toBe(0);
    expect(onlineCoins(false, false, 9, 13)).toBe(1_230);
  });
});
