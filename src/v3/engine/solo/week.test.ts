// O que cada escolha da semana vale no próximo jogo: o número antes do clique, a conta da partida e o recibo têm de ser um só.
import { describe, expect, it } from 'vitest';
import { averagePp } from '../prep.ts';
import { PP_STRENGTH, STYLE_HOLD } from '../career/prepCards.ts';
import { readLineupStyle } from '../coach.ts';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import { STRENGTH_PER_PP, STYLE_ANSWER, STYLE_KEPT } from '../rivalCards.ts';
import {
  advanceSoloWeek, AIM_FORM, answerSoloInterview, answerSoloPhone, buySolo, canBuySolo, chooseSoloAction, createSoloCareer, createSoloMatch, finishSoloMatch, getSoloChance,
  getSoloFixture, getSoloForm, getSoloMajorMove, getSoloRivalRead, isBoldAnswer, loadSoloCareer, previewSoloBuy, previewSoloInterview, previewSoloStake, respondSoloOffer,
  runSoloWeek, SOLO_ACTIONS, SOLO_BUYS, SOLO_PLAYER_ID, SOLO_SAVE_KEY, SOLO_REPEAT_YIELD, soloAbsWeek, soloActionPoints, soloBuyPrice, soloBuyWait, soloDuelIn,
  simulateSoloMatch, STUDY_PP, TACTIC_PP, DUEL_EVERY,
} from './soloCareer.ts';
import type { SoloAction, SoloBuyId, SoloCareerState, SoloContract, SoloGauge, SoloOffer, SoloReceiptRow } from './soloCareer.ts';
import { GEAR_FORM, HOME_MORALE, ROLE_CORE } from './content.ts';
import { STUDY_NAME } from './week.ts';

const rookie = (seed = 7, role: 'ENTRY' | 'IGL' = 'ENTRY') => createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role, archetype: 'AGRO_ENTRY', seed });
const signed = (clubId: string, state = rookie(), contract: Partial<SoloContract> = {}): SoloCareerState => ({
  ...state, coachTrust: 80, contract: { clubId, rolePromise: 'ESTRELA', salaryK: 10, monthsLeft: 24, ...contract },
});
const tired = (s: SoloCareerState, fatigue: number): SoloCareerState => ({ ...s, player: { ...s.player, fatigue } });
const by = (rows: SoloReceiptRow[], gauge: SoloGauge) => rows.filter((r) => r.gauge === gauge).reduce((n, r) => n + r.to - (r.from ?? r.to), 0);
/** Semanas parelhas, da base ao Tier 1: é no jogo igual que a escolha decide. */
const EVEN = [...Array(40).keys()].flatMap((seed) => [rookie(seed), signed('furia', rookie(seed), { rolePromise: 'ACADEMIA' }), signed('pain', rookie(seed)), signed('furia', rookie(seed))])
  .filter((s) => Math.abs((getSoloChance(s)?.chance ?? 0) - 0.5) < 0.1);

describe('quanto vale cada escolha da semana', () => {
  it('num jogo igual, treinar põe pelo menos dois pontos de chance, e a live tira', () => {
    expect(EVEN.length).toBeGreaterThan(30);
    for (const s of EVEN) {
      for (const action of ['DM_AIM', 'ESTUDO_DEMO', 'TREINO_TATICO'] as const) expect(soloActionPoints(s, action)).toBeGreaterThanOrEqual(2);
      expect(soloActionPoints(tired(s, 60), 'DESCANSO_MENTAL')).toBeGreaterThanOrEqual(2);
      expect(soloActionPoints(s, 'STREAM')).toBeLessThanOrEqual(0);
    }
  });

  it('nenhum treino é o melhor para todo mundo: descansado se treina, exausto se descansa', () => {
    const best = (s: SoloCareerState) => (Object.keys(SOLO_ACTIONS) as SoloAction[]).sort((a, b) => soloActionPoints(s, b) - soloActionPoints(s, a))[0];
    for (const s of EVEN.slice(0, 20)) {
      expect(best(tired(s, 20))).not.toBe('DESCANSO_MENTAL');
      expect(best(tired(s, 90))).toBe('DESCANSO_MENTAL');
    }
  });

  it('o número do botão é o do recibo, e as parcelas somam a chance', () => {
    for (const s of EVEN.slice(0, 12)) {
      for (const action of Object.keys(SOLO_ACTIONS) as SoloAction[]) {
        const next = chooseSoloAction(s, action);
        expect(next.receipts![0].points ?? 0).toBe(soloActionPoints(s, action));
        const { chance, parts } = getSoloChance(next)!;
        expect(50 + parts.reduce((n, p) => n + p.points, 0)).toBeCloseTo(chance * 100, 6);
      }
    }
  });

  it('a segunda sessão igual rende menos, e sessão de quem está exausto também', () => {
    const [s] = EVEN;
    const work = (list: SoloAction[], fatigue = 20) => runSoloWeek(tired(s, fatigue), list).weekWork!;
    expect(work(['ESTUDO_DEMO', 'ESTUDO_DEMO']).ESTUDO_DEMO).toBeCloseTo(1 + SOLO_REPEAT_YIELD);
    expect(work(['ESTUDO_DEMO'], 95).ESTUDO_DEMO!).toBeLessThan(1);
    // O treino é do jogo da semana: na seguinte, começa de novo.
    const next = advanceSoloWeek(runSoloWeek(s, ['DM_AIM', 'ESTUDO_DEMO']));
    expect(next.weekWork).toEqual({});
    expect(getSoloForm(next).parts.find((p) => p.key === 'MIRA')!.value).toBe(0);
  });

  it('a chance escrita é a que a semana simulada paga', () => {
    const rate = { idle: 0, idleSaid: 0, worked: 0, workedSaid: 0, n: 0 };
    for (let seed = 1; seed <= 500; seed++) {
      const idle = signed('pain', rookie(seed));
      if (!getSoloFixture(idle)) continue;
      const worked = runSoloWeek(idle, ['ESTUDO_DEMO', 'TREINO_TATICO']);
      rate.n++;
      rate.idle += Number(simulateSoloMatch(idle).history[0].result === 'V');
      rate.worked += Number(simulateSoloMatch(worked).history[0].result === 'V');
      rate.idleSaid += getSoloChance(idle)!.chance;
      rate.workedSaid += getSoloChance(worked)!.chance;
    }
    expect(rate.n).toBeGreaterThan(400);
    expect(Math.abs(rate.idle - rate.idleSaid) / rate.n).toBeLessThan(0.05);
    expect(Math.abs(rate.worked - rate.workedSaid) / rate.n).toBeLessThan(0.05);
    expect((rate.worked - rate.idle) / rate.n).toBeGreaterThan(0.02);
  });
});

describe('o treino entra em campo', () => {
  it('estudo, tático e mira viram ficha, com o peso que a chance conta', () => {
    const s = signed('pain');
    const m = createSoloMatch(tired(runSoloWeek(s, ['ESTUDO_DEMO', 'TREINO_TATICO']), 60), 'de_mirage')!;
    const card = (id: string) => m.prep!.find((c) => c.id === id)!;
    expect(averagePp(card('answer'))).toBeCloseTo(STUDY_PP, 0);
    expect(averagePp(card('tactic-execute')) + averagePp(card('tactic-retake'))).toBeCloseTo(TACTIC_PP, 0);
    // Ficha de treino do time soma no round; a de quem já está na força do jogador só aparece.
    expect(card('tactic-execute').logit).toBeGreaterThan(0);
    expect(card('tired').logit).toBe(0);
    expect(card('tired').pp).toBeLessThan(0);
    const aim = createSoloMatch(chooseSoloAction(s, 'DM_AIM'), 'de_mirage')!;
    expect(aim.prep!.map((c) => [c.id, c.logit])).toEqual([['aim', 0]]);
    const mine = (m: { units: { id: string; skill: number }[] }) => m.units.find((u) => u.id === SOLO_PLAYER_ID)!.skill;
    expect(mine(aim) - mine(createSoloMatch(s, 'de_mirage')!)).toBeCloseTo(AIM_FORM, 0);
    expect(createSoloMatch(s, 'de_mirage')!.prep).toBeUndefined();
  });

  it('o estudo ensaia a resposta ao jeito do quinteto que está do outro lado', () => {
    const styles = new Set<string>();
    for (const clubId of ['pain', 'furia', 'vitality', 'navi', 'mouz', 'faze', 'spirit', 'mongolz']) {
      for (let seed = 1; seed <= 6; seed++) {
        const s = signed(clubId, rookie(seed));
        const read = getSoloRivalRead(s);
        if (!read) continue;
        styles.add(read.style);
        const next = chooseSoloAction(s, 'ESTUDO_DEMO');
        expect(next.receipts![0].notes).toEqual([{ code: `LEU_${read.style}`, ...(read.lead && { name: read.lead.nick }) }]);
        const m = createSoloMatch(next, 'de_mirage')!;
        expect(m.prep![0]).toMatchObject({ id: 'answer', source: 'STUDY', when: STYLE_ANSWER[read.style], label: STUDY_NAME[read.style] });
        expect(readLineupStyle(m.units.slice(5).map((u) => ({ nick: u.nick, role: u.role, skill: u.skill, age: u.age }))).style).toBe(read.style);
      }
    }
    expect(styles.size).toBeGreaterThan(1);
  });

  it('os atributos do atleta vão para o servidor, e o IGL encontra o rival que a tela leu', () => {
    const s = signed('furia', rookie(7, 'IGL'));
    const m = createSoloMatch(s, 'de_mirage')!;
    expect(m.units.find((u) => u.id === SOLO_PLAYER_ID)!.attributes).toEqual(expect.arrayContaining([expect.any(Number)]));
    expect(m.units.every((u) => u.attributes?.length === 9)).toBe(true);
    expect(m.coach!.rivalStyle).toBe(getSoloRivalRead(s)!.style);
  });

  it('a conversão em força é a mesma da carreira de técnico', () => {
    expect([STRENGTH_PER_PP, STYLE_KEPT]).toEqual([PP_STRENGTH, STYLE_HOLD]);
  });

  it('o recibo da partida diz a chance de antes e o que cada escolha pôs nela', () => {
    const s = runSoloWeek(signed('pain'), ['ESTUDO_DEMO', 'DM_AIM']);
    const { chance } = getSoloChance(s)!;
    const receipt = simulateSoloMatch(s).receipts![0];
    expect(receipt).toMatchObject({ kind: 'PARTIDA', odds: chance });
    expect(receipt.work!.map((w) => w.key)).toEqual(expect.arrayContaining(['ESTUDO', 'MIRA']));
  });
});

describe('o dinheiro do atleta', () => {
  const rich = (s = signed('pain')): SoloCareerState => ({ ...tired(s, 60), wealth: 1_000_000 });

  it('sem saldo ou fora do prazo nada muda; com saldo, paga o preço da tela', () => {
    const poor = { ...signed('pain'), wealth: 100 };
    for (const id of Object.keys(SOLO_BUYS) as SoloBuyId[]) {
      expect(buySolo(poor, id)).toBe(poor);
      const s = rich();
      const next = buySolo(s, id);
      expect(s.wealth - next.wealth).toBe(soloBuyPrice(s, id));
      const { rows, points } = previewSoloBuy(s, id);
      expect(next.receipts![0].points ?? 0).toBe(points);
      // Dinheiro alto já vale degrau da jornada: o XP dele vem à parte, na nota.
      const steps = (next.receipts![0].notes ?? []).filter((n) => n.code === 'DEGRAU').reduce((n, x) => n + x.value!, 0);
      for (const { gauge } of rows) expect([gauge, by(next.receipts![0].rows, gauge)]).toEqual([gauge, by(rows, gauge) + (gauge === 'XP' ? steps : 0)]);
      // Uma vez por prazo, e a casa uma vez na vida.
      expect(canBuySolo(next, id)).toBe(false);
      const { every } = SOLO_BUYS[id];
      expect(soloBuyWait(next, id)).toBe(every ?? null);
    }
  });

  it('o preço acompanha o que o atleta ganha', () => {
    expect(soloBuyPrice(rookie(), 'FISIO')).toBe(SOLO_BUYS.FISIO.floor);
    expect(soloBuyPrice(signed('pain', rookie(), { salaryK: 40 }), 'FISIO')).toBeGreaterThan(soloBuyPrice(signed('pain'), 'FISIO'));
  });

  it('fisioterapia e equipamento chegam ao jogo com pelo menos dois pontos', () => {
    for (const s of EVEN.slice(0, 20)) for (const id of ['FISIO', 'EQUIPAMENTO'] as const) expect(previewSoloBuy(rich(s), id).points).toBeGreaterThanOrEqual(2);
  });

  it('a aula ensina as duas habilidades da função e o equipamento envelhece numa temporada', () => {
    const s = rich();
    const taught = buySolo(s, 'AULA');
    for (const at of ROLE_CORE.ENTRY) expect(taught.player.attributes[at] + taught.player.progress[at]).toBeGreaterThan(s.player.attributes[at] + s.player.progress[at]);
    let g = buySolo(s, 'EQUIPAMENTO');
    const gear = (x: SoloCareerState) => getSoloChance({ ...x, lastMatchAbsWeek: -1 })?.parts.find((p) => p.key === 'EQUIPAMENTO')?.points;
    expect(gear(g)).toBeGreaterThan((GEAR_FORM / 5) * 3);
    for (let i = 1; i < SEASON_WEEKS; i++) g = advanceSoloWeek({ ...g, offers: [], pendingEvent: null });
    expect(soloBuyWait(g, 'EQUIPAMENTO')).toBe(1);
    g = advanceSoloWeek(g);
    expect(g.receipts!.find((r) => r.kind === 'SEMANA')!.notes!.map((n) => n.code)).toContain('EQUIPAMENTO_VENCEU');
    expect(soloBuyWait(g, 'EQUIPAMENTO')).toBe(0);
  });

  it('com a família bem, a moral não desce do piso; quem já estava abaixo não ganha moral de graça', () => {
    const low = (s: SoloCareerState, morale: number) => ({ ...s, player: { ...s.player, morale } });
    const home = buySolo(rich(), 'CASA');
    const hit = (s: SoloCareerState) => { let x = s; for (let i = 0; i < 6; i++) x = advanceSoloWeek({ ...x, offers: [], pendingEvent: null }); return x.player.morale; };
    expect(hit(low(home, 62))).toBeGreaterThanOrEqual(HOME_MORALE);
    expect(chooseSoloAction(low(home, 30), 'DM_AIM').player.morale).toBeLessThan(HOME_MORALE);
  });

  it('a live paga mais que o piso de uma aula por mês, e cresce com a torcida', () => {
    const pay = (followers: number) => { const s = { ...signed('pain'), followers }; return by(chooseSoloAction(s, 'STREAM').receipts![0].rows, 'DINHEIRO'); };
    expect(pay(0)).toBeGreaterThanOrEqual(40);
    expect(pay(200_000)).toBeGreaterThan(pay(0) * 50);
  });
});

describe('a vaga no Major e a troca de camisa', () => {
  const cut = () => {
    let s = signed('mibr', rookie(3));
    for (let i = 0; i < SEASON_WEEKS && !s.majorSpot; i++) s = advanceSoloWeek({ ...s, offers: [], pendingEvent: null });
    return s;
  };
  const offer = (clubId: string): SoloOffer => ({
    id: 'x', kind: 'PROPOSTA', clubId, clubName: clubId, clubTag: '', tier: 1, region: 'EU', country: '', prestige: 90, international: true, rolePromise: 'ESTRELA',
    salaryK: 20, monthsLeft: 20, signingBonus: 0, pitch: '', expiresAbsWeek: 99, negotiated: false,
  } as SoloOffer);

  it('a proposta avisa, o recibo confirma e o calendário cumpre', () => {
    const s = cut();
    expect(s.majorInvites!.clubIds).toHaveLength(32);
    const invited = s.majorInvites!.clubIds.filter((id) => id !== 'mibr').slice(0, 3);
    const out = s.clubs.filter((c) => !s.majorInvites!.clubIds.includes(c.id)).slice(0, 3).map((c) => c.id);
    for (const clubId of [...invited, ...out]) {
      const goes = invited.includes(clubId);
      expect(getSoloMajorMove(s, clubId)!.move).toBe(goes ? 'VAI_JUNTO' : 'PERDE_VAGA');
      const next = respondSoloOffer({ ...s, offers: [offer(clubId)] }, 'x', 'ACEITAR');
      const codes = next.receipts![0].notes!.map((n) => n.code);
      expect(codes.includes('MAJOR_JUNTO')).toBe(goes);
      expect(codes.includes('SEM_MAJOR')).toBe(!goes);
      let week = next;
      for (let i = 0; i < 3; i++) { if (getSoloFixture(week)?.majorCycle) break; week = advanceSoloWeek({ ...week, offers: [], pendingEvent: null }); }
      expect(!!getSoloFixture(week)?.majorCycle).toBe(goes);
    }
    expect(getSoloMajorMove(s, 'mibr')).toBeNull();
  });
});

describe('o rival de geração e a palavra dada', () => {
  it('na base e na ladder os dois se cruzam uma vez a cada quatro semanas, com ele em campo', () => {
    for (const s of [rookie(3), signed('furia', rookie(3), { rolePromise: 'ACADEMIA' })]) {
      let x = s;
      const weeks: number[] = [];
      for (let i = 0; i < 12; i++) {
        const said = soloDuelIn(x);
        const fixture = getSoloFixture(x);
        if (fixture?.duel) {
          weeks.push(soloAbsWeek(x));
          expect(said).toBe(0);
          expect(createSoloMatch(x)!.units.slice(5).map((u) => u.nick)).toContain(x.nemesis.nick);
        } else if (fixture) expect(said).toBeGreaterThan(0);
        x = { ...advanceSoloWeek({ ...x, offers: [], pendingEvent: null }), contract: s.contract, coachTrust: 40 };
      }
      expect(weeks.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < weeks.length; i++) expect((weeks[i] - weeks[i - 1]) % DUEL_EVERY).toBe(0);
    }
  });

  it('o duelo conta no placar e paga o que a tela prometeu', () => {
    let won = 0, lost = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const base = rookie(seed);
      const s = { ...base, mediaHype: 40, player: { ...base.player, morale: 60 }, week: 1 + ((7 - (seed + 1) % DUEL_EVERY) % DUEL_EVERY) };
      if (!getSoloFixture(s)?.duel) continue;
      const stake = previewSoloStake(s, 'DUELO');
      const next = simulateSoloMatch(s);
      const cause = next.receipts![0].causes!.find((c) => c.key.startsWith('DUELO'))!;
      const beat = cause.key === 'DUELO_GANHO';
      expect(cause.name).toBe(s.nemesis.nick);
      expect(next.duels).toEqual({ won: Number(beat), lost: Number(!beat) });
      expect(by(cause.rows, 'HYPE')).toBe(by(stake[beat ? 'win' : 'lose'], 'HYPE'));
      if (beat) won++; else lost++;
    }
    expect(Math.min(won, lost)).toBeGreaterThan(0);
  });

  it('quem banca o resultado em público é cobrado no jogo seguinte, uma vez', () => {
    let kept = 0, owed = 0;
    for (let seed = 1; seed <= 24; seed++) {
      let s = signed('pain', rookie(seed));
      for (let week = 0; week < 10; week++) {
        const ask = s.hltv.interviews.find((i) => i.status === 'ABERTA' && i.options.some((o) => isBoldAnswer(o.id)));
        const bold = ask?.options.find((o) => isBoldAnswer(o.id));
        if (ask && bold && getSoloFixture(s) && getSoloChance(s)) {
          const preview = previewSoloInterview(s, ask.id, bold.id);
          const spoken = answerSoloInterview(s, ask.id, bold.id);
          expect(spoken.word).toBe(`“${bold.quote}”`);
          expect(spoken.receipts![0]).toMatchObject({ kind: 'ENTREVISTA', rows: preview, notes: [{ code: 'PALAVRA', name: spoken.word }] });
          const stake = previewSoloStake({ ...spoken, mediaHype: 40 }, 'PALAVRA');
          const after = simulateSoloMatch({ ...spoken, mediaHype: 40 });
          const cause = after.receipts![0].causes!.find((c) => c.key.startsWith('PALAVRA'))!;
          const won = after.history[0].result === 'V';
          expect(cause).toMatchObject({ key: won ? 'PALAVRA_CUMPRIDA' : 'PALAVRA_COBRADA', name: spoken.word });
          expect(by(cause.rows, 'HYPE')).toBe(by(stake[won ? 'win' : 'lose'], 'HYPE'));
          expect(after.word).toBeNull();
          if (won) kept++; else owed++;
        }
        s = advanceSoloWeek({ ...s, offers: [], pendingEvent: null });
      }
    }
    expect(Math.min(kept, owed)).toBeGreaterThan(0);
  });

  it('a resposta ao agente chega ao coach', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      let s = { ...signed('pain', rookie(seed)), coachTrust: 50 };
      for (let week = 0; week < 8; week++) {
        for (const m of s.immersion.phone.messages.filter((x) => x.from === 'AGENTE' && !x.answeredId)) {
          for (const r of m.replies) {
            const trust = by(answerSoloPhone(s, m.id, r.id).receipts![0].rows, 'COACH');
            if (trust) seen.add(`${r.id} ${Math.sign(trust)}`);
          }
        }
        s = { ...advanceSoloWeek({ ...s, offers: [], pendingEvent: null }), coachTrust: 50 };
      }
    }
    expect([...seen].sort()).toEqual(['aparecer -1', 'foco 1']);
  });
});

describe('save de antes desta semana', () => {
  it('abre, mostra a chance, joga e segue sem os campos novos', () => {
    const old = { ...chooseSoloAction(signed('pain'), 'ESTUDO_DEMO'), weekWork: undefined };
    const data = new Map([[SOLO_SAVE_KEY, JSON.stringify(old)]]);
    const s = loadSoloCareer({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) })!;
    expect(s.buys ?? s.duels ?? s.word ?? null).toBeNull();
    // O treino que o save só lembra pelo nome vale uma sessão inteira.
    expect(getSoloChance(s)!.parts.find((p) => p.key === 'ESTUDO')!.points).toBeGreaterThan(2);
    const m = createSoloMatch(s, 'de_mirage')!;
    expect(finishSoloMatch(s, { ...m, finished: true, winner: 'USER', scoreTR: 13, scoreCT: 7 }).history).toHaveLength(1);
    expect(advanceSoloWeek(s).week).toBe(s.week + 1);
  });
});
