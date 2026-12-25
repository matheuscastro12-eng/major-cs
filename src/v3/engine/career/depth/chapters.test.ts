// Uma troca do circuito em capítulos e a nossa conversa que sai na imprensa: o portal conta o que o save tem, na ordem em que aconteceu.
import { beforeAll, describe, expect, it } from 'vitest';
import { linesOf, titleOf } from '../../hltv/testKit.ts';
import { setLocale } from '../../../i18n';
import { ageText } from '../../../data/realTeams.ts';
import { absOf, chaptersOf, frontPage } from '../../hltv/desk.ts';
import type { HltvArticle } from '../../hltv/hltvEngine.ts';
import type { RealClub } from '../../../data/realTeams.ts';
import { absDay, firstDayOf } from '../diary.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState, MarketMove, NegotiationTable } from '../fmCareer.ts';
import { ratingOf } from '../news.ts';
import { rungOf, weekOfYear } from '../shared.ts';
import { advance, atDesk, career, expectHealthy, pass, patch, quiet, rich } from './testKit.ts';
import { advanceRumors } from './transfers.ts';
import type { ClubTerms } from './types.ts';

beforeAll(() => setLocale('pt-BR'));

const RANK = { BOATO: 0, APURACAO: 1, OFICIAL: 2 };
const COLD = ['SEM_CAIXA', 'SEM_SUBSTITUTO', 'FICA', 'SEM_TROCA'];
const isDeal = (a: HltvArticle) => a.fact?.kind === 'NEGOCIO';
const clubOf = (s: FmCareerState, id: string) => s.clubs.find((c) => c.id === id);
const dayOf = (a: HltvArticle) => firstDayOf(absOf(a)) + a.day!;
const pairOf = (a: HltvArticle) => (a.fact?.kind === 'NEGOCIO' ? `${a.fact.playerId}>${a.fact.to}` : '');

/** Uma cópia sem estes campos, como o save de antes deles. */
const without = <T extends object>(value: T, ...keys: string[]): T => Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k))) as T;

/** O que o save diz de um negócio, com o nome que a notícia usa. */
function truth(s: FmCareerState, m: MarketMove): Record<string, unknown> {
  const player = F.findPlayer(s, m.playerId)?.player;
  const [buyer, seller] = [clubOf(s, m.toClubId), clubOf(s, m.fromClubId)];
  const cover = seller?.players.filter((p) => !p.isStarter).sort((a, b) => b.overall - a.overall)[0];
  return {
    nick: m.playerNick, to: m.toName, from: m.fromName, out: m.outNick, priceK: m.priceK, week: weekOfYear(m.dueAbsWeek),
    ...(player && { age: ageText(player), rating: ratingOf(player), months: player.contractMonths, since: F.shelfOf(s, player)?.since }),
    ...(buyer && { toRank: buyer.vrsRank, pct: Math.round((m.priceK / buyer.balanceK) * 100) }), ...(seller && { fromRank: seller.vrsRank }), ...(cover && { cover: cover.nick, coverRating: ratingOf(cover) }),
  };
}

describe('o negócio dos outros em capítulos', () => {
  // Dez semanas, um dia por vez, sem o usuário tocar no mercado, num clube cercado por gente que a imprensa segue.
  const days: FmCareerState[] = [quiet(career('astralis'))];
  while (F.absWeek(days.at(-1)!) < 11) days.push(pass(days.at(-1)!));
  /** Cada notícia de mercado, com o save de antes e o de depois do dia em que saiu. */
  const told = days.slice(1).flatMap((after, i) => {
    const known = new Set(days[i].hltv.articles.map((a) => a.id));
    return after.hltv.articles.filter((a) => isDeal(a) && !known.has(a.id)).reverse().map((a) => ({ a, before: days[i], after }));
  });
  const moveOf = (a: HltvArticle, s: FmCareerState) => F.getDepth(s).moves.find((m) => `${m.playerId}>${m.toClubId}` === pairOf(a))!;
  const stories = [...new Set(told.map(({ a }) => pairOf(a)))].map((pair) => told.flatMap(({ a }) => (pairOf(a) === pair ? [a] : [])));

  it('o boato cresce ou esfria, e só fecha em oficial: a certeza nunca volta atrás', () => {
    expect(stories.length).toBeGreaterThan(8);
    for (const list of stories) {
      const trust = list.map((a) => RANK[a.trust!]);
      expect([list[0].tale!.w.nick, trust]).toEqual([list[0].tale!.w.nick, [...trust].sort()]);
      const dates = list.map(dayOf);
      expect(dates).toEqual([...dates].sort((a, b) => a - b));
      // Depois do "não saiu" ninguém anuncia a contratação.
      const cold = list.findIndex((a) => COLD.includes(a.tale!.code));
      expect([list[0].tale!.w.nick, cold < 0 || cold === list.length - 1]).toEqual([list[0].tale!.w.nick, true]);
    }
    const full = stories.filter((list) => list.length >= 3 && list.at(-1)!.trust === 'OFICIAL');
    expect(full.length).toBeGreaterThan(2);
    for (const list of full) expect(list.map((a) => a.trust).filter((x, i, all) => all.indexOf(x) === i)).toEqual(['BOATO', 'APURACAO', 'OFICIAL']);
  });

  it('todo nome e todo número da notícia está no save do dia em que ela saiu', () => {
    for (const { a, before, after } of told) {
      const m = moveOf(a, after);
      const [was, is] = [truth(before, moveOf(a, before) ?? m), truth(after, m)];
      for (const [k, v] of Object.entries(a.tale!.w)) if (!['event', 'debut', 'club'].includes(k)) expect([a.tale!.code, k, v === was[k] || v === is[k] ? v : [was[k], is[k]]]).toEqual([a.tale!.code, k, v]);
      expect(linesOf(a).join(' ')).toMatch(/\d/);
    }
  });

  it('só para o que tem motivo: caixa curto, vaga sem reserva, alguém que não quer descer. Sem motivo, sempre anda', () => {
    const world = quiet(career('mibr'));
    const byRank = world.clubs.filter((c) => c.id !== world.userClubId).sort((a, b) => a.vrsRank - b.vrsRank);
    const [high, low] = [byRank[12], byRank.find((c) => rungOf(c.vrsRank) - rungOf(byRank[12].vrsRank) >= 8)!];
    /** Quarenta sorteios do mesmo negócio: o número dele muda, o mundo não. */
    const outcomes = (seller: RealClub, buyer: RealClub, change: Partial<MarketMove> = {}, cover = 0) => {
      const target = seller.players.find((p) => p.isStarter)!;
      const out = buyer.players.find((p) => p.isStarter && p.role === target.role) ?? buyer.players[0];
      const bench = { ...target, id: 'reserva', nick: 'reserva', isStarter: false, overall: target.overall - cover };
      const clubs = world.clubs.map((c) => (c.id === buyer.id ? { ...c, balanceK: 10000 } : c.id === seller.id ? { ...c, players: [...c.players.filter((p) => p.isStarter), bench] } : c));
      return Array.from({ length: 40 }, (_, i) => {
        const move: MarketMove = {
          id: `mov-t${i}`, playerId: target.id, playerNick: target.nick, fromClubId: seller.id, fromName: seller.name, toClubId: buyer.id, toName: buyer.name, priceK: 1000, outId: out.id, outNick: out.nick,
          back: false, reason: 'REFORCO', openedAbsWeek: 1, dueAbsWeek: 2, status: 'RUMOR', told: 1, ...change,
        };
        const s = advanceRumors(patch({ ...world, clubs }, { moves: [move] }), firstDayOf(2) - 1);
        return { move: F.getDepth(s).moves[0], a: s.hltv.articles[0] };
      });
    };
    const share = (list: ReturnType<typeof outcomes>, code: string) => list.filter(({ move, a }) => move.status === 'MELOU' && a.tale!.code === code && a.trust === 'APURACAO').length / list.length;
    const goes = (list: ReturnType<typeof outcomes>) => list.every(({ move, a }) => move.status === 'RUMOR' && move.firm && a.tale!.code === 'ACERTO');
    expect(goes(outcomes(low, high))).toBe(true);
    // Um em cada dois para no motivo; quem perdeu a vaga recusa a troca um pouco menos.
    for (const [list, code, chance] of [
      [outcomes(low, high, { priceK: 5000 }), 'SEM_CAIXA', 0.5], [outcomes(low, high, {}, 9), 'SEM_SUBSTITUTO', 0.5], [outcomes(high, low), 'FICA', 0.5], [outcomes(low, high, { back: true }, 9), 'SEM_TROCA', 0.3],
    ] as const) expect([code, Math.abs(share(list, code) - chance) < 0.2]).toEqual([code, true]);
    // Quem o clube já deixou de lado, ou vende para pagar conta, não segura ninguém.
    expect(goes(outcomes(high, low, { reason: 'FORA_DOS_PLANOS' }, 9))).toBe(true);
    expect(goes(outcomes(high, low, { reason: 'CRISE' }))).toBe(true);
    const [{ a }] = outcomes(low, high, { priceK: 5000 }).filter(({ move }) => move.cold);
    expect(linesOf(a).join(' ')).toContain('50%');
  });

  it('cada matéria aponta os capítulos vizinhos, e a capa conta só o mais novo', () => {
    const { hltv } = days.at(-1)!;
    const [now] = hltv.articles.filter((a) => isDeal(a) && chaptersOf(hltv.articles, a).before.length > 1);
    const { before, after } = chaptersOf(hltv.articles, now);
    for (const old of before) expect([pairOf(old).split('>')[0], chaptersOf(hltv.articles, old).after.at(-1 - before.indexOf(old))]).toEqual([pairOf(now).split('>')[0], now]);
    expect(after.every((a) => dayOf(a) >= dayOf(now))).toBe(true);
    for (const s of days) {
      const { lead, medium, briefs } = frontPage(s.hltv.articles, F.absWeek(s), s.userClubId);
      for (const a of [lead!, ...medium, ...briefs]) expect([titleOf(a), chaptersOf(s.hltv.articles, a).after]).toEqual([titleOf(a), []]);
    }
  });

  it('quem passa dia a dia e quem pula para segunda leem os mesmos capítulos, uma vez cada', () => {
    const monday = days.find((s) => F.getDiary(s).day === 0 && F.getDepth(s).moves.filter((m) => m.told === 0).length > 1)!;
    const at = absDay(monday);
    const daily = [0, 1, 2, 3, 4, 5, 6].reduce((s, d) => advanceRumors(s, at + d), monday);
    const jump = advanceRumors(monday, at + 6);
    expect(jump.hltv.articles.length).toBeGreaterThan(monday.hltv.articles.length + 1);
    expect([daily.hltv.articles, F.getDepth(daily).moves]).toEqual([jump.hltv.articles, F.getDepth(jump).moves]);
    expect(advanceRumors(jump, at + 6)).toBe(jump);
  });

  it('save de antes dos capítulos abre: o rumor que já tinha saído fecha, e a matéria escrita continua como estava', () => {
    const now = days.find((s) => F.activeRumors(s).filter((m) => m.told).length > 1)!;
    const old: FmCareerState = JSON.parse(JSON.stringify(patch(now, { moves: F.getDepth(now).moves.map((m) => without(m, 'told', 'firm', 'cold')) })));
    old.hltv.articles = old.hltv.articles.map((a) => (a.tale ? { ...without(a, 'tale', 'trust', 'day'), headline: `Rumor: ${a.tale.w.nick} na mira de ${a.tale.w.to}`, lead: 'Conversa inicial.', paragraphs: [] } : a));
    const rumor = old.hltv.articles.find((a) => a.fact?.kind === 'NEGOCIO' && a.fact.rumor)!;
    expect(linesOf(rumor)).toEqual([rumor.headline, 'Conversa inicial.']);
    const later = advance(F.hydrateDepth(old), 3);
    expectHealthy(later);
    const ids = F.activeRumors(old).map((m) => m.id);
    expect(F.getDepth(later).moves.filter((m) => ids.includes(m.id)).map((m) => m.status)).not.toContain('RUMOR');
    expect(later.hltv.articles.find((a) => a.id === rumor.id)).toEqual(rumor);
  });
});

describe('a nossa conversa sai na imprensa', () => {
  const top = (s: FmCareerState): NegotiationTable => F.getDepth(s).tables[0];
  const base = quiet(rich(atDesk(F.createFmCareer('mibr')), 60000));
  const others = base.clubs.filter((c) => c.id !== base.userClubId).flatMap((c) => c.players);
  const open = [...others, ...base.freeAgents].map((p) => F.openTable(base, p.id)).filter((x) => x !== base);
  /** Dinheiro à vista que dá esta parte do limite deles. */
  const offer = (s: FmCareerState, share: number): FmCareerState => {
    const t = top(s);
    const terms = F.baseTerms(t);
    if (!('cashK' in terms)) return F.sendTerms(s, t.id, { ...terms, salaryK: Math.round(t.limitK * share * 2) / 2 });
    const rest = F.packageK(s, F.getTableView(s, t.id)!.player, { ...terms, cashK: 0 } as ClubTerms, t.temper);
    return F.sendTerms(s, t.id, { ...terms, cashK: Math.max(0, Math.round(t.limitK * share - rest)) });
  };
  const newest = (s: FmCareerState) => s.hltv.articles[0];
  /** Uma resposta deles em cada mesa: antes, o risco que a tela mostrava; depois, o que aconteceu. */
  const replies = [
    ...open.map((x) => ({ x, y: offer(x, 0.85) })),
    // Com o clube de acordo, a conversa é com o jogador.
    ...open.flatMap((x) => { const agreed = F.acceptCounter(offer(x, 0.93), top(x).id); return top(agreed).stage === 'JOGADOR' && top(agreed).kind === 'COMPRA' ? [{ x: agreed, y: offer(agreed, 0.85) }] : []; }),
  ].filter(({ x, y }) => x !== y && top(y).status === 'ABERTA').map(({ x, y }) => ({ x, y, risk: F.leakRisk(x, top(x)) }));
  const leaks = replies.filter(({ x, y }) => !top(x).leak && top(y).leak);
  /** As mesmas conversas sem outro clube com dinheiro e com o titular já no meio de outra história: sobra o preço. */
  const alone = leaks.map(({ x, risk }) => {
    const asked = risk!.out && [{ id: 'antes', kind: 'SAIDA' as const, playerId: risk!.out.id, openedAbsWeek: F.absWeek(x), scene: null, dueAbsWeek: F.absWeek(x), path: [], status: 'FIM' as const, facts: {} }];
    const poor = patch({ ...x, clubs: x.clubs.map((c) => (c.id === x.userClubId ? c : { ...c, balanceK: 0 })) }, asked ? { arcs: asked } : {});
    return { x: poor, y: offer(poor, 0.85), risk: F.leakRisk(poor, top(poor)) };
  });

  it('vaza na chance que a mesa mostra, e só quando o nome é notícia', () => {
    const watched = replies.filter((r) => r.risk);
    expect(watched.length).toBeGreaterThan(80);
    const shown = watched.reduce((n, r) => n + r.risk!.chance, 0) / watched.length;
    expect(Math.abs(leaks.length / watched.length - shown)).toBeLessThan(0.08);
    for (const { x, y } of replies.filter((r) => !r.risk)) expect([top(y).leak, newest(y).id]).toEqual([top(x).leak, newest(x).id]);
  });

  it('acontece o que a mesa avisou, e a notícia traz o clube, o preço e o que mudou', () => {
    const seen = new Set<string>();
    for (const { x, y, risk } of [...leaks, ...alone]) {
      const t = top(y);
      const a = newest(y);
      const { effect, buyer, out } = risk!;
      seen.add(effect);
      expect([t.playerNick, t.leak]).toEqual([t.playerNick, { day: absDay(x), effect }]);
      expect(a).toMatchObject({ kind: 'MERCADO', trust: 'APURACAO', weight: 3, fact: { playerId: t.playerId, to: y.userClubId }, tale: { w: { nick: t.playerNick, to: F.getUserClub(y).name } } });
      if (t.kind === 'COMPRA') expect(a.tale!.w.from).toBe(t.clubName);
      expect(F.getDiary(y).log.some((n) => n.code === 'TALK_LEAKED' && n.refId === t.playerId)).toBe(true);
      if (effect === 'RIVAL') {
        const [move] = F.getDepth(y).moves;
        expect([move.playerId, move.toClubId, move.firm, t.rivalMoveId]).toEqual([t.playerId, buyer!.id, true, move.id]);
        expect(a.tale!.w).toMatchObject({ rival: buyer!.name, rivalK: move.priceK });
        expect(t.limitK).toBeGreaterThan(move.priceK);
      } else if (effect === 'PRECO') {
        expect(t.limitK / top(x).limitK).toBeGreaterThan(1.049);
        expect(t.turns.at(-1)!.code).toBe('VAZOU');
      } else {
        expect(F.getDepth(y).arcs[0]).toMatchObject({ kind: 'SAIDA', playerId: out!.id, facts: { v: 'NOTICIA', target: t.playerNick } });
        expect([t.limitK, a.tale!.w.out]).toEqual([top(x).limitK, out!.nick]);
      }
      // Sai uma vez só.
      expect(F.leakRisk(y, t)).toBeNull();
    }
    expect([...seen].sort()).toEqual(['PRECO', 'RIVAL', 'VESTIARIO']);
    expect(alone.every(({ risk }) => risk!.effect === 'PRECO')).toBe(true);
  });

  it('a noite com a conversa aberta também conta', () => {
    const watched = replies.filter((r) => r.risk && !top(r.y).leak && top(r.y).stage === 'CLUBE').slice(0, 24);
    const nights = watched.map(({ y }) => ({ risk: F.leakRisk(y, top(y))!, next: pass(y) }));
    const out = nights.filter(({ next }) => top(next).leak);
    expect(out.length).toBeGreaterThan(1);
    expect(out.length).toBeLessThan(watched.length * 0.6);
    for (const { risk, next } of out) expect(top(next).leak!.effect).toBe(risk.effect);
  });

  it('o que saiu na imprensa e não deu em nada ganha um fim; o que ficou entre nós, não', () => {
    const left = (r: (typeof replies)[number]) => { const s = F.leaveTable(r.y, top(r.y).id); return { s, t: top(s), a: newest(s) }; };
    const ended = leaks.map((r) => ({ r, ...left(r) })).filter(({ t }) => t.status !== 'LIGAM');
    expect(ended.length).toBeGreaterThan(3);
    for (const { r, a, t } of ended) {
      expect(a).toMatchObject({ trust: 'OFICIAL', tale: { code: 'SEM_ACORDO', w: { nick: t.playerNick } } });
      expect(chaptersOf([a, ...r.y.hltv.articles], a).before[0]).toBe(newest(r.y));
    }
    for (const r of replies.filter((x) => !top(x.y).leak).slice(0, 20)) expect(left(r).a.id).toBe(newest(r.y).id);
  });

  it('save no meio da conversa vazada abre igual e segue até o fim', () => {
    for (const { y } of leaks.slice(0, 4)) {
      const loaded = F.hydrateDepth(JSON.parse(JSON.stringify(y)) as FmCareerState);
      expect(loaded).toEqual(y);
      expect(['ESFRIOU', 'PERDIDA']).toContain(F.findTable(advance(loaded, 2), top(y).id)!.status);
    }
  });
});
