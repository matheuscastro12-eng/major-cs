import { describe, expect, it } from 'vitest';
import { clamp } from '../career.ts';
import * as F from '../career/fmCareer.ts';
import { answerPhoneMessage, createBackstagePhone, phoneMoves } from './backstagePhone.ts';
import type { BackstagePhone, PhoneFact } from './backstagePhone.ts';

const FACTS: PhoneFact[] = [
  { kind: 'CONTRATO', nick: 'yuurih', months: 3 }, { kind: 'MORAL', nick: 'yuurih' },
  { kind: 'ALVO', nick: 'donk', clubName: 'Spirit' }, { kind: 'INTERESSE', clubName: 'paiN', pct: 40 },
];
const phoneWith = (fact: PhoneFact) =>
  createBackstagePhone({ season: 1, week: 1, protagonist: 'faísca', rival: { name: 'FURIA', star: 'molodoy' }, facts: [fact], seed: 'teste' });
const answers = (phone: BackstagePhone) => phone.messages.flatMap((m) => m.replies.map((r) => ({ m, r })));

describe('celular de bastidor', () => {
  it('toda resposta mexe em alguma coisa', () => {
    const all = FACTS.flatMap((f) => answers(phoneWith(f)));
    expect(new Set(all.map(({ r }) => r.id)).size).toBe(13);
    for (const { r } of all) expect([r.label, Object.values(r.effects).some(Boolean)]).toEqual([r.label, true]);
  });

  it('a prévia para no limite do medidor, e é o que a conversa guarda', () => {
    const phone = { ...phoneWith(FACTS[0]), pressure: 2, hype: 97 };
    const [cut, reply] = ['silenciar', 'responder'].map((id) => answers(phone).find(({ r }) => r.id === id)!);
    expect(phoneMoves(phone, cut.r.effects)).toEqual({ morale: 0, pressure: -2, hype: -2 });
    expect(phoneMoves(phone, reply.r.effects)).toEqual({ morale: 3, pressure: 7, hype: 3 });
    // Um jogador só tem moral e hype dele.
    expect(phoneMoves(phone, reply.r.effects, { morale: 99, hype: 20 })).toEqual({ morale: 1, pressure: 7, hype: 9 });
    const after = answerPhoneMessage(phone, reply.m.id, reply.r.id).phone;
    expect(after.messages.find((m) => m.id === reply.m.id)).toMatchObject({ answeredId: 'responder', moved: { morale: 3, pressure: 7, hype: 3 } });
    expect([after.pressure, after.hype]).toEqual([9, 100]);
  });

  it('na carreira de técnico, o que a tela promete é o que o elenco e o celular sentem', () => {
    const s = F.createFmCareer('furia');
    const { phone } = s.immersion;
    const squad = F.getUserClub(s).players;
    for (const { m, r } of answers(phone)) {
      const promised = F.previewFmPhone(s, m.id, r);
      const next = F.answerFmPhone(s, m.id, r.id);
      expect(next.immersion.phone.messages.find((x) => x.id === m.id)!.moved).toEqual(promised);
      expect([next.immersion.phone.pressure - phone.pressure, next.immersion.phone.hype - phone.hype]).toEqual([promised.pressure, promised.hype]);
      expect(F.getUserClub(next).players.map((p) => p.morale)).toEqual(squad.map((p) => clamp(p.morale + promised.morale, 0, 100)));
      // Só a provocação respondida esquenta a rivalidade, e a tela diz quanto.
      const heat = (x: F.FmCareerState) => x.clubs.reduce((sum, c) => sum + F.rivalryHeat(x, c.id), 0);
      expect(heat(next) - heat(s)).toBe(promised.rivalry ?? 0);
      expect(promised.rivalry ?? 0).toBe(m.from === 'RIVAL' && r.id === 'responder' ? 8 : 0);
      expect(JSON.parse(JSON.stringify(next))).toEqual(next);
    }
  });

  it('save antigo guarda a resposta que não mexia em nada: a prévia diz isso antes do clique', () => {
    const phone = phoneWith(FACTS[0]);
    const old = { ...phone, messages: phone.messages.map((m) => ({ ...m, replies: m.replies.map((r) => (r.id === 'correria' ? { ...r, effects: { morale: 0, pressure: 0, hype: 0 } } : r)) })) };
    const { m, r } = answers(old).find((x) => x.r.id === 'correria')!;
    expect(phoneMoves(old, r.effects)).toEqual({ morale: 0, pressure: 0, hype: 0 });
    expect(answerPhoneMessage(old, m.id, r.id).phone.messages.find((x) => x.id === m.id)!.moved).toEqual({ morale: 0, pressure: 0, hype: 0 });
  });
});
