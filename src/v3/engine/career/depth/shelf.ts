// Quem o clube rival já deixou de lado: ele ouve proposta, cede no preço e não renova. Nasce com a carreira e vale na primeira temporada.
import type { BenchedPlayer, BenchReason } from '../../../data/marketNow.ts';
import { marketBuyoutK } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { getUserClub } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { getDepth, withDepth } from './state.ts';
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

/** Já foi embora do nosso time: joga até o mês fechar, e sem contrato não há o que renovar, vender ou trocar. */
export const hasLeft = (player: RealPlayer): boolean => !player.loan && player.contractMonths <= 0;

/**
 * Os clubes com o contrato curto de quem está de saída, e o aviso de cada nome da lista que joga em algum deles. No clube
 * rival ainda dá para levar antes do fim do mês; no da pessoa, ele já saiu e só cumpre o que falta.
 */
export function openShelf(clubs: RealClub[], list: readonly BenchedPlayer[], userId: string): { clubs: RealClub[]; shelf: Record<string, ShelfNote> } {
  const notes = new Map(list.map((n) => [n.playerId, n]));
  const shelf: Record<string, ShelfNote> = {};
  if (!notes.size) return { clubs, shelf };
  const read = (club: RealClub) => (p: RealPlayer): RealPlayer => {
    const note = notes.get(p.id);
    if (!note) return p;
    shelf[p.id] = { clubId: club.id, since: note.since, reason: note.reason };
    const contractMonths = club.id === userId ? 0 : LAST_MONTHS;
    return note.reason === 'SAINDO' ? { ...p, contractMonths, buyoutK: marketBuyoutK(p.overall, p.potential, contractMonths, p.salaryK) } : p;
  };
  return { clubs: clubs.map((c) => (c.players.some((p) => notes.has(p.id)) ? { ...c, players: c.players.map(read(c)) } : c)), shelf };
}

const noteOf = (state: FmCareerState, player: RealPlayer): ShelfNote | null => {
  const note = getDepth(state).shelf[player.id];
  return note && state.season === 1 && note.clubId === player.clubId ? note : null;
};
/** O que o clube dele já avisou. null: o clube conta com ele, ele é nosso, trocou de clube ou a primeira temporada passou. */
export const shelfOf = (state: FmCareerState, player: RealPlayer): ShelfNote | null => (player.clubId === state.userClubId ? null : noteOf(state, player));
/** O que o nosso clube já tinha decidido sobre ele quando a pessoa chegou. Vale até ela decidir. */
export const inheritedNote = (state: FmCareerState, player: RealPlayer): ShelfNote | null => (player.clubId === state.userClubId ? noteOf(state, player) : null);

/** Quem a pessoa encontra no elenco já com o destino decidido. Quem foi embora vem primeiro. */
export const inheritedNotes = (state: FmCareerState): { player: RealPlayer; note: ShelfNote }[] =>
  getUserClub(state).players.flatMap((player) => { const note = noteOf(state, player); return note ? [{ player, note }] : []; })
    .sort((a, b) => Number(hasLeft(b.player)) - Number(hasLeft(a.player)));

/** A pessoa decidiu: o que o clube tinha dito antes dela não vale mais. Quem já foi embora continua de saída. */
export function closeInherited(state: FmCareerState): FmCareerState {
  const { shelf } = getDepth(state);
  const kept = Object.entries(shelf).filter(([, note]) => note.clubId !== state.userClubId || note.reason === 'SAINDO');
  return kept.length === Object.keys(shelf).length ? state : withDepth(state, { shelf: Object.fromEntries(kept) });
}
