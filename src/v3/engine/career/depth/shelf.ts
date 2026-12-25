// Quem o clube rival já deixou de lado: ele ouve proposta, cede no preço e não renova. Nasce com a carreira e vale na primeira temporada.
import type { BenchedPlayer, BenchReason } from '../../../data/marketNow.ts';
import { marketBuyoutK } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import type { FmCareerState } from '../types.ts';
import { getDepth } from './state.ts';
import type { ShelfNote } from './types.ts';

/** Quem já foi embora fica até o primeiro fechamento de mês. */
const LAST_MONTHS = 1;
/** Parte do preço de sempre que o clube pede por quem não quer mais. De quem está saindo, o contrato no fim já derruba o preço. */
export const SHELF_PRICE: Record<BenchReason, number> = { BANCO: 0.75, A_VENDA: 0.65, SAINDO: 1 };
/** Quanto estar fora dos planos pesa a favor de conversar. Só estar no banco pesa 15. */
export const SHELF_WILL = 20;
/** Cada degrau a menos no ranking pesa esta parte: melhor jogar um pouco abaixo do que não jogar. */
export const SHELF_DROP = 0.7;
/** Degraus que alguém de nível 80 ou mais aceita descer. */
export const REACH = { normal: 20, shelf: 30 };

/** Os clubes com o contrato curto de quem está de saída, e o aviso de cada nome da lista que joga em algum deles. */
export function openShelf(clubs: RealClub[], list: readonly BenchedPlayer[]): { clubs: RealClub[]; shelf: Record<string, ShelfNote> } {
  const notes = new Map(list.map((n) => [n.playerId, n]));
  const shelf: Record<string, ShelfNote> = {};
  if (!notes.size) return { clubs, shelf };
  const read = (club: RealClub) => (p: RealPlayer): RealPlayer => {
    const note = notes.get(p.id);
    if (!note) return p;
    shelf[p.id] = { clubId: club.id, since: note.since, reason: note.reason };
    return note.reason === 'SAINDO' ? { ...p, contractMonths: LAST_MONTHS, buyoutK: marketBuyoutK(p.overall, p.potential, LAST_MONTHS, p.salaryK) } : p;
  };
  return { clubs: clubs.map((c) => (c.players.some((p) => notes.has(p.id)) ? { ...c, players: c.players.map(read(c)) } : c)), shelf };
}

/** O que o clube dele já avisou. null: o clube conta com ele, ele é nosso, trocou de clube ou a primeira temporada passou. */
export function shelfOf(state: FmCareerState, player: RealPlayer): ShelfNote | null {
  const note = getDepth(state).shelf[player.id];
  return note && state.season === 1 && note.clubId === player.clubId && note.clubId !== state.userClubId ? note : null;
}
