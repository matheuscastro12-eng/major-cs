import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropBrokenFields } from './hydrate.ts';
import { recordMatch } from './club.ts';
import * as U from './utEngine.ts';
import ptBR from '../../i18n/locales/pt-BR.ts';
import ptPT from '../../i18n/locales/pt-PT.ts';
import en from '../../i18n/locales/en.ts';
import es from '../../i18n/locales/es.ts';
import fr from '../../i18n/locales/fr.ts';
import de from '../../i18n/locales/de.ts';
import ru from '../../i18n/locales/ru.ts';
import zhCN from '../../i18n/locales/zh-CN.ts';
import ja from '../../i18n/locales/ja.ts';
import kk from '../../i18n/locales/kk.ts';

const DAY_1 = Date.UTC(2026, 11, 28, 14, 0, 0);
const DAY_2 = Date.UTC(2026, 11, 29, 14, 0, 0);

// Trocar o técnico ou o quinteto conta no dia do relógio: sem fixá-lo, os objetivos do dia só batiam em 28/12/2026.
beforeEach(() => { vi.useFakeTimers({ now: DAY_1, toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); });
const NEXT_WEEK = Date.UTC(2027, 0, 5, 14, 0, 0);

const newClub = (seed = 11) => U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed });

function fakeMatch(mode: U.UtMatchRecord['mode'], won: boolean, id: string): U.UtMatchRecord {
  return {
    id,
    mode,
    result: won ? 'V' : 'D',
    opponentName: 'Rival',
    scoreUser: won ? 13 : 9,
    scoreOpponent: won ? 9 : 13,
    mapId: 'de_mirage',
    eloDelta: won ? 15 : -10,
    points: won ? 12 : 0,
    coins: won ? 1200 : 500,
    forfeit: false,
  };
}

describe('Trilha de Estreia do Clube', () => {
  it('acompanha os 5 marcos reais, paga recompensa única e permite ocultar/retomar', () => {
    let s = newClub();
    const initial = U.getDebutTrail(s);
    expect(initial.total).toBe(5);
    expect(initial.claimedCount).toBe(0);
    expect(initial.allClaimed).toBe(false);

    // Passo 1: quinteto titular com química ativa
    expect(initial.steps[0].id).toBe('squad-chem');
    expect(initial.steps[0].done).toBe(true);
    const coins0 = s.utCoins;
    const claim1 = U.claimDebutStep(s, 'squad-chem', DAY_1);
    expect(claim1.ok).toBe(true);
    expect(claim1.state.utCoins).toBe(coins0 + 2_500);
    expect(U.getSeasonPass(claim1.state, DAY_1).xp).toBeGreaterThanOrEqual(100);

    // Não duplica resgate
    const dup = U.claimDebutStep(claim1.state, 'squad-chem', DAY_1);
    expect(dup.ok).toBe(false);
    expect(dup.state).toBe(claim1.state);

    // Ocultar e retomar sem perder progresso
    const hidden = U.setDebutTrailDismissed(claim1.state, true);
    expect(U.getDebutTrail(hidden.state).dismissed).toBe(true);
    expect(U.getDebutTrail(hidden.state).claimedCount).toBe(1);
    s = U.setDebutTrailDismissed(hidden.state, false).state;
    expect(U.getDebutTrail(s).dismissed).toBe(false);

    // Passo 2: 1ª partida de Squad Battles
    expect(U.claimDebutStep(s, 'first-battle', DAY_1).ok).toBe(false);
    s = recordMatch(s, fakeMatch('SQUAD_BATTLE', true, 'sb-1'), { lines: [], now: DAY_1 }).state;
    const claim2 = U.claimDebutStep(s, 'first-battle', DAY_1);
    expect(claim2.ok).toBe(true);
    s = claim2.state;

    // Passo 3: abrir 1º pacote na Loja (recompensa inclui 1 pack Bronze no estoque)
    const opened = U.openStorePack(s, 'BRONZE', DAY_1);
    expect(opened.ok).toBe(true);
    s = opened.state;
    const bronzeBefore = s.unopenedPacks.BRONZE ?? 0;
    const claim3 = U.claimDebutStep(s, 'first-pack', DAY_1);
    expect(claim3.ok).toBe(true);
    expect(claim3.state.unopenedPacks.BRONZE).toBe(bronzeBefore + 1);
    s = claim3.state;

    // Passo 4: 1º movimento no Mercado
    const listing = s.market.listings.find((l) => !l.isUserListing)!;
    const bid = U.placeMarketBid(s, listing.id, U.minNextBid(listing));
    expect(bid.ok).toBe(true);
    s = bid.state;
    const claim4 = U.claimDebutStep(s, 'first-market-sbc', DAY_1);
    expect(claim4.ok).toBe(true);
    s = claim4.state;

    // Passo 5: 1ª partida online (Division Rivals)
    s = recordMatch(s, fakeMatch('RIVALS', true, 'rv-1'), { lines: [], now: DAY_1 }).state;
    const prataBefore = s.unopenedPacks.OURO_RMR ?? 0;
    const claim5 = U.claimDebutStep(s, 'first-rivals', DAY_1);
    expect(claim5.ok).toBe(true);
    // Segundo pack ganho no mesmo dia: num clube novo ele fica a caminho, e chega no dia marcado.
    expect(U.packsOnTheWay(claim5.state, DAY_1).map((p) => p.id)).toEqual(['OURO_RMR']);
    expect(U.releasePacks(claim5.state, U.packsOnTheWay(claim5.state, DAY_1)[0].at).unopenedPacks.OURO_RMR).toBe(prataBefore + 1);

    const finished = U.getDebutTrail(claim5.state);
    expect(finished.allClaimed).toBe(true);
    expect(finished.claimedCount).toBe(5);
    expect(finished.nextStep).toBeNull();
  });
});

describe('Central Unificada de Objetivos', () => {
  it('registra progresso diário, semanal e de marcos, resgata sem duplicar e reseta por período', () => {
    let s = newClub(22);

    // Ajuste no elenco conclui obj-d-club
    s = U.setCoach(s, 'zews').state;
    // 1 vitória em Squad Battles conclui obj-d-play e obj-d-win
    s = recordMatch(s, fakeMatch('SQUAD_BATTLE', true, 'm-sb-1'), { lines: [], now: DAY_1 }).state;

    const listDay1 = U.getObjectives(s, DAY_1);
    const playObj = listDay1.find((o) => o.id === 'obj-d-play')!;
    const winObj = listDay1.find((o) => o.id === 'obj-d-win')!;
    const clubObj = listDay1.find((o) => o.id === 'obj-d-club')!;
    expect(playObj.claimable).toBe(true);
    expect(winObj.claimable).toBe(true);
    expect(clubObj.claimable).toBe(true);

    // Resgate individual + bloqueio de resgate duplicado
    const coinsBefore = s.utCoins;
    const xpBefore = U.getSeasonPass(s, DAY_1).xp;
    const r1 = U.claimObjective(s, 'obj-d-play', DAY_1);
    expect(r1.ok).toBe(true);
    expect(r1.state.utCoins).toBe(coinsBefore + playObj.coins);
    expect(U.getSeasonPass(r1.state, DAY_1).xp).toBe(xpBefore + playObj.xp);
    expect(U.claimObjective(r1.state, 'obj-d-play', DAY_1).ok).toBe(false);

    // Resgatar tudo restante
    const rAll = U.claimAllObjectives(r1.state, DAY_1);
    expect(rAll.ok).toBe(true);
    expect(U.getObjectives(rAll.state, DAY_1).filter((o) => o.claimable).length).toBe(0);
    s = rAll.state;

    // 2 movimentos no mercado concluem obj-w-market
    const [l1, l2] = s.market.listings.filter((l) => !l.isUserListing);
    s = U.placeMarketBid(s, l1.id, U.minNextBid(l1)).state;
    s = U.placeMarketBid(s, l2.id, U.minNextBid(l2)).state;
    const marketObj = U.getObjectives(s, DAY_1).find((o) => o.id === 'obj-w-market')!;
    expect(marketObj.claimable).toBe(true);
    s = U.claimObjective(s, 'obj-w-market', DAY_1).state;

    // Virada de dia: diários zeram, semanais continuam resgatados
    const day2List = U.getObjectives(s, DAY_2);
    expect(day2List.find((o) => o.id === 'obj-d-play')!.claimed).toBe(false);
    expect(day2List.find((o) => o.id === 'obj-d-play')!.current).toBe(0);
    expect(day2List.find((o) => o.id === 'obj-w-market')!.claimed).toBe(true);

    // Marco permanente de 10 vitórias
    s = { ...s, record: { wins: 10, losses: 2 } };
    const m10 = U.getObjectives(s, DAY_2).find((o) => o.id === 'obj-m-wins-10')!;
    expect(m10.claimable).toBe(true);
    s = U.claimObjective(s, 'obj-m-wins-10', DAY_2).state;

    // Virada de semana: semanais zeram, marco permanente continua resgatado
    const nextWeekList = U.getObjectives(s, NEXT_WEEK);
    expect(nextWeekList.find((o) => o.id === 'obj-w-market')!.claimed).toBe(false);
    expect(nextWeekList.find((o) => o.id === 'obj-m-wins-10')!.claimed).toBe(true);
  });

  it('preserva campos válidos e remove campos quebrados na hidratação', () => {
    const valid = U.claimDebutStep(newClub(), 'squad-chem', DAY_1).state;
    const copy = structuredClone(valid);
    dropBrokenFields(copy);
    expect(copy.debutTrail?.claimed).toEqual(['squad-chem']);

    const broken = structuredClone(valid) as unknown as Record<string, unknown>;
    broken.debutTrail = { claimed: [123] };
    broken.objectives = { day: 42 };
    dropBrokenFields(broken as unknown as U.UtState);
    expect(broken.debutTrail).toBeUndefined();
    expect(broken.objectives).toBeUndefined();
  });
});

describe('i18n de Onboarding e Objetivos nos 10 idiomas', () => {
  const catalogs = { 'pt-BR': ptBR, 'pt-PT': ptPT, en, es, fr, de, ru, 'zh-CN': zhCN, ja, kk };
  const keys = Object.keys(ptBR).filter((k) => k.startsWith('ut.debut.') || k.startsWith('ut.objectives.'));

  it('todas as chaves novas existem nos 10 idiomas e estão preenchidas', () => {
    expect(keys.length).toBeGreaterThanOrEqual(50);
    for (const [locale, cat] of Object.entries(catalogs)) {
      const record = cat as Record<string, string>;
      for (const key of keys) {
        expect(record[key], `${locale} missing ${key}`).toBeTruthy();
      }
    }
  });
});
