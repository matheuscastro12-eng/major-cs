// Escolhas que rendem: o livro só muda para melhor, o veto segue as marcas, a semana prepara o mapa certo e o rival escala quem comprou.
import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../../data/maps.ts';
import type { MatchTopic } from '../../types.ts';
import { adviseVeto } from '../mapVeto.ts';
import { joinRival, moveToRival } from './depth/deals.ts';
import { bookAverage } from './depth/playbook.ts';
import { advance, career, expectHealthy, pass, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { startersOf } from './shared.ts';

const TOPICS: MatchTopic[] = ['RETAKE', 'POSTPLANT', 'EXECUTE', 'SITE_A', 'SITE_B', 'OPENING', 'TRADES', 'ANTI_ECO'];

describe('mudar o livro', () => {
  it('só é oferecido quando o próximo jogo naquele mapa fica melhor, com o número que a tela mostra', () => {
    let offered = 0;
    for (const id of ['furia', 'mibr', 'redcanids', 'imperial', 'vitality']) {
      const s = career(id),
        rival = s.clubs.find((c) => c.id !== id && Math.abs(c.vrsRank - F.getUserClub(s).vrsRank) <= 10)!;
      for (const mapId of MAP_IDS) for (const topic of TOPICS) {
        const fix = F.boardFix(s, topic, mapId);
        if (!fix) continue;
        offered++;
        const next = F.setMapPlaybook(s, mapId, fix.change),
          [a, b] = [F.bookValues(s, rival, mapId), F.bookValues(next, rival, mapId)];
        expect(fix.pp).toBeGreaterThan(0);
        expect(F.getMapPlaybook(s, mapId).familiarity - F.getMapPlaybook(next, mapId).familiarity).toBe(fix.cost);
        if (fix.when !== 'ANTI_ECO') {
          expect(b.side[fix.when] - a.side[fix.when]).toBeCloseTo(fix.pp, 5);
          expect(bookAverage(b)).toBeGreaterThan(bookAverage(a));
        }
      }
    }
    expect(offered).toBeGreaterThan(0);
  });
});

describe('veto', () => {
  const s = career('mibr'),
    us = F.getUserClub(s),
    them = F.getNextFmOpponent(s)!;

  it('o assistente bane o Permaban, guarda Pick e Conforto e, sem marca, decide pela conta', () => {
    const plain = adviseVeto(s.veto, us, them)!,
      other = MAP_IDS.find((id) => id !== plain)!;
    expect(adviseVeto(s.veto, us, them, {})).toBe(plain);
    expect(adviseVeto(s.veto, us, them, { [other]: 'PERMABAN' })).toBe(other);
    expect(adviseVeto(s.veto, us, them, { [plain]: 'CONFORTO' })).not.toBe(plain);
    expect(adviseVeto(s.veto, us, them, Object.fromEntries(MAP_IDS.map((id) => [id, 'PICK'])))).toBe(plain);
    const long = { ...s.veto, steps: [], completed: false, available: [...MAP_IDS] };
    expect(F.suggestVetoMap(F.setFmMapTag({ ...s, veto: long }, other, 'PERMABAN'))).toBe(other);
  });

  it('o mapa da semana é o que o veto do assistente dá, mesmo depois do treino, e a marca muda os dois juntos', () => {
    for (const id of ['mibr', 'furia', 'redcanids']) {
      let next = quiet(advance(career(id), 2));
      const monday = next.selectedMapId;
      expect(F.completeFmVeto(next).selectedMapId).toBe(monday);
      while (F.getDiary(next).day < 5) next = pass(next);
      expect(next.selectedMapId).toBe(monday);
      expect(F.completeFmVeto(next).selectedMapId).toBe(monday);
      const marked = F.setFmMapTag(next, monday, 'PERMABAN');
      expect(marked.selectedMapId).not.toBe(monday);
      expect(marked.demoReview!.mapId).toBe(marked.selectedMapId);
      expect(F.completeFmVeto(marked).selectedMapId).toBe(marked.selectedMapId);
      expectHealthy(marked);
    }
  });

  it('save antigo, sem o que o clube mostrou, ainda fecha o veto', () => {
    const { shownRates, ...old } = s;
    expect(shownRates).toBeDefined();
    const back: FmCareerState = JSON.parse(JSON.stringify(old));
    expect(F.completeFmVeto(back).veto.completed).toBe(true);
  });
});

describe('vício', () => {
  it('fica no mapa em que foi descoberto, com o domínio que o clube tiver', () => {
    const s = career('furia');
    for (const club of s.clubs) {
      const flipped = { ...club, mapWinrates: Object.fromEntries(MAP_IDS.map((id) => [id, 110 - club.mapWinrates[id]])) as typeof club.mapWinrates };
      expect(F.getHiddenVices(flipped, 1).map((v) => v.mapId)).toEqual(F.getHiddenVices(club, 1).map((v) => v.mapId));
      // Clube criado não está na base, e também não muda de vício.
      expect(F.getHiddenVices({ ...flipped, id: 'minha-org' }, 1).map((v) => v.mapId)).toEqual(F.getHiddenVices({ ...club, id: 'minha-org' }, 1).map((v) => v.mapId));
    }
  });

  it('corrigir rende o que a tela diz, para no teto e nunca derruba o mapa', () => {
    const s = career('furia');
    const vice = F.getHiddenVices(F.getUserClub(s), s.season).find((v) => v.mapId)!;
    const at = (rate: number): FmCareerState => ({
      ...s, demoRoom: { ...s.demoRoom, revealed: [vice.id] },
      clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, mapWinrates: { ...c.mapWinrates, [vice.mapId!]: rate } } : c)),
    });
    for (const [rate, gain] of [[60, 4], [86, 2], [88, 0], [90, 0]]) {
      const fixed = F.correctOwnVice(at(rate), vice.id);
      expect([rate, F.fixGain(at(rate), vice), F.getUserClub(fixed).mapWinrates[vice.mapId!]]).toEqual([rate, gain, rate + gain]);
      // Sem ganho, a sessão não é gasta.
      expect(F.demoSessionsLeft(fixed)).toBe(F.demoSessionsLeft(at(rate)) - Number(gain > 0));
    }
  });
});

describe('reforço do rival', () => {
  const s = career('furia'),
    buyer = s.clubs.find((c) => c.id !== 'furia' && c.players.length < 7)!,
    seller = s.clubs.find((c) => c.id !== 'furia' && c.id !== buyer.id)!,
    weak = [...startersOf(buyer)].sort((a, b) => a.overall - b.overall)[0],
    strong = [...startersOf(buyer)].sort((a, b) => b.overall - a.overall)[0],
    // Mesma função do melhor do time: antes ele ia para o banco sem disputar com quem ia sair.
    star = { ...seller.players[0], role: strong.role, overall: weak.overall + 2, potential: 99 };
  const lineup = (x: FmCareerState) => startersOf(x.clubs.find((c) => c.id === buyer.id)!).map((p) => p.id);

  it('quem é melhor que o titular que ia sair entra no lugar dele', () => {
    const moved = moveToRival(s, star, buyer.id, 10, undefined, 0, weak.id);
    expect(lineup(moved)).toContain(star.id);
    expect(lineup(moved)).not.toContain(weak.id);
    expect(lineup(moved)).toHaveLength(5);
  });

  it('sem nome, disputa com o mais fraco da função; pior que ele, fica no banco', () => {
    const twin = { ...s, clubs: s.clubs.map((c) => (c.id === buyer.id ? { ...c, players: c.players.map((p) => (p.id === weak.id ? { ...p, role: strong.role } : p)) } : c)) },
      gone = { ...twin, clubs: twin.clubs.map((c) => (c.id === seller.id ? { ...c, players: c.players.filter((p) => p.id !== star.id) } : c)) };
    expect(lineup(joinRival(gone, star, buyer.id, 'x'))).not.toContain(weak.id);
    expect(lineup(joinRival(gone, { ...star, overall: weak.overall - 1 }, buyer.id, 'x'))).toContain(weak.id);
  });
});
