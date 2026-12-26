// O que uma parte da carreira conta para as outras: o motivo da relação, quem ficou para trás, o lance e o celular.
import { describe, expect, it } from 'vitest';
import type { LiveMatchState } from '../../types.ts';
import { reactToMatch } from '../immersion/backstagePhone.ts';
import type { PhoneMatch } from '../immersion/backstagePhone.ts';
import { forgetPlayer, rollIncomingSale } from './depth/deals.ts';
import { answerPressConference, sendPreMatchPress, sendPressConference } from './depth/press.ts';
import { career, patch, setPlayers, starters } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import { advanceFmWorld, migrateFmCareer, starOfMap } from './living.ts';
import type { FmMatchRecord } from './types.ts';

const base = career();
const [one, two] = starters(base);
const open = (s: F.FmCareerState): F.FmCareerState => ({ ...s, inbox: [], immersion: { ...s.immersion, phone: { ...s.immersion.phone, messages: [], posts: [] } } });
const fired = (s: F.FmCareerState): F.FmCareerState => ({ ...s, week: 8, fired: { wins: 0, needed: 2, series: 4 } });
const record = (change: Partial<FmMatchRecord> = {}): FmMatchRecord => ({
  id: 'jogo', season: 1, week: base.week, tournamentId: 't', tournamentName: 'Copa', venue: 'bootcamp', opponentId: base.nextOpponentId!, opponentName: 'Rival',
  mapId: 'mirage', scoreUser: 13, scoreOpponent: 9, result: 'V', prizeK: 0, vrsDelta: 0, playedLive: true, ...change,
} as FmMatchRecord);

describe('o motivo da relação', () => {
  it('banco, promessa e conversa ficam guardados com o quanto mexeram', () => {
    const s = F.toggleStarterStatus(base, one.id);
    const [note] = F.bondNotes(s, one.id);
    expect(note).toMatchObject({ code: 'BANCO', absWeek: F.absWeek(s) });
    expect(F.bondOf(s, one.id) - F.bondOf(base, one.id)).toBe(note.by);
    expect(F.bondNotes(base, one.id)).toEqual([]);
  });
  it('guarda só o que mexeu de verdade, e os quatro mais novos', () => {
    let s = patch(base, { bonds: { [one.id]: 98 } });
    for (let i = 0; i < 6; i++) s = F.shiftBonds(s, { [one.id]: 10 }, { code: 'CUMPRIU', about: 'RENOVAR' });
    expect(F.bondNotes(s, one.id).map((n) => n.by)).toEqual([2]);
    for (let i = 0; i < 6; i++) s = F.shiftBonds(s, { [one.id]: -3 }, { code: 'BANCO' });
    expect(F.bondNotes(s, one.id)).toHaveLength(4);
    expect(F.bondNotes(F.shiftBonds(s, { [one.id]: 1 }), one.id)).toHaveLength(4);
  });
});

describe('quem ficou no clube antigo', () => {
  const s = fired(patch(base, { bonds: { [one.id]: 90, [two.id]: 8 } }));
  const next = F.takeJob(s, F.jobOffers(s)[0].club.id);
  const at = (id: string) => F.findPlayer(next, id)!.player;
  it('lembra como estava, e isso pesa na vontade de vir', () => {
    expect([F.bondOf(next, one.id), F.bondOf(next, two.id)]).toEqual([90, 8]);
    expect(F.getPlayerWill(next, at(one.id)).reasons).toContainEqual({ code: 'JOGOU_BEM', delta: 16, data: { club: F.getUserClub(base).name } });
    expect(F.getPlayerWill(next, at(two.id)).reasons.find((r) => r.code === 'JOGOU_MAL')?.delta).toBe(-17);
    expect(F.reunionOf(next, base.userClubId)).toMatchObject({ close: [one.nick], cold: [two.nick] });
  });
  it('quem gosta do técnico pede para vir pelo agente, e a resposta vale só para ele', () => {
    const asks = next.immersion.phone.messages.filter((m) => m.playerId === one.id);
    expect(asks).toHaveLength(1);
    const reply = asks[0].replies.find((r) => r.id === 'chamar')!;
    const promised = F.previewFmPhone(next, asks[0].id, reply);
    expect(promised.one).toEqual({ nick: one.nick, morale: 0, bond: 5 });
    const after = F.answerFmPhone(next, asks[0].id, 'chamar');
    expect(F.bondOf(after, one.id)).toBe(95);
    expect(F.getUserClub(after).players.map((p) => p.morale)).toEqual(F.getUserClub(next).players.map((p) => p.morale));
  });
  it('a primeira vez contra ele pede uma coletiva, a segunda não', () => {
    const cup = { id: 'c', name: 'Copa', pressure: 'BAIXA', venue: 'bootcamp' } as unknown as Parameters<typeof sendPreMatchPress>[1];
    const old = next.clubs.find((c) => c.id === base.userClubId)!;
    const asked = sendPreMatchPress(open(next), cup, old);
    expect(asked.inbox[0].body).toBe(`Você comandou ${old.name} e saiu demitido. ${one.nick} ainda fala bem de você. Muda alguma coisa em campo?`);
    const met = { ...open(next), matchHistory: [record({ opponentId: old.id })] };
    expect(sendPreMatchPress(met, cup, old)).toBe(met);
  });
  it('quem sai do elenco também é lembrado, e volta de onde parou', () => {
    const sold = forgetPlayer(patch(base, { bonds: { [one.id]: 77 } }), one.id);
    expect(F.getDepth(sold).former?.[one.id]).toMatchObject({ nick: one.nick, bond: 77 });
    expect(F.bondOf(sold, one.id)).toBe(77);
    expect(F.formerOf(sold, one.id)).toBeUndefined();
  });
  it('save de antes disso abre igual', () => {
    const old = migrateFmCareer(JSON.parse(JSON.stringify(base)));
    expect(F.getDepth(old)).not.toHaveProperty('former');
    expect([F.bondNotes(old, one.id), F.reunionOf(old, old.nextOpponentId), F.featOf(old, one.id)]).toEqual([[], null, null]);
  });
});

describe('o lance da partida', () => {
  const clip = (kind: string, label: string, p = one) => ({ kind, label, playerId: p.id, nick: p.nick });
  const live = (...highlights: object[]) => ({ highlights }) as unknown as LiveMatchState;
  it('fica o maior, e só de quem é nosso', () => {
    expect(starOfMap(base, live(clip('ACE', 'ACE'), clip('CLUTCH', 'CLUTCH 1v3', two))).star).toMatchObject({ playerId: two.id, feat: 'CLUTCH', n: 3 });
    expect(starOfMap(base, live(clip('CLUTCH', 'CLUTCH 1v2', two), clip('ACE', 'ACE'))).star).toMatchObject({ feat: 'ACE' });
    expect(starOfMap(base, live({ kind: 'ACE', label: 'ACE', playerId: 'fora', nick: 'x' }))).toEqual({});
  });
  const star = { playerId: one.id, nick: one.nick, feat: 'CLUTCH' as const, n: 3 };
  it('a coletiva pergunta por ele com nome, e depois de quatro semanas passa', () => {
    const last = record({ topic: 'CLUTCH', star, opponentId: base.clubs.find((c) => c.id !== base.userClubId && c.id !== base.nextOpponentId)!.id });
    const s = { ...open(base), matchHistory: [last] };
    const cup = { id: 't', name: 'Copa', lan: false } as unknown as Parameters<typeof sendPressConference>[2];
    expect(sendPressConference(s, last, cup).inbox[0].body).toContain(`O 1v3 de ${one.nick} contra Rival`);
    expect(F.featOf(s, one.id)).toMatchObject({ feat: 'CLUTCH', n: 3, rival: 'Rival' });
    expect(F.featOf({ ...s, week: s.week + 5 }, one.id)).toBeNull();
  });
  it('não aumenta o número de ligações: só puxa quem é procurado', () => {
    const quiet = { ...base, diary: { ...F.getDiary(base), day: 2 as const } };
    const loud = { ...quiet, matchHistory: [record({ star })] };
    for (let i = 0; i < 40; i++) {
      const called = (s: F.FmCareerState) => { const x = { ...s, matchSalt: `v${i}` }; return rollIncomingSale(x) !== x; };
      expect(called(loud)).toBe(called(quiet));
    }
  });
});

describe('o celular', () => {
  const m = (change: Partial<PhoneMatch>): PhoneMatch => ({ season: 1, week: 3, protagonist: 'FURIA', opponentName: 'MOUZ', won: true, upset: false, comeback: false, major: false, score: '2–1', ...change });
  const said = (x: PhoneMatch, phone = base.immersion.phone, seed = 'a') => reactToMatch(phone, x, seed).posts[0].body;
  it('a taça vem antes de tudo, e o Major tem frase dele', () => {
    expect(said(m({ trophy: 'Major Austin', major: true, comeback: true }))).toContain('CAMPEÃO DO MAJOR');
    expect(said(m({ trophy: 'IEM Rio' }))).toContain('IEM Rio');
    expect(said(m({ won: false, lostFinal: true }))).toContain('Final perdida para MOUZ');
    expect(said(m({ star: { nick: 'molodoy', feat: 'CLUTCH', n: 4 } }))).toContain('1v4 de molodoy');
  });
  it('derrotas seguidas não repetem a frase', () => {
    let { phone } = base.immersion;
    for (let i = 0; i < 3; i++) phone = reactToMatch(phone, m({ won: false, upset: true }), `d${i}`);
    expect(new Set(phone.posts.slice(0, 3).map((p) => p.body)).size).toBe(3);
  });
  it('o mesmo boato e a mesma pergunta não voltam por oito semanas', () => {
    let s = open(base);
    for (let i = 0; i < 8; i++) s = advanceFmWorld({ ...s, week: s.week + 1 }, s, false);
    const { posts, messages } = s.immersion.phone;
    for (const list of [posts.filter((p) => p.kind === 'RUMOR'), messages.filter((x) => x.from === 'AGENTE')]) expect(new Set(list.map((x) => x.body)).size).toBe(list.length);
  });
  it('conversa sobre um jogador mexe nele, e "conversamos esta semana" vira promessa', () => {
    const tired = setPlayers(open(base), (p) => ({ morale: p.id === one.id ? 40 : 80, contractMonths: p.id === two.id ? 3 : 24 }));
    let s = tired;
    for (let i = 0; i < 30 && s.immersion.phone.messages.filter((x) => x.playerId).length < 2; i++) s = advanceFmWorld({ ...s, week: 1 + (i % 20) }, s, false);
    const about = (id: string) => s.immersion.phone.messages.find((x) => x.playerId === id)!;
    const morale = (x: F.FmCareerState) => F.getUserClub(x).players.map((p) => p.morale);
    const talk = F.answerFmPhone(s, about(one.id).id, 'conversar');
    expect(morale(talk)).toEqual(F.getUserClub(s).players.map((p) => p.morale + (p.id === one.id ? 10 : 0)));
    expect(F.bondNotes(talk, one.id)[0]).toMatchObject({ code: 'CELULAR', by: 4 });
    const kept = F.answerFmPhone(s, about(two.id).id, 'segurar');
    expect(F.activePromises(kept, two.id).map((p) => p.kind)).toEqual(['RENOVAR']);
    expect(kept.immersion.phone.messages.find((x) => x.id === about(two.id).id)!.moved!.one).toMatchObject({ nick: two.nick, weeks: 3 });
  });
});

describe('a coletiva', () => {
  it('a mesma postura, quatro vezes seguidas, usa frases e manchetes diferentes antes de repetir', () => {
    const cup = { id: 'c', name: 'Copa', pressure: 'MAXIMA', venue: 'bootcamp' } as unknown as Parameters<typeof sendPreMatchPress>[1];
    const rival = base.clubs.find((c) => c.id === base.nextOpponentId)!;
    let s = open(patch(base, { press: [] }));
    const labels: string[] = [];
    for (let i = 0; i < 3; i++) {
      s = sendPreMatchPress(s, cup, rival);
      const [press] = F.getDepth(s).press;
      labels.push(press.answers[0].label);
      s = answerPressConference(s, press.id, 'BLINDAR_ELENCO');
    }
    expect(new Set(labels).size).toBe(3);
    expect(labels[0]).toBe('A pressão fica comigo, eles só jogam');
  });
});
