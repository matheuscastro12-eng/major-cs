// O álbum: uma página por clube, com os cinco titulares dele. Só lê o que o clube já tem: não guarda nada nem paga nada.
import { PLAYER_ROLES, REAL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { PlayerRole } from '../../types.ts';
import { getUtTemplate } from './cards.ts';
import { computeCsChemistry } from './chemistry.ts';
import { getActiveSquad } from './club.ts';
import { evenPoints, squadPower } from './coaching.ts';
import { powerContext } from './power.ts';
import type { UtCard, UtCardTemplate, UtResult, UtSquad, UtState } from './types.ts';

export interface AlbumSlot {
  role: PlayerRole;
  /** A edição mais comum: é ela que falta quando `mine` é null. */
  base: UtCardTemplate;
  /** A melhor carta deste jogador no clube, de qualquer edição. */
  mine: UtCard | null;
}
export interface AlbumPage {
  club: RealClub;
  /** Na ordem das vagas do quinteto. */
  slots: AlbumSlot[];
  have: number;
}

export const ALBUM_SLOTS = PLAYER_ROLES.length;

/** Os cinco de cada clube, uma vez só: o catálogo não muda com o jogo aberto. */
const PAGES = REAL_CLUBS.map((club) => ({
  club,
  bases: PLAYER_ROLES.flatMap((role) => {
    const player = club.players.find((p) => p.isStarter && !p.academy && p.role === role);
    return (player && getUtTemplate(`base-${player.id}`)) ?? [];
  }),
}));

function pageOf({ club, bases }: (typeof PAGES)[number], best: Map<string, UtCard>): AlbumPage {
  const slots = bases.map((base): AlbumSlot => ({ role: base.role, base, mine: best.get(`${club.id}|${base.playerId}`) ?? null }));
  return { club, slots, have: slots.filter((s) => s.mine).length };
}

function bestCards(cards: UtCard[]): Map<string, UtCard> {
  const best = new Map<string, UtCard>();
  for (const card of cards) {
    // Lenda é o jogador de outro ano: vale pelo time dela, e não por este.
    const key = `${card.realClubId}|${card.playerId}`, now = best.get(key);
    if (!now || card.overall > now.overall) best.set(key, card);
  }
  return best;
}

/** Todas as páginas: a mais perto de fechar primeiro, no empate o clube mais bem colocado, e as fechadas por último. */
export function albumPages(state: Pick<UtState, 'clubCards'>): AlbumPage[] {
  const best = bestCards(state.clubCards), closed = (p: AlbumPage) => Number(p.have === p.slots.length);
  return PAGES.map((p) => pageOf(p, best)).sort((a, b) => closed(a) - closed(b) || b.have - a.have || a.club.vrsRank - b.club.vrsRank);
}

/** A página em que esta carta entra. null para lenda, agente livre e quem não é titular do clube. */
export function albumPageOf(state: Pick<UtState, 'clubCards'>, card: Pick<UtCard, 'playerId' | 'realClubId'>): AlbumPage | null {
  const page = PAGES.find((p) => p.club.id === card.realClubId && p.bases.some((b) => b.playerId === card.playerId));
  return page ? pageOf(page, bestCards(state.clubCards)) : null;
}

/** O que os cinco desta página valem juntos em campo. Quem falta entra pela edição mais comum. */
export interface AlbumWorth {
  /** Entrosamento e idioma do quinteto, 0..33. */
  chemistry: number;
  /** Pontos de chance num jogo parelho contra o quinteto de hoje. null com vaga aberta. */
  points: number | null;
}
export function albumWorth(state: UtState, page: AlbumPage, now = Date.now()): AlbumWorth {
  const five = page.slots.map((s): UtCard => s.mine ?? { ...s.base, id: s.base.templateId, serial: '', quickSellCoins: 0 });
  const today = getActiveSquad(state), context = powerContext(state, now);
  return {
    chemistry: computeCsChemistry(five, context).total,
    points: today.length < ALBUM_SLOTS ? null : evenPoints(squadPower(five, context) - squadPower(today, context)),
  };
}

/** A página fechada vira o quinteto do clube, cada um na função dele. */
export function fieldAlbumPage(state: UtState, clubId: string): UtResult {
  const page = albumPages(state).find((p) => p.club.id === clubId);
  if (state.liveMatch) return { state, ok: false, message: 'Termine a partida antes de mexer no quinteto.' };
  if (!page || page.have < ALBUM_SLOTS) return { state, ok: false, message: 'Falta carta para alguma função.' };
  const squad = Object.fromEntries(page.slots.map((s) => [s.role, s.mine!.id])) as UtSquad;
  return { state: { ...state, activeSquad: squad }, ok: true, message: `Os cinco da página ${page.club.name} são titulares.` };
}
