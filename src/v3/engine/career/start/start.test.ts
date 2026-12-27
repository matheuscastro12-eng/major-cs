// A história das primeiras semanas: o que abre, o que fecha cada capítulo e o que ela mexe no time.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../../data/realTeams.ts';
import * as F from '../fmCareer.ts';
import { rushDebut } from '../firstMatch.ts';

const born = (id: string) => F.skipFirstDay(F.openFirstDay(F.createFmCareer(id, { seed: `comeco-${id}` })));
const ids = [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank).filter((_, i) => i % 16 === 3).map((c) => c.id);
const begun = (id = ids[2]) => F.openStart(born(id));
const duo = (s: F.FmCareerState) => F.affinityOf(s, ...F.startPair(s)!);
const morale = (s: F.FmCareerState) => F.startPair(s)!.map((p) => p.morale);
const now = (s: F.FmCareerState) => { const c = F.startChapter(s); return c && (c.mark ? `${c.id}:${c.mark.end}` : c.id); };
const night = (s: F.FmCareerState, score: number) => { const { plan } = F.peaceOuting(s)!; return F.syncStart(F.runOuting(F.planOuting(s, plan.what, plan.ids, plan.day), plan, { score } as never)); };

describe('a briga', () => {
  it('nasce nos clubes de todo o ranking, entre dois titulares, e custa o que diz', () => {
    for (const id of ids) {
      const before = born(id), s = F.openStart(before), pair = F.startPair(s)!;
      expect(pair.every((p) => p.isStarter)).toBe(true);
      expect(F.affinityOf(before, ...pair) - duo(s)).toBeCloseTo(8, 0);
      expect(now(s)).toBe('BRIGA');
      expect(F.openStart(s)).toBe(s);
      expect(F.syncStart(s)).toBe(s);
      expect(F.openStart(born(id))).toEqual(s);
    }
  });
  it('não aparece em carreira que já jogou nem em save sem ela', () => {
    const s = born(ids[0]);
    expect(F.startChapter(s)).toBeNull();
    expect(F.syncStart(s)).toBe(s);
    const played = { ...s, season: 2 };
    expect(F.openStart(played)).toBe(played);
  });
  it('a saída faz as pazes, a nota boa rende mais, a conversa rende menos, e nada passa do prometido', () => {
    for (const id of ids) {
      const s = begun(id), offer = F.peaceOuting(s)!;
      expect(offer.plan.ids).toEqual(expect.arrayContaining(F.startPair(s)!.map((p) => p.id)));
      // O jogo já abre com os dois; depois das pazes, a dupla da noite volta a ser escolha.
      expect([...F.gameSetup(s, offer.plan).pair!].sort()).toEqual(F.startPair(s)!.map((p) => p.id).sort());
      expect(F.gameSetup(F.talkItOut(s), offer.plan).pair).toBeUndefined();
      const [low, high] = [night(s, 0.3), night(s, 1)], talk = F.talkItOut(s);
      expect(duo(talk)).toBeGreaterThan(duo(s));
      expect(Math.round(duo(talk))).toBe(F.talkResult(s));
      expect(duo(low)).toBeGreaterThan(duo(talk) - 0.5);
      expect(duo(high)).toBeGreaterThan(duo(low));
      // Gosto que ninguém conhece ainda pode render um pouco mais que a previsão.
      expect(duo(high)).toBeLessThanOrEqual(offer.best + 2);
      expect(morale(talk)).toEqual(morale(s).map((m) => m + 3));
      expect(now(high)).toMatch(/^BRIGA:(SAIDA|DE_NOVO)$/);
      expect(F.startChapter(high)!.mark!.facts.now).toBe(Math.round(duo(high)));
      // As pazes valem uma vez.
      expect(F.syncStart(high)).toBe(high);
      expect(F.talkItOut(high)).toBe(high);
    }
  });
});

describe('os capítulos', () => {
  it('fecham com o que a pessoa fez de verdade, e a carreira chega ao fim da história', () => {
    let s = F.turnPage(night(begun(), 1));
    expect(now(s)).toBe('CHAMADA');
    s = F.syncStart(F.setTrainingBlock(s, 1, F.callBlock('EXECUTAR')));
    expect(now(s)).toBe('CHAMADA:FEITO');
    s = F.turnPage(s);
    expect(now(s)).toBe('ESTREIA');
    s = rushDebut(s).state;
    expect(now(s)).toBe('ESTREIA');
    const seen: string[] = [];
    for (let week = 0; week < 6 && F.startOf(s)!.marks.length < 8; week++) {
      s = F.syncStart(F.advanceCareerWeek(s));
      for (let i = 0; i < 12; i++) {
        const chapter = now(s);
        if (!chapter) break;
        seen.push(chapter);
        if (chapter === 'VIDEO') s = F.analyzeDemo(s, 'PROPRIO');
        else if (chapter === 'PLANO') s = F.startGrowPlan(s, F.pupilOf(s)!.id, 'MIRA');
        else if (chapter === 'TREINO' || chapter === 'BASE') { s = F.skipChapter(s); continue; }
        else { s = F.turnPage(s); continue; }
        s = F.syncStart(s);
      }
    }
    expect(seen[0]).toMatch(/^ESTREIA:(VENCEU|PERDEU)$/);
    expect(seen).toEqual(expect.arrayContaining(['VIDEO', 'VIDEO:FEITO', 'TREINO', 'PLANO', 'PLANO:FEITO', 'BASE']));
    expect(seen.at(-1)).toMatch(/^DUPLA:(UNIDOS|FRIOS)$/);
    expect(now(s)).toBeNull();
  });
  it('quem descobriu sozinho não ouve de novo, e quem joga antes de resolver a briga continua com ela aberta', () => {
    const s = F.syncStart(F.setTrainingBlock(begun(), 1, F.callBlock('EXECUTAR')));
    expect(now(s)).toBe('BRIGA');
    expect(now(F.turnPage(F.talkItOut(s)))).toBe('ESTREIA');
    expect(now(F.syncStart(F.advanceCareerWeek(rushDebut(begun()).state)))).toBe('BRIGA');
  });
  it('a dupla unida entra em campo melhor; a que ninguém juntou, não', () => {
    const close = (s: F.FmCareerState) => {
      const start = F.startOf(s)!, marks = (['CHAMADA', 'ESTREIA', 'VIDEO', 'TREINO', 'PLANO', 'BASE'] as const).map((id) => ({ id, end: 'PULOU' as const, absDay: 0, facts: {}, seen: true as const }));
      return F.syncStart({ ...s, week: 3, depth: { ...s.depth!, start: { ...start, open: null, marks: [...start.marks, ...marks] } } });
    };
    const good = close(F.turnPage(night(begun(), 1))), bad = close(F.skipChapter(begun()));
    expect([now(good), now(bad)]).toEqual(['DUPLA:UNIDOS', 'DUPLA:FRIOS']);
    const pp = (s: F.FmCareerState) => s.depth!.effects.filter((e) => e.arcId === 'comeco').length;
    expect([pp(good), pp(bad)]).toEqual([1, 0]);
  });
  it('dispensar cala tudo, e a comissão resolve a briga', () => {
    const s = begun(), off = F.leaveStart(s);
    expect(now(off)).toBeNull();
    expect(duo(off)).toBeGreaterThan(duo(s));
    expect(F.leaveStart(off)).toBe(off);
  });
  it('se um dos dois sai do clube, a história segue sem a dupla', () => {
    const s = begun(), [a] = F.startPair(s)!;
    const gone = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.id !== a.id) } : c)) };
    expect(now(gone)).toBe('CHAMADA');
  });
});
