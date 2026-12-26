// As curtas da semana: o que clube pequeno faz sai numa peça só, às quintas, e cada nota é verdade no save do dia dela.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { shortParts, shortText } from '../../components/portal/tale.ts';
import { SEASON_CALENDAR } from '../../data/tournaments.ts';
import { getLocale, LOCALES, setLocale } from '../../i18n';
import { advance, pass } from '../career/depth/testKit.ts';
import { firstDayOf } from '../career/diary.ts';
import * as F from '../career/fmCareer.ts';
import type { FmCareerState, MarketMove } from '../career/fmCareer.ts';
import { prizeShare } from '../career/formats.ts';
import { dealtIn, frontPage } from './desk.ts';
import { buildWorldRanking } from './hltvEngine.ts';
import type { HltvArticle } from './hltvEngine.ts';
import { isWatch, noteDown, shortOn, smallClubs } from './shorts.ts';
import type { HltvShort, ShortCode } from './shorts.ts';
import { isStar, ratingOf, versionsOf } from './tale.ts';
import type { TaleWords } from './tale.ts';
import { soloAsStarter, titleOf, unsaid } from './testKit.ts';

const before = getLocale();
beforeAll(() => setLocale('pt-BR'));
afterAll(() => setLocale(before));

const WEEKS = 9;
/** Daqui em diante há peça toda semana. Antes, a temporada ainda não rendeu quatro notas. */
const WARM = 4;
const THURSDAY = 3;
/** Dia a dia, no clube cercado por gente pequena, e duas carreiras que pulam de segunda em segunda. */
const daily: FmCareerState[] = [F.createFmCareer('pain')];
while (F.absWeek(daily.at(-1)!) <= WEEKS) daily.push(pass(daily.at(-1)!));
const RUNS: FmCareerState[][] = [daily, ...['m80', 'galorys'].map((id) => {
  const all = [F.createFmCareer(id)];
  for (let i = 0; i < WEEKS; i++) all.push(advance(all[i]));
  return all;
})];
const digestsOf = (saves: { hltv: FmCareerState['hltv'] }[]) => [...new Map(saves.flatMap((s) => s.hltv.articles.filter((a) => a.shorts).map((a) => [a.id, a] as const))).values()];
const movesOf = (saves: FmCareerState[]) => [...new Map(saves.flatMap((s) => F.getDepth(s).moves.map((m) => [m.id, m] as const))).values()];

describe('a peça da semana', () => {
  it('sai uma por semana, na quinta, da nota mais nova à mais velha, com os nomes para acompanhar no fim', () => {
    for (const saves of RUNS) {
      const digests = digestsOf(saves);
      expect(digests.map((a) => a.week).filter((w) => w >= WARM)).toEqual(Array.from({ length: WEEKS - WARM + 1 }, (_, i) => WARM + i));
      expect(new Set(digests.map((a) => a.week)).size).toBe(digests.length);
      for (const a of digests) {
        const notes = a.shorts!, today = firstDayOf(a.week) + THURSDAY;
        expect([a.day, notes.length >= 4, notes.length <= 20, a.tale!.w.count]).toEqual([THURSDAY, true, true, notes.length]);
        const dated = notes.filter((n) => !isWatch(n)), days = dated.map((n) => n.at!);
        expect(notes.slice(0, dated.length)).toEqual(dated);
        expect(days).toEqual([...days].sort((x, y) => y - x));
        expect(days.filter((d) => d <= today - 7 || d > today)).toEqual([]);
        // De cada jogador, e de cada clube, uma nota só.
        const who = notes.map((n) => n.playerId ?? n.clubIds[0]);
        expect(who.filter((id, i) => who.indexOf(id) !== i)).toEqual([]);
      }
      for (const s of saves) expect(s.hltv.articles.filter((a) => a.shorts).length).toBeLessThanOrEqual(4);
    }
  });

  it('na mesma peça nenhuma nota sai igual a outra, e a mesma frase com outros nomes sai no máximo três vezes', () => {
    for (const a of RUNS.flatMap(digestsOf)) {
      const texts = a.shorts!.map((n) => shortText(a, n));
      expect(texts.filter((x, i) => texts.indexOf(x) !== i)).toEqual([]);
      const forms = a.shorts!.map((n, i, all) => `${n.code} ${(a.tale!.v + all.slice(0, i).filter((x) => x.code === n.code).length) % versionsOf(`news.c.${n.code}`)}`);
      for (const form of forms) expect([titleOf(a), form, forms.filter((x) => x === form).length <= 3]).toEqual([titleOf(a), form, true]);
    }
  });

  it('nunca é a manchete nem ganha foto: na quinta fica na lista da capa', () => {
    for (const s of daily) {
      const { lead, medium, briefs } = frontPage(s.hltv.articles, { absWeek: F.absWeek(s), day: F.getDiary(s).day }, s.userClubId);
      expect([lead!, ...medium].filter((a) => a.shorts)).toEqual([]);
      expect(briefs.filter((a) => a.shorts).length).toBeLessThanOrEqual(1);
      if (F.getDiary(s).day === THURSDAY && s.hltv.articles.some((a) => a.shorts && a.week === s.week)) expect(briefs.some((a) => a.shorts && a.week === s.week)).toBe(true);
    }
  });
});

describe('o que é das curtas não vira matéria', () => {
  it('troca, zebra e salto só entre clubes pequenos ficam fora da capa, a não ser que o nome puxe a história', () => {
    for (const saves of RUNS) for (const [i, s] of saves.entries()) {
      if (!i) continue;
      const last = saves[i - 1], known = new Set(last.hltv.articles.map((a) => a.id));
      const small = [last, s].map((x) => smallClubs(x.clubs, x.userClubId));
      const famous = (a: HltvArticle) => dealtIn(a).some((id) => { const p = F.findPlayer(s, id)?.player; return p && isStar(p); });
      // História que já corria termina onde começou, mesmo que um dos clubes tenha caído no caminho.
      const running = (a: HltvArticle) => last.hltv.articles.some((x) => dealtIn(x).some((id) => dealtIn(a).includes(id)));
      const minor = s.hltv.articles.filter((a) => !known.has(a.id) && ['MERCADO', 'CIRCUITO', 'RANKING'].includes(a.kind) && !(a.fact?.kind === 'PLACAR' && a.fact.trophy)
        && a.clubIds.length > 0 && a.clubIds.every((id) => small.every((x) => x.has(id))) && !famous(a) && !running(a));
      expect([F.absWeek(s), minor.map(titleOf)]).toEqual([F.absWeek(s), []]);
    }
  });

  it('o negócio quieto não tem matéria nenhuma, e a assinatura dele está nas curtas da semana em que saiu', () => {
    let signed = 0;
    for (const saves of RUNS) {
      const digests = digestsOf(saves);
      for (const m of movesOf(saves).filter((x) => x.quiet)) {
        const told = (a: HltvArticle) => a.fact?.kind === 'NEGOCIO' && a.fact.playerId === m.playerId && a.fact.to === m.toClubId && a.week >= m.openedAbsWeek;
        expect([m.playerNick, saves.some((s) => s.hltv.articles.some(told))]).toEqual([m.playerNick, false]);
        const paper = digests.find((a) => a.week === m.dueAbsWeek);
        if (m.status !== 'FECHADO' || !paper) continue;
        signed++;
        expect([m.playerNick, shortOn(paper, m.playerId)?.clubIds[0]]).toEqual([m.playerNick, m.toClubId]);
      }
    }
    expect(signed).toBeGreaterThan(3);
  });

  it('quem é da liga da pessoa nunca é pequeno, nem o clube dela', () => {
    for (const [s] of RUNS) {
      const mine = s.clubs.find((c) => c.id === s.userClubId)!, small = smallClubs(s.clubs, mine.id);
      expect(small.has(mine.id)).toBe(false);
      for (const c of s.clubs) if (small.has(c.id)) expect([c.id, c.vrsRank > 40, c.region !== mine.region || Math.abs(c.vrsRank - mine.vrsRank) > 25]).toEqual([c.id, true, true]);
      expect(small.size).toBeGreaterThan(0);
    }
  });
});

describe('cada nota é verdade no save', () => {
  const on = new Map(daily.map((s) => [F.absDay(s), s]));
  const clubOf = (s: FmCareerState, id: string) => s.clubs.find((c) => c.id === id)!;
  const moveOf = (s: FmCareerState, n: HltvShort, status: MarketMove['status']) => F.getDepth(s).moves.filter((m) => m.playerId === n.playerId && m.status === status).at(-1)!;
  const who = (s: FmCareerState, n: HltvShort) => { const found = F.findPlayer(s, n.playerId!)!; return { ...found, nick: found.player.nick, club: found.club?.name }; };
  const signed = (n: HltvShort, s: FmCareerState): TaleWords => {
    const m = moveOf(s, n, 'FECHADO'), { player, nick, club } = who(s, n);
    return { nick, to: club!, ...(m.fromClubId !== 'free-agent' && { from: m.fromName }), ...(m.priceK > 0 && { priceK: m.priceK }), ...(player.isStarter && { out: m.outNick }) };
  };
  const talks = (n: HltvShort, s: FmCareerState): TaleWords => {
    const m = moveOf(s, n, n.code === 'ESFRIOU' ? 'MELOU' : 'RUMOR'), { nick, club } = who(s, n);
    return { nick, to: clubOf(s, m.toClubId).name, ...(club && { from: club }) };
  };
  const row = (n: HltvShort, s: FmCareerState) => buildWorldRanking(s.hltv, s.clubs, s.userClubId).find((r) => r.clubId === n.clubIds[0])!;
  const moved = (sign: 1 | -1) => (n: HltvShort, s: FmCareerState): TaleWords => { const r = row(n, s); return { club: r.name, rank: r.rank, by: sign * r.move, from: r.previousRank }; };
  const run = (result: 'V' | 'D') => (n: HltvShort, s: FmCareerState): TaleWords => {
    const r = row(n, s), form = [...r.form].reverse(), stop = form.findIndex((f) => f !== result);
    return { club: r.name, rank: r.rank, run: Math.min(5, stop < 0 ? form.length : stop) };
  };
  /** Os últimos cinco jogos, do mais antigo ao mais novo: quatro iguais e o de agora ao contrário. */
  const turned = (form: string) => (n: HltvShort, s: FmCareerState): TaleWords => { const r = row(n, s); expect(r.form.join('')).toBe(form); return { club: r.name, rank: r.rank, run: 4 }; };
  const season = (s: FmCareerState, n: HltvShort) => { const [maps, sum, , , , clutches] = s.hltv.tallies[n.playerId!]; return { maps, clutches, rating: Math.round((sum / maps) * 100) / 100 }; };
  /** O rating da temporada ou, com poucos mapas, o de carreira. */
  const level = (s: FmCareerState, n: HltvShort) => ((s.hltv.tallies[n.playerId!]?.[0] ?? 0) >= 3 ? season(s, n).rating : ratingOf(who(s, n).player));

  /** O que a nota teria de dizer, tirado do save: do dia dela e, para o que o domingo decide, do dia seguinte. */
  const TRUTH: Record<ShortCode, (n: HltvShort, s: FmCareerState, next: FmCareerState) => TaleWords> = {
    TROCA: signed, LIVRE: signed, TROCA_SECA: signed, CONVERSA: talks, CONVERSA_LIVRE: talks, ESFRIOU: talks, SOBE: moved(1), CAI: moved(-1), VENCE: run('V'), PERDE: run('D'),
    TACA: (n, s, next) => {
      const cup = next.honours!.filter((h) => h.championId === n.clubIds[0]).sort((a, b) => b.week - a.week).find((h) => h.name === n.w.event)!;
      const event = SEASON_CALENDAR.flatMap((w) => w.tournaments).find((t) => t.id === cup.tournamentId)!;
      return { club: clubOf(s, cup.championId).name, rival: clubOf(s, cup.runnerUpId).name, rank: clubOf(s, cup.championId).vrsRank, event: cup.name, prizeK: event.prizePoolK * prizeShare([1, 1]) };
    },
    ZEBRA: (n, s) => {
      // A zebra se mede pelo ranking que valia quando a rodada começou.
      const [winner, loser] = n.clubIds.map((id) => clubOf(s, id)), [rank, rivalRank] = n.clubIds.map((id) => s.hltv.weekRanks[id]);
      expect(n.w.score).toMatch(/^(\d+)–(\d+)$/);
      const [a, b] = String(n.w.score).split('–').map(Number);
      expect(a).toBeGreaterThan(b);
      return { club: winner.name, rival: loser.name, rank, rivalRank, gap: rank - rivalRank, score: n.w.score };
    },
    LARGO: (n, s) => {
      const [winner, loser] = n.clubIds.map((id) => clubOf(s, id)), [won, lost] = String(n.w.score).split('–').map(Number);
      expect([won >= 13, lost <= 5, smallClubs(s.clubs, s.userClubId).has(loser.id)]).toEqual([true, true, true]);
      return { club: winner.name, rival: loser.name, rank: s.hltv.weekRanks[winner.id], score: n.w.score, lost };
    },
    VOLTA: turned('DDDDV'), PAROU: turned('VVVVD'),
    PERTO: (n, s) => { const r = row(n, s); return { club: r.name, rank: r.rank, gap: r.rank - 40, top: 40, points: Math.round(clubOf(s, r.clubId).vrsPoints) }; },
    DISPENSA: (n, s) => { const { nick, player, club } = who(s, n); expect(club).toBeUndefined(); return { nick, club: clubOf(s, n.clubIds[0]).name, rating: ratingOf(player) }; },
    NOTA: (n, s) => { const { nick, club } = who(s, n), { rating, maps } = season(s, n); return { nick, club: club!, rating, maps }; },
    JOVEM: (n, s) => { const { nick, club, player } = who(s, n), { rating, maps } = season(s, n); expect([player.age <= 19, !player.ageGuess]).toEqual([true, true]); return { nick, club: club!, age: player.age, rating, maps }; },
    CLUTCHES: (n, s) => { const { nick, club } = who(s, n), { clutches, maps } = season(s, n); return { nick, club: club!, count: clutches, maps }; },
    CONTRATO_MES: (n, s) => { const { nick, club, player } = who(s, n); expect(player.contractMonths).toBe(1); return { nick, club: club!, rating: level(s, n) }; },
    CONTRATO: (n, s) => { const { nick, club, player } = who(s, n); return { nick, club: club!, rating: level(s, n), months: player.contractMonths }; },
  };

  it('todo nome e todo número da nota são os do dia dela', () => {
    const seen = new Set<ShortCode>();
    for (const a of digestsOf(daily)) for (const n of a.shorts!) {
      const at = n.at ?? firstDayOf(a.week) + THURSDAY;
      expect([n.code, a.week, n.w]).toEqual([n.code, a.week, TRUTH[n.code](n, on.get(at)!, on.get(at + 1)!)]);
      seen.add(n.code);
    }
    expect(seen.size).toBeGreaterThan(8);
  });
});

describe('o caderno', () => {
  const { hltv } = F.createFmCareer('pain');
  const about = (code: ShortCode, at: number, clubIds: string[], playerId?: string): HltvShort => ({ code, at, clubIds, ...(playerId && { playerId }), w: {} });

  it('do mesmo jogador ou do mesmo clube fica o fato mais novo', () => {
    const talk = about('CONVERSA', 8, ['a', 'b'], 'x'), upset = about('ZEBRA', 6, ['c', 'd']), done = about('TROCA', 14, ['b', 'a'], 'x'), climb = about('SOBE', 7, ['e']);
    const notes = noteDown(noteDown(noteDown(hltv, [talk]), [upset, about('ZEBRA', 6, ['c', 'e'])]), [done, climb]).shorts!;
    expect(notes).toEqual([upset, done, climb]);
    expect(noteDown(hltv, [])).toBe(hltv);
  });

  it('save de antes das curtas continua, e a primeira peça sai na quinta seguinte', () => {
    const monday = daily.filter((s) => F.getDiary(s).day === 0).at(-2)!;
    const old: FmCareerState = JSON.parse(JSON.stringify(monday));
    delete old.hltv.shorts;
    old.hltv.articles = old.hltv.articles.filter((a) => !a.shorts);
    old.depth!.moves = old.depth!.moves.map((m) => { const was = { ...m }; delete was.quiet; return was; });
    const later = Array.from({ length: 10 }).reduce<FmCareerState>((s) => pass(s), old);
    const digests = digestsOf([later]);
    expect(digests.map((a) => [a.week, a.day])).toEqual([[monday.week, THURSDAY], [monday.week + 1, THURSDAY]].slice(-digests.length));
    expect(digests.length).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(later))).toEqual(later);
  });

  it('na carreira do jogador, que anda por semana, as notas não têm dia', () => {
    const digests = digestsOf(soloAsStarter(20));
    expect(digests.length).toBeGreaterThan(2);
    expect(digests.filter((a) => a.day !== undefined || a.shorts!.some((n) => n.at !== undefined))).toEqual([]);
  });
});

describe('nos dez idiomas', () => {
  const [a] = digestsOf(daily);
  const deal = { nick: 'latto', from: 'Galorys', to: 'Shinden', priceK: 45, out: 'dumau' };
  const place = { club: 'Galorys', rank: 61, by: 7, from: 68, run: 5 };
  const five = { nick: 'latto', club: 'Galorys', rating: 1.21, maps: 14, age: 18, count: 9, months: 2 };
  /** Uma nota de cada tipo, com tudo que as frases dele pedem. */
  const SAMPLE: Record<ShortCode, TaleWords> = {
    TROCA: deal, LIVRE: deal, TROCA_SECA: deal, CONVERSA: deal, CONVERSA_LIVRE: deal, ESFRIOU: deal, DISPENSA: five, SOBE: place, VENCE: place, CAI: place, PERDE: place,
    TACA: { club: 'Galorys', rival: 'Shinden', rank: 61, event: 'CCT Global Finals', prizeK: 90 }, ZEBRA: { club: 'Galorys', rival: 'Shinden', rank: 61, rivalRank: 44, gap: 17, score: '13–9' },
    LARGO: { club: 'Galorys', rival: 'Shinden', rank: 61, score: '13–3', lost: 3 }, VOLTA: { ...place, run: 4 }, PAROU: { ...place, run: 4 }, PERTO: { club: 'Galorys', rank: 45, gap: 5, top: 40, points: 910 },
    JOVEM: five, NOTA: five, CLUTCHES: five, CONTRATO_MES: five, CONTRATO: five,
  };
  const paper = (code: ShortCode, v: number, extra: Partial<HltvShort> = {}): HltvArticle => {
    const w = SAMPLE[code];
    return { ...a, tale: { ...a.tale!, v }, shorts: [{ code, clubIds: ['galorys'], ...('nick' in w && { playerId: 'x' }), w, ...extra }] };
  };

  it.each(LOCALES.map((l) => l.code))('%s: toda frase sai inteira e diz de quem fala', async (code) => {
    await setLocale(code);
    for (const kind of Object.keys(SAMPLE) as ShortCode[]) {
      const n = versionsOf(`news.c.${kind}`);
      expect([kind, n >= 2]).toEqual([kind, true]);
      const said = new Set<string>();
      for (let v = 0; v < n; v++) for (const extra of [{}, ...(kind === 'TROCA' || kind === 'LIVRE' ? [{ plus: 'perdeVaga' as const }, { plus: 'inverso' as const }] : [])]) {
        const x = paper(kind, v, extra), [note] = x.shorts!, parts = shortParts(x, note);
        expect([kind, v, parts.length, parts[1]]).toEqual([kind, v, 3, String(note.w[note.playerId ? 'nick' : 'club'])]);
        expect([kind, v, unsaid([x], code)]).toEqual([kind, v, []]);
        said.add(parts.join(''));
      }
      expect([kind, said.size >= n]).toEqual([kind, true]);
    }
    await setLocale('pt-BR');
  });
});
