// O que a análise do elenco deixou valendo. "Você fica" é palavra dada: vender quem ouviu, ou dar a vaga dele a quem
// chegou depois, quebra a promessa na frente do grupo. "Procurar outro" manda o mercado atrás da função.
import type { PlayerRole } from '../../../types.ts';
import { addNote } from '../diary.ts';
import { absWeek, getUserClub, pushInbox, shiftChemistry, startersOf } from '../shared.ts';
import { shiftBonds } from '../story/people.ts';
import type { FmCareerState } from '../types.ts';
import { activePromises, breakWord, getSquadHierarchy, RIPPLE } from './lockerRoom.ts';
import { findPlayer, getDepth, withDepth } from './state.ts';
import { BROKEN_WILL } from './valuation.ts';

// ─── A palavra ───────────────────────────────────────────────────────────────

/** O que quem ouviu "fica" ganha na hora, e o que o grupo ganha quando a palavra chega inteira ao fim. */
export const STAY = { morale: 5, kept: { bond: 8, chemistry: 2 } } as const;

/** Última semana absoluta em que a vaga dele está garantida. null para quem não ouviu, ou quando o prazo já passou. */
export function stayUntil(state: FmCareerState, playerId: string): number | null {
  const first = getDepth(state).firstDay;
  return first?.word.includes(playerId) && absWeek(state) <= first.until ? first.until : null;
}

export interface StayToll {
  nick: string;
  until: number;
  /** Moral de cada um que fica. Os amigos dele sentem um pouco mais. */
  morale: number;
  chemistry: number;
  /** Vontade que some de todo jogador que o clube procurar, por um ano. */
  will: number;
}
/** O que quebrar a palavra custa, antes de quebrar. null quando não há palavra. */
export function stayToll(state: FmCareerState, playerId: string): StayToll | null {
  const until = stayUntil(state, playerId);
  const player = until === null ? undefined : getUserClub(state).players.find((p) => p.id === playerId);
  return player ? { nick: player.nick, until: until!, ...RIPPLE[getSquadHierarchy(state)[playerId].rank], will: BROKEN_WILL } : null;
}

/** Saiu, ou perdeu a vaga, com a palavra valendo. `heir` é quem ficou com a vaga. Sem palavra, o mesmo estado. */
export function breakStay(state: FmCareerState, playerId: string, heir: string | null): FmCareerState {
  const toll = stayToll(state, playerId);
  if (!toll) return state;
  const { nick } = toll;
  const first = getDepth(state).firstDay!;
  const told = withDepth(state, { firstDay: { ...first, word: first.word.filter((id) => id !== playerId), broke: { nick, sold: !heir } } });
  return pushInbox(breakWord(told, playerId, 'FICAR', 'primeiro-dia'), {
    from: 'JOGADOR', senderName: nick, playerId, subject: 'Você disse que eu ficava', link: heir ? 'ELENCO' : 'MERCADO', choices: [],
    body: heir ? `Você garantiu a minha vaga. Agora ela é de ${heir}. O grupo inteiro ouviu a mesma promessa.`
      : 'Você garantiu que eu ficava, e estou de saída. O grupo inteiro ouviu a mesma promessa.',
  });
}

/**
 * Fim de semana: quem ouviu "fica" e viu alguém que chegou depois jogar na função dele cobra. No prazo, a palavra
 * cumprida volta como confiança.
 */
export function settleStay(state: FmCareerState): FmCareerState {
  const first = getDepth(state).firstDay;
  if (!first?.word.length) return state;
  const { players } = getUserClub(state);
  const newcomers = startersOf(getUserClub(state)).filter((p) => !(p.id in first.calls));
  let next = state;
  for (const p of players) {
    // Quem pediu para parar sabia que alguém ia jogar no lugar.
    const resting = activePromises(state, p.id).some((x) => x.kind === 'VOLTA');
    const heir = !p.isStarter && !resting && first.starters.includes(p.id) ? newcomers.find((x) => x.role === p.role) : undefined;
    if (heir) next = breakStay(next, p.id, heir.nick);
  }
  if (absWeek(state) < first.until) return next;
  const now = getDepth(next).firstDay!;
  const kept = now.word.filter((id) => players.some((p) => p.id === id));
  next = withDepth(next, { firstDay: { ...now, word: [] } });
  if (!kept.length) return next;
  return addNote(shiftBonds(shiftChemistry(next, STAY.kept.chemistry, 'PALAVRA'), Object.fromEntries(kept.map((id) => [id, STAY.kept.bond])), { code: 'FICOU' }), { code: 'STAY_KEPT', delta: kept.length });
}

// ─── A busca ─────────────────────────────────────────────────────────────────

export interface Hunt { role: PlayerRole; id: string; nick: string }
/** Funções que a análise mandou procurar e que ainda não têm dono novo. Acabam no prazo da palavra. */
export function huntsOf(state: FmCareerState): Hunt[] {
  const first = getDepth(state).firstDay;
  if (!first || first.day === null || absWeek(state) > first.until) return [];
  const newcomers = startersOf(getUserClub(state)).filter((p) => !(p.id in first.calls));
  return first.starters.flatMap((id): Hunt[] => {
    const player = first.calls[id] === 'FICA' ? undefined : findPlayer(state, id)?.player;
    return player && !newcomers.some((p) => p.role === player.role) ? [{ role: player.role, id, nick: player.nick }] : [];
  });
}
