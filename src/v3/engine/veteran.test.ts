import { describe, expect, it } from 'vitest';
import * as U from './ut/utEngine.ts';
import * as V from './veteran.ts';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}
const club = () => U.createUtState({ clubName: 'Teste', clubTag: 'TST', seed: 7 });
const packs = (s: U.UtState) => s.unopenedPacks.OURO_RMR ?? 0;
const won = { kind: 'RESPOSTA', veteran: true, pack: true, packId: 'OURO_RMR' } as const;

describe('recompensa de veterano no jogo', () => {
  it('quem nunca jogou não vê aviso, nem com saves da v3', () => {
    expect(V.loadVeteran(memory())).toBeNull();
    expect(V.loadVeteran(memory({ 'rtm-v3-ut': '{}', 'rtm-v3-manager': '{}', 'rtm-v3-profile': '{}' }))).toBeNull();
  });
  it.each(V.LEGACY_SAVE_KEYS)('%s rende só o item visual e continua intacto', (key) => {
    const store = memory({ [key]: '{"antigo":1}' });
    const v = V.loadVeteran(store)!;
    expect(v).toMatchObject({ item: true, pack: 'LOGIN', seen: false });
    V.saveVeteran(v, store);
    expect(store.data.get(key)).toBe('{"antigo":1}');
    const { ut } = V.deliverVeteran(club(), v);
    expect(U.ownsCosmetic(ut, V.VETERAN_COSMETIC_ID)).toBe(true);
    expect(packs(ut)).toBe(0);
  });
  it('com sessão da conta, espera o servidor e guarda o mesmo pedido', () => {
    const store = memory({ 'rtm-acct-token-v1': 't' });
    const v = V.loadVeteran(store)!;
    expect(v).toMatchObject({ item: false, pack: 'PENDENTE' });
    expect(v.claimId).toMatch(/^[a-z0-9-]{16,64}$/);
    V.saveVeteran(v, store);
    expect(V.loadVeteran(store)).toEqual(v);
  });
  it('falha mantém o pedido; as outras respostas decidem', () => {
    const v = V.createVeteran(true, 'PENDENTE');
    expect(V.applyVeteranAnswer(v, { kind: 'FALHA' })).toBe(v);
    expect(V.applyVeteranAnswer(v, { kind: 'LOGIN' }).pack).toBe('LOGIN');
    expect(V.applyVeteranAnswer(v, { ...won, veteran: false }).pack).toBe('SEM_DIREITO');
    expect(V.applyVeteranAnswer(v, { ...won, pack: false })).toMatchObject({ item: true, pack: 'OUTRO_APARELHO' });
    expect(V.applyVeteranAnswer(v, { ...won, packId: 'INVENTADO' }).pack).toBe('PENDENTE');
    expect(V.applyVeteranAnswer(v, won)).toMatchObject({ pack: 'PRONTO', packId: 'OURO_RMR' });
  });
  it('entrega o pack uma vez, mesmo se a segunda gravação se perder', () => {
    const ready = V.applyVeteranAnswer(V.createVeteran(true, 'PENDENTE'), won);
    const first = V.deliverVeteran(club(), ready);
    expect(packs(first.ut)).toBe(1);
    expect(first.veteran.pack).toBe('ENTREGUE');
    const again = V.deliverVeteran(first.ut, first.veteran);
    expect(again.ut).toBe(first.ut);
    expect(again.veteran).toBe(first.veteran);
    // O clube gravou, o registro da recompensa não.
    const replay = V.deliverVeteran(U.migrateUtState(structuredClone(first.ut)), ready);
    expect(packs(replay.ut)).toBe(1);
    expect(replay.veteran.pack).toBe('ENTREGUE');
  });
  it('as luvas equipam, aparecem na partida e não estão à venda', () => {
    expect(U.unlockUtCosmetic(club(), V.VETERAN_COSMETIC_ID).ok).toBe(false);
    const { ut } = V.deliverVeteran(club(), V.createVeteran(true, 'LOGIN'));
    expect(U.viewmodelCosmetics(U.equipUtCosmetic(ut, V.VETERAN_COSMETIC_ID).state)?.glove).toBeTruthy();
  });
});
