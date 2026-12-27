// A vida do atleta: cada cena nasce de um fato, a resposta faz o que o botão diz e o combinado se cobra no jogo.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../../data/realTeams.ts';
import { getSoloWeekAsk, soloAskOptions } from '../asks.ts';
import * as S from '../soloCareer.ts';
import { lifeAfterMove, pactAfter, turnSoloLife } from './life.ts';
import { bondWith, playsOfficial, roomForm, shiftSoloBonds, withLife } from './room.ts';
import { choicesOf, SCENE_ORDER, SOLO_SCENES } from './scenes.ts';
import type { SoloKit } from './scenes.ts';
import type { SoloScene, SoloSceneFacts, SoloSceneId } from './types.ts';

const born = S.createSoloCareer({ nick: 'kaue', age: 17, nationality: 'BR', city: 'Curitiba', archetype: 'AGRO_ENTRY', role: 'ENTRY', seed: 7 });
const calm: S.SoloCareerState = { ...born, week: 20, pendingEvent: null, offers: [], receipts: [], player: { ...born.player, fatigue: 30, morale: 70 } };
const pro: S.SoloCareerState = { ...calm, contract: { clubId: 'pain', rolePromise: 'TITULAR', salaryK: 7, monthsLeft: 14 }, coachTrust: 66, chemistry: 60, wealth: 20_000 };
const mix: S.SoloCareerState = { ...calm, contract: null };

let KIT_FIXTURE: S.SoloFixture | null = null;
const near: S.ScoutRadarEntry[] = [];
const kit: SoloKit = { apply: (s) => s, offer: (s) => s, fixture: () => KIT_FIXTURE, radar: () => near };
const sample = S.getSoloFixture({ ...pro, week: Array.from({ length: 52 }, (_, i) => i + 1).find((week) => S.getSoloFixture({ ...pro, week })?.kind === 'OFICIAL')! })!;
/** Jogos passados, o mais novo primeiro. */
const played = (s: S.SoloCareerState, ...games: ['V' | 'D', number][]): S.SoloCareerState => ({
  ...s, history: games.map(([result, rating], i) => ({
    id: `h${i}`, season: s.season, week: s.week - 1 - i, mapId: 'de_mirage', fixture: sample, clubId: s.contract?.clubId ?? null, result, rating, scoreUser: result === 'V' ? 13 : 8, scoreOpponent: result === 'V' ? 8 : 13,
    kills: 15, deaths: 15, adr: 75, mvp: false, playedLive: false,
  }) as unknown as S.SoloMatchRecord),
});
const offerFrom = (club: S.SoloCareerState['clubs'][number], international: boolean): S.SoloOffer => ({
  id: `o-${club.id}`, kind: 'PROPOSTA', clubId: club.id, clubName: nameOf(club.id), tier: club.tier, region: club.region, prestige: 90, international, salaryK: 12, monthsLeft: 24, signingBonus: 4000, rolePromise: 'ROTACAO', expiresAbsWeek: 22,
}) as unknown as S.SoloOffer;
const top = [...pro.clubs].sort((a, b) => a.vrsRank - b.vrsRank).find((c) => c.id !== 'pain')!;
const small = pro.clubs.find((c) => c.tier === 3)!;
const nameOf = (id: string) => REAL_CLUBS.find((c) => c.id === id)!.name;
const SMALL = nameOf(small.id);

/** O fato que puxa cada cena e o mesmo save sem ele. */
const CASES: Record<SoloSceneId, { on: () => S.SoloCareerState; off: () => S.SoloCareerState }> = {
  GRINGA: { on: () => ({ ...pro, offers: [offerFrom(top, true)] }), off: () => ({ ...pro, offers: [offerFrom(top, false)] }) },
  MULTA: { on: () => ({ ...pro, offers: [offerFrom(top, false)] }), off: () => ({ ...pro, contract: { ...pro.contract!, monthsLeft: 3 }, offers: [offerFrom(top, false)] }) },
  VESPERA_MAJOR: { on: () => { KIT_FIXTURE = { ...sample, tournamentKind: 'MAJOR' } as S.SoloFixture; return pro; }, off: () => { KIT_FIXTURE = sample; return pro; } },
  LESAO: { on: () => ({ ...pro, player: { ...pro.player, fatigue: 84 } }), off: () => pro },
  BANCO: { on: () => ({ ...pro, contract: { ...pro.contract!, rolePromise: 'RESERVA' }, coachTrust: 30 }), off: () => pro },
  BASE_IMPACIENTE: {
    on: () => ({ ...pro, contract: { ...pro.contract!, rolePromise: 'ACADEMIA' }, careerStats: { ...pro.careerStats, maps: 12 } }),
    off: () => ({ ...pro, contract: { ...pro.contract!, rolePromise: 'ACADEMIA' }, careerStats: { ...pro.careerStats, maps: 4 } }),
  },
  TESTE: {
    on: () => { near.push({ ...S.getScoutRadar(mix)[0], status: 'OBSERVANDO', mapsLeft: 0, wait: 0, gap: 1 } as unknown as S.ScoutRadarEntry); return mix; },
    off: () => { near.push({ ...S.getScoutRadar(mix)[0], status: 'OBSERVANDO', mapsLeft: 0, wait: 0, gap: 30 } as unknown as S.ScoutRadarEntry); return mix; },
  },
  RIVAL_PROVOCA: { on: () => { KIT_FIXTURE = { ...sample, duel: true } as S.SoloFixture; return pro; }, off: () => { KIT_FIXTURE = { ...sample, duel: false } as S.SoloFixture; return pro; } },
  BAGRE_DA_VEZ: { on: () => played(pro, ['V', 0.62]), off: () => played(pro, ['V', 1.02]) },
  PRESSAO: { on: () => played(pro, ['D', 1], ['D', 1], ['D', 1]), off: () => played(pro, ['D', 1], ['V', 1], ['D', 1]) },
  HEROI: { on: () => played(pro, ['V', 1.6]), off: () => played(pro, ['D', 1.6]) },
  IGL_CONFLITO: { on: () => withIgl(20), off: () => withIgl(60) },
  SALARIO_ATRASADO: { on: () => broke(4), off: () => broke(2) },
  COLEGA_EM_CRISE: { on: () => played(pro, ['D', 1], ['D', 1]), off: () => played(pro, ['V', 1], ['D', 1]) },
  TROCA_FUNCAO: { on: () => played(pro, ['V', 0.9], ['D', 0.9], ['V', 0.9], ['D', 0.9]), off: () => played(pro, ['V', 1.2], ['D', 1.1], ['V', 1], ['D', 1]) },
  CASA_CHAMA: { on: () => ({ ...pro, player: { ...pro.player, morale: 30 } }), off: () => pro },
};
function withIgl(bond: number) {
  const igl = S.getSoloRoom(pro).find((p) => p.kind === 'IGL')!;
  return withLife(pro, { bonds: { [igl.id]: bond } });
}
function broke(losses: number): S.SoloCareerState {
  return { ...pro, contract: { ...pro.contract!, clubId: small.id }, clubs: pro.clubs.map((c) => (c.id === small.id ? { ...c, form: Array.from({ length: 5 }, (_, i) => (i < losses ? 'D' as const : 'V' as const)) } : c)) };
}
const facts = (id: SoloSceneId, side: 'on' | 'off') => {
  KIT_FIXTURE = null;
  near.length = 0;
  const s = CASES[id][side]();
  return { s, facts: SOLO_SCENES[id].when(s, kit) };
};
const staged = (s: S.SoloCareerState, script: SoloSceneId, about: SoloSceneFacts): S.SoloCareerState => {
  const scene: SoloScene = { id: `cena-${script}`, script, v: 0, place: SOLO_SCENES[script].place, who: SOLO_SCENES[script].who, facts: about, absWeek: S.soloAbsWeek(s) };
  return withLife(s, { scene });
};
const ALL = Object.keys(SOLO_SCENES) as SoloSceneId[];

describe('cenas', () => {
  it('a fila tem as 16, cada uma uma vez', () => expect([...SCENE_ORDER].sort()).toEqual([...ALL].sort()));

  it.each(ALL)('%s nasce do fato e não aparece sem ele', (id) => {
    expect(facts(id, 'on').facts).not.toBeNull();
    expect(facts(id, 'off').facts).toBeNull();
  });

  it.each(ALL)('%s: o botão promete o que a resposta faz, e a cena se fecha', (id) => {
    const { s, facts: about } = facts(id, 'on');
    const from = staged(s, id, about!);
    const ask = { kind: 'CENA' as const, id: `cena-${id}`, scene: from.life!.scene! };
    const options = soloAskOptions(from, ask);
    expect(options.length).toBeGreaterThan(1);
    for (const o of options) {
      const after = S.answerSoloScene(from, o.id);
      expect(o.after).toEqual(after);
      expect(after.receipts![0]).toMatchObject({ kind: 'CENA', name: id, note: o.id });
      expect(after.life!.scene).toBeNull();
      expect(after.life!.notes[0]).toMatchObject({ script: id, choice: o.id });
      // Resposta dada não se dá de novo.
      expect(S.answerSoloScene(after, o.id)).toBe(after);
      for (const n of [after.coachTrust, after.chemistry, after.mediaHype, after.player.morale, after.player.fatigue]) { expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(100); }
      expect(after.wealth).toBeGreaterThanOrEqual(0);
    }
  });

  it('nenhuma resposta é de graça: cada cena cobra em pelo menos uma saída e nenhuma saída é igual a outra', () => {
    for (const id of ALL) {
      const { s, facts: about } = facts(id, 'on');
      const sides = choicesOf(s, id).map((c) => JSON.stringify([c.effects(s, about!), c.pact, c.act]));
      expect(new Set(sides).size, id).toBe(sides.length);
    }
  });

  it('sem dinheiro, a saída paga fica trancada', () => {
    const s = staged({ ...pro, wealth: 0, player: { ...pro.player, fatigue: 90 } }, 'LESAO', { n: 90 });
    expect(S.soloSceneOptions(s).find((o) => o.id === 'exame')).toMatchObject({ affordable: false });
    expect(S.answerSoloScene(s, 'exame')).toBe(s);
  });

  it('dilema na semana ou partida aberta: a cena espera', () => {
    const { s } = facts('LESAO', 'on');
    expect(turnSoloLife(s, kit).life?.scene?.script).toBe('LESAO');
    expect(turnSoloLife({ ...s, pendingEvent: { id: 'x' } as S.SoloLifeEvent }, kit).life?.scene ?? null).toBeNull();
    const live = staged({ ...s, liveMatch: S.createSoloMatch(s, 'de_mirage') }, 'LESAO', { n: 84 });
    expect(S.getSoloScene(live)).toBeNull();
  });

  it('ignorar não mexe em nada: vira lembrança sem resposta, e a mesma cena descansa', () => {
    const { s } = facts('LESAO', 'on');
    const shown = turnSoloLife(s, kit);
    const next = turnSoloLife({ ...shown, week: shown.week + 1 }, kit);
    expect(next.life!.notes[0]).toMatchObject({ script: 'LESAO', choice: null });
    expect(next.life!.scene).toBeNull();
    expect({ ...next, life: null }).toEqual({ ...shown, week: shown.week + 1, life: null });
  });

  it('proposta que saiu da mesa leva a cena junto; as três respostas da proposta mexem nela', () => {
    const { s, facts: about } = facts('GRINGA', 'on');
    const from = staged(s, 'GRINGA', about!);
    expect(S.getSoloScene({ ...from, offers: [] })).toBeNull();
    expect(S.answerSoloScene(from, 'abrir').offers[0].expiresAbsWeek).toBe(from.offers[0].expiresAbsWeek + S.LONGER);
    expect(S.answerSoloScene(from, 'ficar').offers).toEqual([]);
  });

  it('multa: sai do contrato, e forçar ou ficar muda dinheiro de verdade', () => {
    expect(S.soloBuyout(pro)).toEqual({ clubId: 'pain', monthsLeft: 14, amount: 58_800 });
    expect(S.soloBuyout(mix)).toBeNull();
    const { s, facts: about } = facts('MULTA', 'on');
    const from = staged(s, 'MULTA', about!);
    expect(S.answerSoloScene(from, 'forcar').offers[0].signingBonus).toBe(5000);
    const stayed = S.answerSoloScene(from, 'aumento');
    expect(stayed.offers).toEqual([]);
    expect(stayed.contract!.salaryK).toBeCloseTo(7.7);
  });
});

describe('combinados', () => {
  const promised = (script: SoloSceneId, choice: string, s: S.SoloCareerState, about: SoloSceneFacts, rating: number) => {
    const agreed = S.answerSoloScene(staged(s, script, about), choice);
    const [pact] = agreed.life!.pacts;
    // Falta um jogo: o que ele render decide.
    return withLife(agreed, { pacts: [{ ...pact, rating, played: Array.from({ length: pact.maps - 1 }, () => rating) }] });
  };
  const ready: S.SoloCareerState = { ...pro, week: Array.from({ length: 40 }, (_, i) => i + 5).find((week) => S.getSoloFixture({ ...pro, week }))! };

  it.each([['cumprido', 0.01, 'CUMPRIU', true], ['quebrado', 3, 'QUEBROU', false]] as const)('%s: fecha com recibo próprio e a consequência prometida', (_, need, note, kept) => {
    const s = promised('BAGRE_DA_VEZ', 'prometer', ready, { rating: 0.6, rival: 'x' }, need);
    const after = S.simulateSoloMatch(s);
    expect(after.life!.pacts).toEqual([]);
    expect(after.receipts![0]).toMatchObject({ kind: 'COMBINADO', name: 'BAGRE_DA_VEZ', note });
    expect(after.receipts![1].kind).toBe('PARTIDA');
    expect(after.life!.notes[0].kept).toBe(kept);
    const hype = after.receipts![0].rows.find((r) => r.gauge === 'HYPE');
    expect(Math.sign(hype!.to - hype!.from!)).toBe(kept ? 1 : -1);
  });

  it('teste cumprido vira proposta de verdade, inteira na mesa na semana seguinte', () => {
    const s = { ...ready, contract: null, wealth: 500 };
    const week = Array.from({ length: 40 }, (_, i) => i + 5).find((w) => S.getSoloFixture({ ...s, week: w }))!;
    const after = S.simulateSoloMatch(promised('TESTE', 'aceitar', { ...s, week }, { club: SMALL, clubId: small.id }, 0.01));
    const offer = after.offers.find((o) => o.clubId === small.id)!;
    expect(offer).toBeDefined();
    expect(offer.expiresAbsWeek - S.soloAbsWeek(after)).toBeGreaterThan(1);
    expect(S.simulateSoloMatch(promised('TESTE', 'aceitar', { ...s, week }, { club: SMALL, clubId: small.id }, 3)).offers.some((o) => o.clubId === small.id)).toBe(false);
  });

  it('salário segurado volta com metade a mais, e o combinado do clube acaba com o clube', () => {
    const pact = { id: 'p', script: 'SALARIO_ATRASADO' as const, choice: 'segurar', facts: { n: 1000 }, sinceAbsWeek: 1, maps: 3, rating: 1, played: [] };
    expect(S.previewSoloPact(pro, pact).kept.find((r) => r.gauge === 'DINHEIRO')).toMatchObject({ from: pro.wealth, to: pro.wealth + 1500 });
    expect(pactAfter(pro, { ...pact, choice: 'nada' }, true, kit)).toBe(pro);
    const s = withLife(pro, { pacts: [pact, { ...pact, id: 'q', script: 'BAGRE_DA_VEZ', choice: 'prometer' }] });
    expect(lifeAfterMove(s, { ...s, contract: { ...s.contract!, clubId: small.id } }).life!.pacts.map((p) => p.script)).toEqual(['BAGRE_DA_VEZ']);
  });
});

describe('função', () => {
  it('a troca recalcula o OVR, muda a vaga disputada, custa com o coach e tem descanso', () => {
    expect(S.canChangeSoloRole(pro, 'ENTRY')).toBe(false);
    const after = S.changeSoloRole(pro, 'LURKER');
    expect(after.player.role).toBe('LURKER');
    expect(after.coachTrust).toBe(pro.coachTrust - 6);
    expect(after.receipts![0]).toMatchObject({ kind: 'FUNCAO', name: 'LURKER' });
    expect(after.receipts![0].rows).toEqual(S.previewSoloRole(pro, 'LURKER'));
    expect(S.getSoloRoom(after).some((p) => p.role === 'LURKER')).toBe(false);
    expect(S.getSoloRoom(after).some((p) => p.role === 'ENTRY')).toBe(true);
    expect(S.changeSoloRole(after, 'ENTRY')).toBe(after);
    expect(S.soloRoleWait(after)).toBe(S.ROLE_REST);
    expect(S.changeSoloRole({ ...after, week: after.week + S.ROLE_REST }, 'ENTRY').player.role).toBe('ENTRY');
  });
  it('quando é o coach quem pede, aceitar não cobra', () => {
    const { s, facts: about } = facts('TROCA_FUNCAO', 'on');
    const after = S.answerSoloScene(staged(s, 'TROCA_FUNCAO', about!), 'aceitar');
    expect(after.player.role).toBe(about!.role);
    expect(after.coachTrust).toBeGreaterThan(s.coachTrust);
  });
});

describe('vestiário', () => {
  it('titular tem os titulares do clube; base e fila têm os deles; e a semana só dá uma conversa', () => {
    expect(playsOfficial(pro)).toBe(true);
    const five = S.getSoloRoom(pro);
    expect(five.map((p) => p.kind)).toEqual(['COACH', 'IGL', 'COLEGA', 'COLEGA', 'COLEGA']);
    const club = REAL_CLUBS.find((c) => c.id === 'pain')!;
    for (const p of five.slice(1)) expect(club.players.some((x) => x.id === p.id && x.isStarter)).toBe(true);
    expect(S.getSoloRoom({ ...pro, contract: { ...pro.contract!, rolePromise: 'ACADEMIA' } })).toHaveLength(5);
    expect(S.getSoloRoom(mix).map((p) => p.kind)).toEqual(['COLEGA', 'COLEGA', 'AMIGO']);
  });
  it.each([['pro', pro], ['mix', mix]] as const)('%s: a prévia da conversa é o que ela faz, com qualquer pessoa e tom', (_, s) => {
    for (const p of S.getSoloRoom(s)) for (const tone of S.SOLO_TONES) {
      const seen = S.getSoloTalkPreview(s, p.id, tone), after = S.talkInRoom(s, p.id, tone);
      expect(after.receipts![0]).toMatchObject({ kind: 'CONVERSA', name: p.nick, note: tone, rows: seen.rows });
      expect(bondWith(after, p.id) - p.bond).toBe(seen.bond);
      expect(S.canTalk(after)).toBe(false);
      expect(S.talkInRoom(after, p.id, tone)).toBe(after);
    }
  });
  it('relação pesa na chance, para cima e para baixo, e não pesa para quem nunca mexeu nela', () => {
    const s = { ...pro, week: sample ? Array.from({ length: 52 }, (_, i) => i + 1).find((week) => S.getSoloFixture({ ...pro, week })?.kind === 'OFICIAL')! : pro.week };
    const ids = S.getSoloRoom(s).slice(1).map((p) => p.id), odds = (x: S.SoloCareerState) => S.getSoloChance(x)!.chance;
    expect(roomForm(s)).toBe(0);
    expect(odds(shiftSoloBonds(s, ids, 40))).toBeGreaterThan(odds(s));
    expect(odds(shiftSoloBonds(s, ids, -40))).toBeLessThan(odds(s));
    expect(S.soloRoomPoints(shiftSoloBonds(s, ids, 40))).toBeGreaterThan(0);
  });
});

describe('carreira inteira', () => {
  const run = (seed: number, answer: boolean) => {
    let s = S.createSoloCareer({ nick: 'kaue', age: 17, nationality: 'BR', city: 'Curitiba', archetype: 'AGRO_ENTRY', role: 'ENTRY', seed });
    const seen: SoloSceneId[] = [];
    // Save antigo: sem vida guardada.
    delete (s as { life?: unknown }).life;
    for (let i = 0; i < 60; i++) {
      const scene = S.getSoloScene(s);
      if (scene) {
        seen.push(scene.script);
        expect(s.pendingEvent).toBeNull();
        if (answer) { const open = S.soloSceneOptions(s).filter((o) => o.affordable); s = S.answerSoloScene(s, open[i % open.length].id); }
      }
      // O dilema parado segura as cenas: nas duas carreiras ele tem resposta.
      if (s.pendingEvent) s = S.answerSoloEvent(s, s.pendingEvent.choices[0].id);
      if (answer) {
        if (s.offers[0]) s = S.respondSoloOffer(s, s.offers[0].id, 'ACEITAR');
        const room = S.getSoloRoom(s);
        s = S.talkInRoom(s, room[i % room.length].id, S.SOLO_TONES[i % 4]);
      }
      s = S.advanceSoloWeek(S.runSoloWeek(s, S.suggestSoloRoutine(s)));
      expect(JSON.parse(JSON.stringify(s))).toEqual(s);
      expect(s.life?.notes.length ?? 0).toBeLessThanOrEqual(40);
    }
    return { s, seen };
  };
  it.each([[7, false], [7, true], [21, true], [98, false]] as const)('60 semanas, semente %i, respondendo: %s', (seed, answer) => {
    const { s, seen } = run(seed, answer);
    expect(S.soloAbsWeek(s)).toBe(S.soloAbsWeek(born) + 60);
    expect(seen.length).toBeGreaterThan(4);
    // Quem assina vive mais: sem clube não há coach, multa nem vestiário.
    expect(new Set(seen).size).toBeGreaterThan(answer ? 4 : 1);
    getSoloWeekAsk(s);
  });
});
