// Recompensa de quem já jogava antes da v3. O save antigo só é olhado (existe ou não): nunca é alterado nem apagado.
// Sem conta sai só o item visual, porque o save local pode ser forjado. O pack depende do servidor, que entrega uma vez
// por conta (server/veteran-reward.ts).
import { readSave, writeSave } from './storage.ts';
import type { SaveStorage } from './storage.ts';
import { getUtCosmetic, grantCosmetic } from './ut/cosmetics.ts';
import { getUtPack } from './ut/store.ts';
import type { UtPackId, UtState } from './ut/types.ts';

export const VETERAN_SAVE_KEY = 'rtm-v3-veteran';
export const VETERAN_COSMETIC_ID = 'luva-pioneiro';
const ACCOUNT_TOKEN_KEY = 'rtm-acct-token-v1';
/** Carreira (cinco slots), Manager, Road to Pro e Ultimate da versão anterior. */
export const LEGACY_SAVE_KEYS = [
  'rtm-career-v1', 'rtm-career-v1__s2', 'rtm-career-v1__s3', 'rtm-career-v1__s4', 'rtm-career-v1__s5',
  'rtm-manager-v1', 'rtm-rtp-v1', 'rtm-rtp-legacy-v1', 'rtm-ultimate-v1',
];

/**
 * LOGIN: falta entrar na conta. PENDENTE: falta o servidor responder. PRONTO: ganho, esperando o clube do Ultimate.
 * ENTREGUE: já no clube. OUTRO_APARELHO: a conta já recebeu em outro lugar. SEM_DIREITO: conta criada depois da v3.
 */
export type VeteranPack = 'LOGIN' | 'PENDENTE' | 'PRONTO' | 'ENTREGUE' | 'OUTRO_APARELHO' | 'SEM_DIREITO';

export interface VeteranState {
  version: 1;
  /** Identifica este navegador no servidor. Repetir o pedido com ele não duplica nem perde o pack. */
  claimId: string;
  /** O aviso já foi fechado. */
  seen: boolean;
  /** Tem direito ao item visual. */
  item: boolean;
  pack: VeteranPack;
  packId: UtPackId | null;
}

export type VeteranAnswer =
  | { kind: 'RESPOSTA'; veteran: boolean; pack: boolean; packId: string }
  /** Sem sessão, ou sessão vencida. */
  | { kind: 'LOGIN' }
  /** Rede, servidor fora ou corte ainda não configurado: vale tentar de novo. */
  | { kind: 'FALHA' };

const browser = (): SaveStorage | null => {
  try {
    return (globalThis as { localStorage?: SaveStorage }).localStorage ?? null;
  } catch {
    return null;
  }
};
const has = (storage: SaveStorage | null, key: string): boolean => {
  try {
    return !!storage?.getItem(key);
  } catch {
    return false;
  }
};

export const createVeteran = (item: boolean, pack: VeteranPack): VeteranState => ({
  version: 1, claimId: globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`,
  seen: false, item, pack, packId: null,
});

/** null para quem nunca jogou a versão anterior neste navegador. */
export function loadVeteran(storage: SaveStorage | null = browser()): VeteranState | null {
  if (!storage) return null;
  const saved = readSave<VeteranState>(VETERAN_SAVE_KEY, (v) => v.version === 1 && typeof v.claimId === 'string' && typeof v.pack === 'string', storage);
  if (saved) return saved;
  const played = LEGACY_SAVE_KEYS.some((k) => has(storage, k));
  const account = has(storage, ACCOUNT_TOKEN_KEY);
  return played || account ? createVeteran(played, account ? 'PENDENTE' : 'LOGIN') : null;
}

export const saveVeteran = (state: VeteranState, storage?: SaveStorage): boolean => writeSave(VETERAN_SAVE_KEY, state, storage);

export function applyVeteranAnswer(state: VeteranState, answer: VeteranAnswer): VeteranState {
  if (state.pack !== 'PENDENTE' || answer.kind === 'FALHA') return state;
  if (answer.kind === 'LOGIN') return { ...state, pack: 'LOGIN' };
  if (!answer.veteran) return { ...state, pack: 'SEM_DIREITO' };
  if (!answer.pack) return { ...state, item: true, pack: 'OUTRO_APARELHO' };
  const pack = getUtPack(answer.packId as UtPackId);
  // Pack que esta versão não conhece fica pendente, em vez de sumir.
  return pack ? { ...state, item: true, pack: 'PRONTO', packId: pack.id } : { ...state, item: true };
}

/** Põe no clube o que já foi ganho. Repetir devolve as mesmas referências. */
export function deliverVeteran(ut: UtState, state: VeteranState): { ut: UtState; veteran: VeteranState } {
  const dressed = state.item ? grantCosmetic(ut, VETERAN_COSMETIC_ID) : ut;
  if (state.pack !== 'PRONTO' || !state.packId) return { ut: dressed, veteran: state };
  const veteran: VeteranState = { ...state, pack: 'ENTREGUE' };
  // O clube também lembra: se a aba fechar entre as duas gravações, o pack não entra de novo.
  if (dressed.veteranClaim === state.claimId) return { ut: dressed, veteran };
  const { unopenedPacks } = dressed;
  return {
    ut: { ...dressed, veteranClaim: state.claimId, unopenedPacks: { ...unopenedPacks, [state.packId]: (unopenedPacks[state.packId] ?? 0) + 1 } }, veteran,
  };
}

export const veteranCosmetic = () => getUtCosmetic(VETERAN_COSMETIC_ID)!;
