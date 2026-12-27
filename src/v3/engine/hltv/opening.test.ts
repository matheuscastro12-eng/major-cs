// A primeira edição do portal: o que aconteceu de verdade até 24/12/2026, contado com os números de cada carreira.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewWorld } from '../../components/portal/worlds.ts';
import { MARKET_NOW } from '../../data/marketNow.ts';
import type { BenchedPlayer, BenchReason } from '../../data/marketNow.ts';
import { FREE_AGENTS, REAL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { WORLD_NEWS, WORLD_RUMORS } from '../../data/worldNews.ts';
import { getLocale, LOCALES, setLocale } from '../../i18n';
import { advance, quiet } from '../career/depth/testKit.ts';
import { priceRange } from '../career/depth/table.ts';
import * as F from '../career/fmCareer.ts';
import type { FmCareerState } from '../career/fmCareer.ts';
import { getFmDesk } from '../career/pressDesk.ts';
import { startersOf } from '../career/shared.ts';
import { getSoloPressClubs } from '../solo/pressDesk.ts';
import { createSoloCareer } from '../solo/soloCareer.ts';
import { castIn, dealtIn, frontPage, newestFirst, nicksOf, starOf } from './desk.ts';
import type { Today } from './desk.ts';
import { createHltvPortal } from './hltvEngine.ts';
import type { HltvArticle } from './hltvEngine.ts';
import { findIn, playerSheet } from './pages.ts';
import { ratingOf } from './tale.ts';
import { linesOf, titleOf, unsaid } from './testKit.ts';

const LAST_DAY = '2026-12-24';
const at = (rank: number) => REAL_CLUBS.find((c) => c.vrsRank === rank)!.id;
/** O primeiro, um do meio e o último do ranking, e todo clube que é assunto de dezembro. */
const IDS = [...new Set([at(1), at(28), at(REAL_CLUBS.length), ...WORLD_NEWS.flatMap((n) => n.clubs), ...WORLD_RUMORS.flatMap((r) => [r.from, r.to]), ...MARKET_NOW.map((n) => n.playerId.split('-')[0])])]
  .filter((id) => REAL_CLUBS.some((c) => c.id === id));
const custom = F.createFmCareer('', { careerMode: 'BRASIL_MAJOR', customClub: { name: 'Fumaça Baixa', tag: 'FB', region: 'BR/SA', primaryColor: '#224466', secondaryColor: '#ffffff' } });
const careers = [...IDS.map((id) => F.createFmCareer(id)), custom];
const solo = createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed: 3 });
interface World { name: string; clubId: string | null; clubs: RealClub[]; articles: HltvArticle[]; save?: FmCareerState }
const WORLDS: World[] = [
  ...careers.map((s) => ({ name: s.userClubId, clubId: s.userClubId, clubs: s.clubs, articles: s.hltv.articles, save: s })),
  { name: 'solo', clubId: null, clubs: getSoloPressClubs(solo), articles: solo.hltv.articles },
  ...[null, 'furia'].map((id) => { const w = previewWorld(id); return { name: `prévia ${id}`, clubId: id, clubs: w.clubs, articles: w.hltv.articles }; }),
];
/** A segunda-feira da estreia. Fora da carreira de técnico o portal não anda por dia. */
const dayOne = (w: World): Today => ({ absWeek: 1, ...(w.save && { day: 0 }) });
const told = (w: World) => w.articles.filter((a) => a.tale);
const shelved = (w: World) => w.articles.flatMap((a) => (a.fact?.kind === 'SAIDA' && a.fact.to !== 'LIVRE' ? a.fact.playerIds : []));

const before = getLocale();
beforeAll(() => setLocale('pt-BR'));
afterAll(() => setLocale(before));

describe('os fatos de dezembro', () => {
  const homes = new Map<string, string | null>([...REAL_CLUBS.flatMap((c) => c.players.map((p) => [p.id, c.id] as const)), ...FREE_AGENTS.map((p) => [p.id, null] as const)]);
  const exists = (id: string) => REAL_CLUBS.some((c) => c.id === id);

  it('cada um tem dia, link, e gente que está onde ele diz: elenco que muda derruba a notícia aqui', () => {
    for (const { code, date, source, clubs, people = [], pool = [] } of WORLD_NEWS) {
      expect([code, new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10), date <= LAST_DAY]).toEqual([code, date, true]);
      expect(source).toMatch(/^https:\/\/[^/]+\/.+/);
      expect([code, clubs.filter((id) => !exists(id))]).toEqual([code, []]);
      expect([code, people.filter((id) => homes.get(id) !== null && !clubs.includes(homes.get(id) ?? ''))]).toEqual([code, []]);
      expect([code, pool.filter((id) => homes.get(id) !== null)]).toEqual([code, []]);
    }
    const dates = WORLD_NEWS.map((n) => n.date);
    expect(dates).toEqual([...dates].sort());
    for (const { playerId, from, to } of WORLD_RUMORS) expect([playerId, homes.get(playerId), exists(to)]).toEqual([playerId, from, true]);
  });

  it('o link fica no arquivo de dados: nenhum save o carrega', () => {
    for (const w of WORLDS) expect([w.name, JSON.stringify(w.articles).includes('http')]).toEqual([w.name, false]);
  });
});

describe('o primeiro dia', () => {
  it('todo clube abre com o portal cheio, e a capa é o Major ou a história dele', () => {
    for (const w of WORLDS) {
      const { lead, medium, briefs } = frontPage(w.articles, dayOne(w), w.clubId);
      expect([w.name, w.articles.filter((a) => a.date).length >= 8, medium.length, briefs.length]).toEqual([w.name, true, 3, 8]);
      expect([w.name, lead!.tale?.code === 'CAMPEA' || (!!w.clubId && lead!.clubIds.includes(w.clubId))]).toEqual([w.name, true]);
      expect([w.name, new Set(w.articles.map(titleOf)).size]).toEqual([w.name, w.articles.length]);
      // O que tem data vem depois da edição de hoje, do mais novo ao mais antigo.
      const dates = newestFirst(w.articles).map((a) => a.date ?? '9');
      expect(dates).toEqual([...dates].sort().reverse());
    }
  });

  it('título curto, sem fala de ninguém nem comentário inventado, e um número em cada notícia', () => {
    for (const w of WORLDS) for (const a of told(w)) {
      const [title, ...rest] = linesOf(a);
      expect([title, title.split(' ').length < 10]).toEqual([title, true]);
      expect([title, ...rest].join(' ')).not.toMatch(/[“”"!?—]/);
      // Nome de clube e de jogador pode ter número: ele não conta.
      const bare = Object.values(a.tale!.w).filter((v) => typeof v === 'string' && !/^\d+–\d+$/.test(v)).reduce<string>((text, name) => text.replaceAll(String(name), ''), rest.join(' '));
      expect([title, /\d/.test(bare)]).toEqual([title, true]);
      expect([title, a.comments]).toEqual([title, []]);
    }
  });

  it('cada número é o do save: rating, idade, posição, preço e quem está sem clube', () => {
    const seen = new Set<string>();
    for (const w of WORLDS) {
      const all = [...w.clubs.flatMap((c) => c.players), ...FREE_AGENTS];
      for (const a of told(w)) {
        const { code, w: words } = a.tale!;
        const people = (key: string) => all.filter((p) => p.nick === words[key]);
        const rankOf = (key: string) => w.clubs.find((c) => c.name === words[key])?.vrsRank;
        for (const [k, v] of Object.entries(words)) {
          if (typeof v !== 'number') continue;
          const n = /\d$/.exec(k)?.[0] ?? '';
          const real = k.startsWith('rating') ? people(`nick${n}`).map(ratingOf)
            : k === 'age' ? people('nick').filter((p) => !p.ageGuess).map((p) => p.age)
            : k.startsWith('rank') ? [rankOf(`club${n}`)] : k === 'toRank' ? [rankOf('to')] : k === 'fromRank' ? [rankOf('from')]
            : /^price\d?K$/.test(k) ? [Math.min(...(code === 'TIME_NO_BANCO' ? dealtIn(a) : people(`nick${/\d/.exec(k)?.[0] ?? ''}`).map((p) => p.id)).map((id) => priceRange(w.save!, F.findPlayer(w.save!, id)!.player)![0]))]
            : k === 'n' ? [WORLD_NEWS.find((x) => x.pool)!.pool!.filter((id) => !w.clubs.some((c) => c.players.some((p) => p.id === id))).length]
            : null;
          if (!real) continue;
          seen.add(k);
          expect([w.name, code, k, real.includes(v) ? v : real]).toEqual([w.name, code, k, v]);
        }
      }
    }
    expect([...seen].sort()).toEqual(['age', 'fromRank', 'n', 'price2K', 'priceK', 'rank', 'rank2', 'rating', 'rating2', 'rating3', 'toRank']);
  });

  it('nos dez idiomas não sobra frase nem nome pela metade', async () => {
    for (const { code } of LOCALES) {
      await setLocale(code);
      expect([code, WORLDS.flatMap((w) => unsaid(told(w), code))]).toEqual([code, []]);
    }
    await setLocale('pt-BR');
  });

  it('para quem assume o clube, o técnico novo é a pessoa', () => {
    const story = WORLD_NEWS.find((n) => n.say.flat().includes('tecnicoNovo'))!;
    for (const w of WORLDS) {
      const a = w.articles.find((x) => x.tale?.code === story.code);
      if (a) expect([w.name, a.tale!.say.join(' ').includes('tecnicoNovo')]).toEqual([w.name, w.clubId !== story.clubs[0]]);
    }
  });

  it('só a primeira semana tem dezembro: portal criado depois e save que já tinha o seu não ganham nada', () => {
    const late = createHltvPortal({ season: 1, week: 3, absWeek: 3, clubs: REAL_CLUBS, userClubId: 'furia', protagonist: 'FURIA' });
    expect(late.articles.filter((a) => a.date || a.trust)).toEqual([]);
    const [s] = careers;
    const articles = s.hltv.articles.slice(0, 5).map(({ id, season, week, kind, weight, clubIds, byline }): HltvArticle => ({ id, season, week, kind, weight, clubIds, byline, comments: [], headline: `Título ${id}`, lead: 'Apoio.', paragraphs: [] }));
    const old = F.migrateFmCareer({ ...s, hltv: { ...s.hltv, articles } });
    expect(old.hltv.articles).toEqual(articles);
    expect(F.getDepth(old).moves).toEqual(F.getDepth(s).moves);
    expect(frontPage(old.hltv.articles, { absWeek: 1, day: 0 }, s.userClubId).lead).not.toBeNull();
  });
});

describe('cada notícia leva a alguém', () => {
  it('quem ela cita tem página, com ou sem clube, e a página dele traz a notícia', () => {
    const w = WORLDS[1];
    const world = { clubs: w.clubs, desk: getFmDesk(w.save!), portal: w.save!.hltv };
    // O campeonato que começa não é sobre uma pessoa: a foto dele é a arena.
    for (const a of told(w).filter((x) => x.fact?.kind !== 'EVENTO')) {
      const star = starOf(a, w.clubs, world.desk);
      expect([titleOf(a), star !== null]).toEqual([titleOf(a), true]);
      const cast = castIn(a, star, w.clubs);
      expect([titleOf(a), nicksOf(a).length <= cast.length, new Set(cast).size]).toEqual([titleOf(a), true, cast.length]);
      for (const id of cast) {
        const sheet = playerSheet(F.findPlayer(w.save!, id), world);
        expect([titleOf(a), id, sheet !== null]).toEqual([titleOf(a), id, true]);
        if (nicksOf(a).includes(sheet!.player.nick)) expect([id, playerSheet(F.findPlayer(w.save!, id), { ...world, portal: { ...world.portal, articles: [a] } })!.news]).toEqual([id, [a]]);
      }
    }
    // Fora da carreira de técnico, quem está sem clube também é achado.
    for (const id of WORLD_NEWS.find((n) => n.pool)!.pool!) expect([id, findIn(REAL_CLUBS, id)?.club]).toEqual([id, null]);
  });
});

describe('quem os clubes deixaram de lado', () => {
  it('cada nome da lista sai uma vez, com o dia do anúncio', () => {
    for (const w of WORLDS.filter((x) => x.save)) {
      const here = MARKET_NOW.filter((n) => w.clubs.some((c) => c.players.some((p) => p.id === n.playerId)));
      expect([w.name, shelved(w).sort()]).toEqual([w.name, here.map((n) => n.playerId).sort()]);
      for (const { playerId, since, reason } of here) {
        const a = w.articles.find((x) => x.fact?.kind === 'SAIDA' && x.fact.playerIds.includes(playerId))!;
        expect([playerId, a.date, a.trust, a.fact]).toEqual([playerId, since, 'OFICIAL', expect.objectContaining({ to: reason })]);
      }
    }
  });

  // Outra lista, com os três motivos: um nome, dois, três e o time inteiro.
  const [one, two, three, team] = [30, 34, 38, 42].map((rank) => REAL_CLUBS.find((c) => c.vrsRank === rank)!);
  const note = (club: RealClub, count: number, reason: BenchReason): BenchedPlayer[] => startersOf(club).slice(0, count).map((p) => ({ playerId: p.id, since: '2026-12-15', reason }));
  const LIST = [...note(one, 1, 'A_VENDA'), ...note(two, 2, 'SAINDO'), ...note(three, 3, 'A_VENDA'), ...note(team, 5, 'BANCO')];
  const open = (id: string): World => { const s = F.createFmCareer(id, { marketNow: LIST }); return { name: id, clubId: id, clubs: s.clubs, articles: s.hltv.articles, save: s }; };
  const storiesOf = (w: World, clubId: string) => w.articles.filter((a) => a.fact?.kind === 'SAIDA' && a.fact.to !== 'LIVRE' && a.fact.clubId === clubId);

  it('dois nomes por notícia, e o time inteiro no banco é uma só', async () => {
    const w = open(at(28));
    const codes = (c: RealClub) => storiesOf(w, c.id).map((a) => a.tale!.code).sort();
    expect([one, two, three, team].map(codes)).toEqual([['A_VENDA'], ['DESPEDIDA_DOIS'], ['A_VENDA', 'A_VENDA_DOIS'], ['TIME_NO_BANCO']]);
    expect(shelved(w).sort()).toEqual(LIST.map((n) => n.playerId).sort());
    for (const { code } of LOCALES) {
      await setLocale(code);
      expect([code, unsaid(told(w), code)]).toEqual([code, []]);
    }
    await setLocale('pt-BR');
  });

  it('no clube que a pessoa assume é a capa, sem preço, e diz que a decisão agora é dela', () => {
    for (const [club, said] of [[one, 'tecnicoDecide'], [two, 'ateOMesFecharDois'], [three, 'tecnicoDecideDois'], [team, 'tecnicoDecideTodos']] as const) {
      const w = open(club.id);
      const ours = storiesOf(w, club.id);
      expect(ours).toContain(frontPage(w.articles, dayOne(w), club.id).lead);
      expect([club.name, ours.some((a) => a.tale!.say[0] === said), ours.filter((a) => a.weight !== 3 || Object.keys(a.tale!.w).some((k) => /K$/.test(k)))]).toEqual([club.name, true, []]);
    }
  });
});

describe('os boatos que já corriam', () => {
  it('saem como boato, sem data, dizendo que não há acordo', () => {
    for (const w of WORLDS) {
      const rumors = w.articles.filter((a) => a.trust === 'BOATO');
      const here = WORLD_RUMORS.filter((r) => [r.from, r.to].every((id) => w.clubs.some((c) => c.id === id)));
      expect([w.name, rumors.flatMap(dealtIn).sort()]).toEqual([w.name, here.map((r) => r.playerId).sort()]);
      for (const a of rumors) expect([a.date, a.tale!.say.at(-1), 'priceK' in a.tale!.w]).toEqual([undefined, 'semAcordo', false]);
    }
  });

  it('viram conversa no mercado: em cinco semanas acabam, e cada carreira tem o seu fim', () => {
    const movesOf = (s: FmCareerState) => F.getDepth(s).moves.filter((m) => WORLD_RUMORS.some((r) => r.playerId === m.playerId && r.to === m.toClubId));
    const ends = new Map<string, Set<string>>();
    for (let i = 0; i < 8; i++) {
      const start = quiet(F.createFmCareer(at(28), { matchSalt: `sal-${i}` }));
      const opened = movesOf(start);
      expect(opened.length).toBeGreaterThan(0);
      expect(opened.every((m) => m.status === 'RUMOR' && m.told === 1 && m.openedAbsWeek === 1)).toBe(true);
      const later = advance(start, 4);
      for (const { id, playerId } of opened) {
        const m = F.getDepth(later).moves.find((x) => x.id === id)!;
        expect([playerId, m.status]).not.toEqual([playerId, 'RUMOR']);
        if (m.status === 'FECHADO') expect(F.findPlayer(later, playerId)!.club?.id).toBe(m.toClubId);
        ends.set(playerId, (ends.get(playerId) ?? new Set()).add(m.status));
      }
    }
    expect(Math.max(...[...ends.values()].map((x) => x.size))).toBeGreaterThan(1);
  });

  it('quando é com o clube da pessoa, fica na notícia: ninguém decide por ela', () => {
    for (const { from, to } of WORLD_RUMORS) for (const id of [from, to]) {
      const s = careers.find((x) => x.userClubId === id)!;
      expect([id, F.getDepth(s).moves.filter((m) => [m.fromClubId, m.toClubId].includes(id))]).toEqual([id, []]);
    }
  });
});
