import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { career, pass } from '../depth/testKit.ts';
import { sendPreMatchPress } from '../depth/press.ts';
import { getEntryEventsForWeek } from '../../../data/tournaments.ts';
import type { NetTone, PhoneCall, PhoneStory } from './types.ts';
import type { ScriptId } from './scripts.ts';
import { choicesAfter, fxOf, SCRIPTS } from './scripts.ts';
import { carryStory, commentSide, MAX_RINGS, OPEN_DAYS, openThread, sideOf, tellPhone } from './phone.ts';

const plain = (s: FmCareerState): FmCareerState => { const phone = { ...s.immersion.phone }; delete phone.story; return { ...s, immersion: { ...s.immersion, phone } }; };
const withStory = (s: FmCareerState, change: Partial<PhoneStory>): FmCareerState =>
  ({ ...s, immersion: { ...s.immersion, phone: { ...s.immersion.phone, story: { ...F.storyOf(s), ...change } } } });
/** Alguém na linha, hoje. */
const ringing = (script: ScriptId, more: Partial<PhoneCall> = {}, s = career()): FmCareerState =>
  withStory(s, { nextId: 2, calls: [{ id: 1, script, who: SCRIPTS[script][0], name: 'Teste', v: 0, facts: {}, day: F.absDay(s), status: 'TOCANDO', path: [], moved: [], ...more }] });
const call = (s: FmCareerState, id = 1) => F.findCall(s, id)!;
const tomorrow = (s: FmCareerState): FmCareerState => { const diary = F.getDiary(s); return { ...s, diary: { ...diary, day: (diary.day + 1) as typeof diary.day } }; };
/** Uma postagem com comentário de hater que aceita resposta. */
const thread = (s: FmCareerState = career(), by = 0, k = 'c.LOSS_H', post = s.immersion.phone.posts[0].id): FmCareerState =>
  withStory(s, { threads: [{ post, day: F.absDay(s), facts: {}, comments: [{ k, i: 0, by, o: [0, 1, 2] }] }] });
const postOf = (s: FmCareerState) => s.immersion.phone.posts[0].id;
/** A mesma resposta em carreiras de sementes diferentes, até dar o resultado pedido. */
const until = (tone: NetTone, got: 'BEM' | 'MAL' | 'PRINT'): FmCareerState => {
  for (let i = 0; i < 80; i++) {
    const s = F.replyNet(thread({ ...career(), matchSalt: `s${i}` }), postOf(career()), 0, tone);
    if (F.storyOf(s).threads[0].comments[0].got === got) return s;
  }
  throw new Error(`nunca saiu ${got}`);
};

describe('ligações', () => {
  it('cada roteiro mostra o efeito antes, aplica o mesmo depois e abre o ramo da escolha', () => {
    for (const script of Object.keys(SCRIPTS) as ScriptId[]) {
      const start = F.answerCall(ringing(script), 1);
      expect(call(start).status).toBe('ABERTA');
      const first = F.callChoices(start, 1);
      expect(first.map((c) => c.choice).sort(), script).toEqual([0, 1, 2]);
      for (const c of first) {
        expect(Object.keys(fxOf(script, c.choice)).length, script).toBeGreaterThan(0);
        const after = F.replyCall(start, 1, c.choice);
        expect(call(after).moved, `${script} ${c.choice}`).toEqual([c.fx]);
        expect(F.callChoices(after, 1).map((x) => x.choice).sort()).toEqual(choicesAfter(script, [c.choice]));
        for (const d of F.callChoices(after, 1)) expect(call(F.replyCall(after, 1, d.choice)).status).toBe('FEITA');
      }
    }
  });

  it('a primeira resposta muda o que se pode dizer depois', () => {
    expect(choicesAfter('pres_queda', [0])).toEqual([3, 4]);
    expect(choicesAfter('pres_queda', [1])).toEqual([5, 6]);
    expect(choicesAfter('pres_queda', [2])).toEqual([]);
    const s = F.replyCall(F.answerCall(ringing('pres_queda'), 1), 1, 0);
    // Fala de outro ramo não vale, nem a mesma duas vezes.
    expect(F.replyCall(s, 1, 5)).toBe(s);
    expect(F.replyCall(s, 1, 0)).toBe(s);
  });

  it('recusar custa o que a tela disse e vira mensagem, que ainda aceita resposta', () => {
    const s = ringing('pres_seca', { facts: { n: 3 } });
    const cost = F.missCost(s, call(s));
    expect(cost).toEqual({ board: -2 });
    const no = F.declineCall(s, 1);
    expect(no.board.confidence).toBe(s.board.confidence - 2);
    expect([call(no).status, call(no).cost]).toEqual(['ESCRITA', cost]);
    expect(F.callChoices(no, 1)).toHaveLength(3);
    expect(F.risingNow(no)).toBeNull();
  });

  it('ligação que ficou tocando custa no dia seguinte e insiste ou escreve; mensagem vence sem travar', () => {
    const ends = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const s = ringing('torc_calma', {}, { ...career(), matchSalt: `p${i}` });
      const next = tellPhone(tomorrow(s), false);
      expect(next.hltv.fanSupport).toBeLessThan(s.hltv.fanSupport);
      ends.add(call(next).status);
    }
    expect([...ends].sort()).toEqual(['ESCRITA', 'PERDIDA']);
    const old = ringing('torc_calma', { status: 'ESCRITA', day: F.absDay(career()) - OPEN_DAYS });
    const gone = tellPhone(old, false);
    expect(call(gone).status).toBe('VENCIDA');
    expect(gone.board).toEqual(old.board);
    expect(F.waitingCalls(gone)).toEqual([]);
  });

  it('história em cadeia: a escolha decide a segunda ligação', () => {
    const go = (choice: number) => F.storyOf(F.replyCall(F.answerCall(ringing('lan'), 1), 1, choice)).arc;
    expect([go(0)?.branch, go(1)?.branch, go(2)]).toEqual(['a', 'b', undefined]);
    const s = F.replyCall(F.answerCall(ringing('lan'), 1), 1, 1);
    const { arc } = F.storyOf(s);
    const due = tellPhone(withStory(s, { arc: { ...arc!, due: F.absDay(s) + 1 } }), true);
    // Ainda não é o dia.
    expect(F.storyOf(due).calls.some((c) => c.script === 'lan_b')).toBe(false);
    const later = tellPhone(tomorrow(withStory(s, { arc: { ...arc!, due: F.absDay(s) + 1 }, rings: { week: 0, n: 0, day: -1 } })), true);
    expect([F.storyOf(later).calls[0].script, F.storyOf(later).arc?.due]).toEqual(['lan_b', -1]);
  });
});

describe('rede', () => {
  it('as três respostas mostram efeito, e só o xingamento arrisca print', () => {
    const s = thread();
    const choices = F.netChoices(s, postOf(s), 0)!;
    expect(choices.map((c) => c.tone)).toEqual(['PAZ', 'IRONIA', 'XINGA']);
    expect(choices.map((c) => c.riskPct > 0)).toEqual([false, false, true]);
    for (const c of choices) expect(Object.keys(c.fx).length).toBeGreaterThan(0);
  });

  it('responde uma vez só; ignorar não custa nada', () => {
    const s = thread();
    const once = F.replyNet(s, postOf(s), 0, 'PAZ');
    expect(F.netChoices(once, postOf(s), 0)).toBeNull();
    expect(F.replyNet(once, postOf(s), 0, 'XINGA')).toBe(once);
    const later = withStory(s, { threads: [{ ...F.storyOf(s).threads[0], day: F.absDay(s) - OPEN_DAYS }] });
    expect(F.openComments(later)).toBe(0);
    const quiet = tellPhone(later, false);
    expect([quiet.board, quiet.hltv, quiet.immersion.phone.hype]).toEqual([later.board, later.hltv, later.immersion.phone.hype]);
  });

  it('print de xingamento vira manchete, nota da diretoria e a primeira pergunta da coletiva', () => {
    const s = until('XINGA', 'PRINT');
    expect(s.hltv.articles[0].headline).toContain('@zeca_do_smoke');
    expect(s.boardroom.notes?.[0]).toMatchObject({ kind: 'CELULAR', delta: -2 });
    expect(F.storyOf(s).threads[0].pile).toHaveLength(2);
    const cup = Array.from({ length: 26 }, (_, i) => getEntryEventsForWeek(s, i + 1)[0]).find(Boolean)!;
    const press = sendPreMatchPress(s, cup, s.clubs.find((c) => c.id !== s.userClubId)!);
    expect(JSON.stringify(press.inbox[0])).toContain('print da sua resposta a @zeca_do_smoke');
    // Pergunta uma vez.
    expect(F.storyOf(press).print?.asked).toBe(true);
  });

  it('comentário nunca nasce com data adiantada, nem na virada da semana', () => {
    let s = career();
    for (let i = 0; i < 42; i++) {
      s = pass(s);
      for (const t of F.storyOf(s).threads) expect(t.day).toBeLessThanOrEqual(F.absDay(s));
    }
    expect(F.storyOf(s).threads.length).toBeGreaterThan(0);
  });

  it('manchete tem teto por temporada', () => {
    const s = until('XINGA', 'PRINT');
    const tired = withStory({ ...career(), matchSalt: s.matchSalt }, { ...F.storyOf(thread()), used: { ...F.storyOf(s).used, prints: 2, rude: 0 } });
    const again = F.replyNet(tired, postOf(tired), 0, 'XINGA');
    expect(F.storyOf(again).used.prints).toBe(3);
    expect(again.hltv.articles.length).toBe(tired.hltv.articles.length);
  });

  it('a conta lembra: hater bem respondido vira fã, fã xingado vira hater', () => {
    const at = (by: number, mood: number) => sideOf({ ...F.storyOf(career()), people: { [by]: { mood, n: 2 } } }, by);
    expect([at(0, 1), at(0, 2), at(6, -1), at(6, -2)]).toEqual(['H', 'F', 'F', 'H']);
    expect(F.storyOf(until('PAZ', 'BEM')).people[0]).toEqual({ mood: 1, n: 1 });
    const fan = F.replyNet(thread(career(), 6, 'c.WIN_F'), postOf(career()), 0, 'XINGA');
    expect(F.storyOf(fan).people[6].mood).toBe(-2);
    // Quem virou aparece dizendo que virou.
    const said = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const s = withStory({ ...career(), matchSalt: `m${i}` }, { people: { 6: { mood: -3, n: 2 }, 0: { mood: 3, n: 2 } } });
      for (const c of F.storyOf(openThread(s, 'LOSS', { rival: 'X', score: '0–1' })).threads[0].comments) if (c.by === 6 || c.by === 0) said.add(`${c.by}${c.k}${commentSide(c)}`);
    }
    expect([...said]).toContain('6m.hateH');
    expect([...said]).toContain('0m.fanF');
  });
});

describe('o celular no calendário', () => {
  const run = (id: string, salt: string, days: number, each: (s: FmCareerState) => FmCareerState = (s) => s) => {
    let s: FmCareerState = { ...plain(career(id)), matchSalt: salt };
    const risen: [week: number, day: number][] = [];
    for (let i = 0; i < days; i++) {
      s = each(pass(s));
      if (F.risingNow(s)) risen.push([F.absWeek(s), F.absDay(s)]);
    }
    return { s, risen };
  };
  const reload = (s: FmCareerState) => F.migrateFmCareer(JSON.parse(JSON.stringify(s)));
  const base = run('furia', 'a', 98);

  it('o mesmo save conta a mesma história, com ou sem recarga', () => {
    expect(run('furia', 'a', 98, reload).s).toEqual(base.s);
  });

  it('semente diferente, história diferente', () => {
    const told = (s: FmCareerState) => F.storyOf(s).calls.map((c) => c.script).join();
    expect(told(run('furia', 'b', 98).s)).not.toBe(told(base.s));
  });

  it('sobe no máximo uma vez por dia e três por semana', () => {
    expect(base.risen.length).toBeGreaterThan(5);
    expect(new Set(base.risen.map(([, day]) => day)).size).toBe(base.risen.length);
    const weeks = base.risen.map(([w]) => w);
    expect(Math.max(...weeks.map((w) => weeks.filter((x) => x === w).length))).toBeLessThanOrEqual(MAX_RINGS);
  });

  it('com o dia ocupado, nada toca', () => {
    for (let i = 0; i < 20; i++) expect(F.risingNow(tellPhone({ ...career(), matchSalt: `d${i}` }, false))).toBeNull();
  });

  it('não perturbe: nada sobe, e tudo chega por escrito', () => {
    const { s, risen } = run('furia', 'a', 98, (x) => (F.storyOf(x).quiet ? x : F.setQuiet(x, true)));
    expect(risen.slice(1)).toEqual([]);
    expect(F.storyOf(s).calls.length).toBeGreaterThan(3);
    expect(F.storyOf(s).calls.some((c) => c.status === 'TOCANDO')).toBe(false);
  });

  it('save antigo, sem a história, abre igual e segue daqui para frente', () => {
    const old = plain(career());
    expect(reload(old).immersion.phone.story).toBeUndefined();
    expect([F.waitingCalls(old), F.openComments(old), F.risingNow(old)]).toEqual([[], 0, null]);
    expect(F.storyOf(pass(pass(old))).nextId).toBeGreaterThanOrEqual(1);
  });

  it('o histórico tem teto e guarda posições, nunca frases', () => {
    const { calls, threads } = F.storyOf(base.s);
    expect(calls.length).toBeLessThanOrEqual(24);
    expect(threads.length).toBeLessThanOrEqual(12);
    expect(JSON.stringify(base.s.immersion.phone.story).length).toBeLessThan(16_000);
  });

  it('clube novo leva a conta das frases, não as conversas', () => {
    const next = carryStory(base.s, plain(career('pain')));
    expect(F.storyOf(next).calls).toEqual([]);
    expect(F.storyOf(next).seen).toEqual(F.storyOf(base.s).seen);
  });
});
