// Só para testes e simulação: alguém que senta, negocia pelo que pedem e assina.
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../types.ts';

const terms = (t: F.NegotiationTable) => t.counter ?? (t.stage === 'CLUBE' ? t.club : t.player);

/** Uma conversa até o fim. null se não deu em assinatura. */
export function deal(state: FmCareerState, playerId: string): FmCareerState | null {
  const size = F.getUserClub(state).players.length;
  let s = F.openTable(state, playerId);
  for (let i = 0; i < 12; i++) {
    const t = F.tableFor(s, playerId);
    if (!t) return null;
    if (t.status === 'ACORDO') {
      s = F.signTable(s, t.id);
      return F.getUserClub(s).players.length > size ? s : null;
    }
    const next = t.counter ? F.acceptCounter(s, t.id) : F.sendTerms(s, t.id, terms(t));
    if (next === s) return null;
    s = next;
  }
  return null;
}

/** Assina o próximo da lista (ou um nome certo), sem gastar mais do que `share` do caixa num nome só. */
export function signNext(state: FmCareerState, playerId?: string, share = 0.45): FmCareerState {
  const club = F.getUserClub(state);
  const open = F.openRoles(club);
  const list = playerId ? [playerId] : F.marketTargets(state)
    .filter((x) => !x.blocker && x.fits && open.includes(x.player.role) && (x.priceK?.[1] ?? 0) <= club.balanceK * share).map((x) => x.player.id);
  for (const id of list) {
    const next = deal(state, id);
    if (next) return next;
  }
  throw new Error(`ninguém assinou com ${club.name}`);
}
