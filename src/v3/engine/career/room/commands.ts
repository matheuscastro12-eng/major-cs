// O que o navegador pode pedir. Ele nunca manda a mesa pronta: manda a ordem, e o servidor a refaz no motor.
import { MAP_IDS } from '../../../data/maps.ts';
import type { MapId } from '../../../types.ts';
import { releasePlayer } from '../depth/selling.ts';
import { hireOrUpgradeStaff, negotiateContractRenewal, toggleStarterStatus } from '../market.ts';
import { setTrainingFocus } from '../playWeek.ts';
import { getUserClub } from '../shared.ts';
import type { FmCareerState, FmTrainingFocus, StaffRole } from '../types.ts';
import { reservedK } from './offers.ts';
import type { OfferDraft, OfferKind, OfferTerms, RoomOffer } from './offers.ts';
import { DUEL_STYLES, keepView, viewOf } from './state.ts';
import type { DuelOrders, DuelStyle, Room } from './state.ts';

export const TRAINING: readonly FmTrainingFocus[] = ['MAPA', 'UTILITARIO', 'RETAKE', 'MIRA', 'ANTI_ECO', 'DESCANSO'];
export const STAFF: readonly StaffRole[] = ['ASSISTENTE_TATICO', 'ANALISTA_DEMO', 'PSICOLOGO', 'OLHEIRO_CHEFE'];
const KINDS: readonly OfferKind[] = ['LANCE', 'LIVRE', 'MULTA', 'TROCA'];

export type RoomCommand =
  | { type: 'TITULAR' | 'DISPENSAR'; playerId: string }
  | { type: 'TREINO'; focus: FmTrainingFocus }
  | { type: 'RENOVAR'; playerId: string; salaryK: number; months: number }
  | { type: 'COMISSAO'; role: StaffRole }
  | { type: 'ORDENS'; orders: DuelOrders };
export type CommandRefusal = 'INVALIDO' | 'CAIXA' | 'SEM_EFEITO';

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const oneOf = <T>(list: readonly T[], v: unknown): T | undefined => list.find((x) => x === v);
const idOf = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 80 ? v : null);
const maps = (v: unknown): MapId[] => (Array.isArray(v) ? MAP_IDS.filter((id) => v.includes(id)).sort((a, b) => v.indexOf(a) - v.indexOf(b)) : []);

export const readOrders = (raw: unknown): DuelOrders => {
  const { bans, picks, style } = record(raw);
  return { bans: maps(bans), picks: maps(picks), style: oneOf<DuelStyle>(DUEL_STYLES, style) ?? 'PADRAO' };
};

/** Só passa o que está na lista, com os campos da lista. */
export function readCommand(raw: unknown): RoomCommand | null {
  const c = record(raw), playerId = idOf(c.playerId);
  switch (c.type) {
    case 'TITULAR': case 'DISPENSAR': return playerId ? { type: c.type, playerId } : null;
    case 'TREINO': { const focus = oneOf(TRAINING, c.focus); return focus ? { type: 'TREINO', focus } : null; }
    case 'RENOVAR': {
      const ok = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= max;
      return playerId && ok(c.salaryK, 5000) && ok(c.months, 36) ? { type: 'RENOVAR', playerId, salaryK: c.salaryK, months: c.months } : null;
    }
    case 'COMISSAO': { const role = oneOf(STAFF, c.role); return role ? { type: 'COMISSAO', role } : null; }
    case 'ORDENS': return { type: 'ORDENS', orders: readOrders(c.orders) };
    default: return null;
  }
}

/** A proposta que veio de fora, só com os campos que existem. Os limites são de offerBlocker. */
export function readDraft(raw: unknown): OfferDraft | null {
  const d = record(raw), t = record(d.terms), kind = oneOf(KINDS, d.kind);
  if (!kind) return null;
  const terms = { cashK: t.cashK, salaryK: t.salaryK, months: t.months, ...(kind === 'TROCA' && { giveIds: t.giveIds, wantIds: t.wantIds }) } as OfferTerms;
  return { kind, playerId: kind === 'TROCA' ? null : idOf(d.playerId), terms };
}

function obey(state: FmCareerState, c: Exclude<RoomCommand, { type: 'ORDENS' }>): FmCareerState {
  switch (c.type) {
    case 'TITULAR': return toggleStarterStatus(state, c.playerId);
    case 'DISPENSAR': return releasePlayer(state, c.playerId);
    case 'TREINO': return setTrainingFocus(state, c.focus);
    case 'RENOVAR': return negotiateContractRenewal(state, c.playerId, c.salaryK, c.months);
    case 'COMISSAO': return hireOrUpgradeStaff(state, c.role);
  }
}

export function runCommand(room: Room, offers: readonly RoomOffer[], seat: number, command: RoomCommand): { room: Room } | { refusal: CommandRefusal } {
  if (command.type === 'ORDENS') return { room: { ...room, seats: room.seats.map((s, i) => (i === seat ? { ...s, orders: command.orders } : s)) } };
  const before = viewOf(room, seat);
  const next = obey(before, command);
  if (next === before) return { refusal: 'SEM_EFEITO' };
  const { balanceK } = getUserClub(next);
  // O dinheiro que já está num lance não paga outra coisa.
  if (balanceK < getUserClub(before).balanceK && balanceK < reservedK(offers, seat)) return { refusal: 'CAIXA' };
  return { room: keepView(room, seat, next) };
}
