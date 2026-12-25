// O que cada escolha cobra: celular, idioma, promessa de liberar, coletiva, áudio vazado, treino e aposentadoria.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek, SEASON_CALENDAR, stageArt, VENUE_THEMES, type VenueThemeId } from '../../data/tournaments.ts';
import { setLocale, t, td } from '../../i18n/core.ts';
import { LOCALES } from '../../i18n/types.ts';
import { readLineupStyle } from '../coach.ts';
import { TOPIC_PAR } from '../matchCauses.ts';
import { openCalendarStops } from './decisions.ts';
import { TRIED_LANGUAGE } from './depth/deals.ts';
import { advanceLockerRoom, getLanguageAdaptation, languageToll, refuseOffer, releasePledge } from './depth/lockerRoom.ts';
import { FROZEN_MORALE, frozenByPress } from './depth/press.ts';
import { trueCeiling } from './depth/scouting.ts';
import { runScheduleDay, TRAINING_BLOCKS } from './depth/staff.ts';
import { advance, atDesk, career, noDiary, patch, playWeek, setPlayers, starters } from './depth/testKit.ts';
import { retireVeterans } from './depthMechanics.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

describe('celular', () => {
  const s = career();
  const [target] = [...s.freeAgents].sort((a, b) => F.getPlayerKnowledge(s, a) - F.getPlayerKnowledge(s, b));
  const reply = { id: 'sondar', label: 'Pode sondar, sem alarde', effects: { morale: 0, pressure: 2, hype: 4 }, outcome: 'O nome começou a circular.' };
  const asked = (body: string): FmCareerState => ({
    ...s, immersion: { ...s.immersion, phone: { ...s.immersion.phone, messages: [{ id: 'alvo', from: 'AGENTE', senderName: 'Agente', body, season: s.season, week: s.week, read: false, replies: [reply], answeredId: null }] } },
  });

  it('mandar sondar traz informação do alvo: o que a tela promete é o que entra', () => {
    const open = asked(`${target.nick} (Sem clube) toparia ouvir um projeto. Posso dizer que você perguntou?`);
    const promised = F.previewFmPhone(open, 'alvo', reply);
    expect(promised.scouted).toBeGreaterThan(0);
    const next = F.answerFmPhone(open, 'alvo', 'sondar');
    expect(F.getPlayerKnowledge(next, target) - F.getPlayerKnowledge(open, target)).toBe(promised.scouted);
    expect(next.immersion.phone.messages[0].moved).toEqual(promised);
  });

  it('alvo que já não está livre não promete informação', () => {
    const gone = asked('Fulano (Sem clube) toparia ouvir um projeto. Posso dizer que você perguntou?');
    expect(F.previewFmPhone(gone, 'alvo', reply)).not.toHaveProperty('scouted');
    expect(F.getDepth(F.answerFmPhone(gone, 'alvo', 'sondar')).knowledge).toEqual(F.getDepth(gone).knowledge);
  });
});

describe('idioma', () => {
  it('diz quanto tira, até quando e se pesa no entrosamento', () => {
    const s = career();
    const { id } = starters(s)[0];
    const abroad = setPlayers(s, (p) => (p.id === id ? { nationality: 'KR' } : {}));
    const korean = F.getUserClub(abroad).players.find((p) => p.id === id)!;
    const at = (value: number) => patch(abroad, { languageAdaptation: { ...F.getDepth(s).languageAdaptation, [id]: value } });
    expect(languageToll(s, starters(s)[0])).toBeNull();
    expect(languageToll(at(70), korean)).toBeNull();
    expect(languageToll(at(60), korean)).toMatchObject({ skill: 0.4, chemistry: false });
    const toll = languageToll(at(40), korean)!;
    expect(toll).toMatchObject({ skill: 1.2, chemistry: true });
    let next = at(40), weeks = 0;
    while (languageToll(next, korean) && weeks < 40) { next = advanceLockerRoom(next); weeks++; }
    expect(weeks).toBe(toll.weeks);
  });

  it('duas semanas de teste já ensinam a call a quem assina', () => {
    const s = career();
    const target = [...s.freeAgents].sort((a, b) => getLanguageAdaptation(s, a) - getLanguageAdaptation(s, b))[0];
    const done = atDesk(advance(F.startPlayerTrial(s, target.id), 2));
    const signed = F.resolvePlayerTrial(done, F.getDepth(done).trials[0].id, { action: 'ASSINAR', salaryK: target.salaryK * 3, months: 12 });
    expect(F.getUserClub(signed).players.map((p) => p.id)).toContain(target.id);
    expect(getLanguageAdaptation(signed, target)).toBeGreaterThanOrEqual(TRIED_LANGUAGE);
  });
});

describe('promessa de liberar', () => {
  it('a recusa só quebra a palavra a partir do valor que a tela mostra', () => {
    const s = career();
    const player = starters(s)[0];
    expect(releasePledge(s, player.id, player.buyoutK)).toBeNull();
    const sworn = F.makePlayerPromise(s, player.id, 'LIBERAR');
    const { minK } = releasePledge(sworn, player.id, 0)!;
    const status = (x: FmCareerState) => F.getDepth(x).promises.find((p) => p.playerId === player.id && p.kind === 'LIBERAR')!.status;
    expect(releasePledge(sworn, player.id, minK - 1)!.breaks).toBe(false);
    expect(status(refuseOffer(sworn, player.id, minK - 1))).toBe('ATIVA');
    expect(releasePledge(sworn, player.id, minK)!.breaks).toBe(true);
    expect(status(refuseOffer(sworn, player.id, minK))).toBe('QUEBRADA');
  });
});

describe('coletiva', () => {
  const hot = (id = 'furia') => {
    const s = patch(career(id), { clubRivalries: {}, press: [] });
    const opponent = F.getNextFmOpponent(s)!;
    const warm = F.shiftRivalry(s, opponent.id, 60, 'teste');
    return F.sendPreMatchPress(warm, getActiveTournamentForWeek(warm), opponent);
  };

  it('cobrar em público derruba mais quem trava, e a carta guarda o que mexeu', () => {
    const id = career().clubs.find((c) => frozenByPress(career(c.id)).length)!.id;
    const s = setPlayers(hot(id), () => ({ morale: 60 })),
      frozen = frozenByPress(s).map((p) => p.id),
      press = F.getDepth(s).press[0],
      next = F.answerPressConference(s, press.id, 'COBRAR_DESEMPENHO'),
      { players } = F.getUserClub(next),
      calm = players.find((p) => !frozen.includes(p.id))!;
    for (const p of players.filter((x) => frozen.includes(x.id))) expect(p.morale).toBe(calm.morale + FROZEN_MORALE);
    expect(F.getDepth(next).press[0].moved!.morale).toBe(Math.round(mean(players.map((p) => p.morale)) - 60));
  });

  it('a pergunta de antes do jogo vence com o jogo, e a resposta velha sem conta continua valendo', () => {
    const s = hot();
    expect(F.getOpenPress(s)).toHaveLength(1);
    const later = playWeek(s, true);
    expect(F.getOpenPress(later).filter((p) => p.kind === 'PRE_CLASSICO')).toEqual([]);
    expect(later.inbox.find((m) => m.pressId === F.getDepth(s).press[0].id)).toMatchObject({ answered: true, answerSummary: 'O jogo passou, e a pergunta ficou sem resposta.' });
    const answered = F.answerPressConference(s, F.getDepth(s).press[0].id, 'HUMILDE_PROFISSIONAL');
    const old = JSON.parse(JSON.stringify(patch(answered, { press: F.getDepth(answered).press.map((p) => ({ ...p, moved: undefined })) }))) as FmCareerState;
    expect(playWeek(old, true).week).toBe(playWeek(answered, true).week);
  });
});

describe('treino individual prometido', () => {
  const sworn = (booked: number) => {
    const s = career(), { id } = starters(s)[0];
    const next = Array.from({ length: booked }).reduce<FmCareerState>((x, _, day) => F.setTrainingBlock(x, day, { kind: 'AIM_DM', playerId: id }), F.makePlayerPromise(s, id, 'TREINO_INDIVIDUAL'));
    return { next, id };
  };
  const reminders = (s: FmCareerState) => s.inbox.filter((m) => m.subject === 'Lembra do que combinamos?').map((m) => m.body);

  it('a agenda conta o que ainda dá até o prazo, e a cobrança só vem quando falta marcar', () => {
    const none = sworn(0), one = sworn(1);
    expect(F.sessionDuties(none.next)).toMatchObject([{ promise: { playerId: none.id, progress: 0 }, booked: 0 }]);
    const [duty] = F.sessionDuties(one.next);
    expect(duty.booked).toBeGreaterThanOrEqual(duty.promise.target);
    expect(reminders(advance(one.next, 3))).toEqual([]);
    const { target } = duty.promise;
    expect(reminders(advance(none.next, 3))).toEqual([`Treino individual: 0 de ${target} sessões. O prazo está acabando, e eu continuo esperando.`]);
  });
});

describe('áudio vazado', () => {
  it('só a briga para a segunda-feira', () => {
    const s = noDiary(career());
    const leak = (tone: 'TENSAO' | 'LIDERANCA'): FmCareerState => ({
      ...s, comms: [{ id: 'vazou', season: s.season, week: s.week, tone, title: 'Áudio', lines: [], choices: [], status: 'ABERTA', answeredId: null, expiresAbsWeek: 99 }],
    });
    const stops = (x: FmCareerState) => F.getDiary(openCalendarStops(x)).events.flatMap((d) => (d.ref.kind === 'COMMS' ? [d.ref.sourceId] : []));
    expect(stops(leak('TENSAO'))).toEqual(['vazou']);
    expect(stops(leak('LIDERANCA'))).toEqual([]);
  });
});

describe('treino', () => {
  it('a scrim interna cansa metade da scrim contra outro time', () => {
    const s = setPlayers(career(), () => ({ fatigue: 20 }));
    const rival = s.clubs.find((c) => F.canScrimAgainst(s, c.id).ok)!;
    const tired = (opponentId?: string) => {
      const next = runScheduleDay(F.setTrainingBlock(s, 0, { kind: 'SCRIM', ...(opponentId && { opponentId }) }), 0);
      return mean(starters(next).map((p) => p.fatigue)) - 20;
    };
    expect(tired(rival.id)).toBe(TRAINING_BLOCKS.SCRIM.fatigue);
    expect(tired()).toBe(TRAINING_BLOCKS.SCRIM.fatigue / 2);
  });
});

describe('comissão', () => {
  it('o próximo nível mostrado é o que a contratação entrega', () => {
    const s = career();
    const meter = (x: FmCareerState) => [F.trainingOdds(x), F.analystEdge(x), F.weeklyCare(x), F.weeklyScoutGain(x, 'JOGADOR')];
    (['ASSISTENTE_TATICO', 'ANALISTA_DEMO', 'PSICOLOGO', 'OLHEIRO_CHEFE'] as const).forEach((role, i) => {
      expect(meter(F.withNextLevel(s, role))).toEqual(meter(F.hireOrUpgradeStaff(s, role)));
      expect(meter(F.withNextLevel(s, role))[i]).toBeGreaterThan(meter(s)[i]);
    });
  });
});

describe('mundo', () => {
  it('o patch novo chega na caixa com o que muda para o quinteto', () => {
    const s = advance({ ...career(), season: 1, week: 26 }, 1);
    const letter = s.inbox.find((m) => m.subject === `Patch ${s.meta.current.version}: ${s.meta.current.title}`)!;
    const edge = Math.round(F.clubMetaEdge(F.getUserClub(s), s.meta.current) * 10) / 10;
    expect(letter.body).toContain(edge ? `${edge > 0 ? 'ganha' : 'perde'} ${Math.abs(edge).toFixed(1).replace('.', ',')} de força` : 'fica igual');
  });

  it('renovação de quem acabou de assinar reabre na semana que a tela diz', () => {
    const s = noDiary(career()), { id } = starters(s)[0];
    const signed = patch(s, { tables: [{ playerId: id, status: 'ASSINADA', openedDay: 0, kind: 'RENOVACAO' } as never] });
    const at = (week: number): FmCareerState => ({ ...signed, week });
    const opens = F.renewalWeek(at(1), id);
    expect(F.tableBlocker(at(opens - 1), 'RENOVACAO', id)).toBe('RECEM_ASSINADO');
    expect(F.tableBlocker(at(opens), 'RENOVACAO', id)).toBeNull();
  });

  it('emprestado evolui mais em clube menor, e quem chegou ao teto não evolui', () => {
    const s = career(), [prospect] = s.academy, club = s.clubs.find((c) => c.tier === 3)!;
    expect(F.loanOdds(prospect, club)).toBeCloseTo(F.loanOdds(prospect, { ...club, tier: 2 }) * 1.2, 8);
    expect(F.loanOdds({ ...prospect, overall: prospect.potential }, club)).toBe(0);
  });

  it('ninguém se aposenta no meio da conversa com você', () => {
    const s = career();
    const old = { ...s, freeAgents: s.freeAgents.map((p) => ({ ...p, age: 45 })) };
    const kept = old.freeAgents.slice(0, 6);
    const trials = kept.map((p, i) => ({ id: `t${i}`, playerId: p.id, playerNick: p.nick, fromClubId: 'free-agent', startedAbsWeek: 0, weeksLeft: 1, status: 'EM_TESTE' as const }));
    const ids = (x: FmCareerState) => new Set(x.freeAgents.map((p) => p.id));
    const [free, busy] = [ids(retireVeterans(old)), ids(retireVeterans(patch(old, { trials })))];
    expect(free.size).toBeLessThan(old.freeAgents.length);
    expect(kept.some((p) => !free.has(p.id))).toBe(true);
    expect(kept.every((p) => busy.has(p.id))).toBe(true);
  });

  it('os rivais brasileiros têm cara própria, sempre a mesma para o mesmo quinteto', () => {
    const s = career('vitality');
    const styles = s.clubs.filter((c) => c.region === 'BR/SA').map((c) => {
      const five = c.players.filter((p) => p.isStarter).map((p) => ({ nick: p.nick, role: p.role, skill: p.overall, age: p.age }));
      expect(readLineupStyle(five)).toEqual(readLineupStyle(five));
      return readLineupStyle(five).style;
    });
    expect(styles.filter((x) => x === 'PADRAO').length).toBeLessThan(styles.length / 2);
    expect(new Set(styles).size).toBeGreaterThanOrEqual(3);
  });

  it('o teto que o olheiro revela é um só, em toda tela', () => {
    const s = career();
    for (const p of s.freeAgents.slice(0, 20)) {
      const known = F.getScoutedPlayerView(patch(s, { knowledge: { ...F.getDepth(s).knowledge, [p.id]: 100 } }), p);
      expect(known.potential).toEqual([trueCeiling(p), trueCeiling(p)]);
      expect(known.traits.hiddenPotential).toBe(trueCeiling(p));
    }
  });
});

describe('sedes e textos', () => {
  it('as cartas e notícias novas saem no idioma de quem lê', () => {
    const s = career(), rival = F.getNextFmOpponent(s)!, map = s.selectedMapId;
    const studied = F.studyRival(s), [news] = studied.news;
    expect(news.title).toBe(`Resposta ensaiada contra ${rival.name}: ${F.chosenAnswer(studied, rival, map)!.label}`);
    const texts = [
      'Com o patch novo, o quinteto perde 0,4 de força. Quem mais ganha é LNZ: 2,1 a mais. Quem mais perde é ventu: 1,2 a menos.', 'Com o patch novo, a força do quinteto fica igual. Quem mais ganha é LNZ: 2,1 a mais.',
      'Treino individual: 1 de 3 sessões. O prazo está acabando, e eu continuo esperando.', 'O jogo passou, e a pergunta ficou sem resposta.',
      'Desde que chegou: 5 vitórias em 8, rating 1,08. Custou US$ 90 mil, e a multa hoje é US$ 215 mil.', 'Desde que chegou: 5 vitórias em 8, rating 1,08. Antes, 3 em 8. Custou US$ 90 mil, e a multa hoje é US$ 215 mil.', news.title, news.body,
    ];
    for (const { code } of LOCALES.filter((l) => !l.code.startsWith('pt'))) {
      void setLocale(code);
      for (const text of texts) expect([code, td(text)]).not.toEqual([code, text]);
      expect([code, texts.map((x) => td(x)).join(' ')]).toEqual([code, expect.not.stringMatching(/quinteto (perde|ganha) |Quem mais|sessões|O prazo|multa hoje|Resposta ensaiada|Desde que chegou/)]);
    }
    void setLocale('pt-BR');
  });

  it('o Major de Budapeste é em Budapeste, e toda sede tem palco desenhado', () => {
    const played = SEASON_CALENDAR.flatMap((w) => w.tournaments).filter((x) => x.name.includes('Budapest'));
    expect(played.length).toBeGreaterThan(0);
    for (const x of played) expect(VENUE_THEMES[x.venue].city).toBe('Budapeste');
    for (const id of Object.keys(VENUE_THEMES) as VenueThemeId[]) expect(existsSync(`public/art/arena/${stageArt(id)}.webp`)).toBe(true);
  });

  it('o normal de cada preparo na tela é o mesmo da conta', () => {
    for (const { code } of LOCALES) {
      void setLocale(code);
      const text = t('prep.fired.unit');
      for (const topic of ['POSTPLANT', 'RETAKE', 'ANTI_ECO'] as const) expect(text, code).toContain(`${Math.round(TOPIC_PAR[topic] * 100)}`);
    }
    void setLocale('pt-BR');
  });
});
