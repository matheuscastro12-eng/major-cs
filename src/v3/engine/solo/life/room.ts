// O vestiário do atleta: quem divide o servidor com ele hoje, o jeito de cada pessoa e quanto essa relação entra em campo.
import { getClubById, REAL_CLUBS } from '../../../data/realTeams.ts';
import type { RealPlayer, RegionId } from '../../../data/realTeams.ts';
import { SEASON_WEEKS } from '../../../data/tournaments.ts';
import type { PlayerRole } from '../../../types.ts';
import { clamp } from '../../career.ts';
import { hash01 } from '../../career/depth/state.ts';
import { personOf } from '../../career/story/people.ts';
import type { Person, Temper } from '../../career/story/types.ts';
import type { SoloCareerState, SoloEffects } from '../types.ts';
import { academyFive } from '../youths.ts';
import type { SoloLife, SoloLifeNote } from './types.ts';

const EMPTY: SoloLife = { scene: null, pacts: [], bonds: {}, notes: [], seen: {} };
/** Save antigo não tem vida guardada: vale a que ainda não começou. */
export const lifeOf = (state: Pick<SoloCareerState, 'life'>): SoloLife => state.life ?? EMPTY;
export const withLife = (state: SoloCareerState, change: Partial<SoloLife>): SoloCareerState => ({ ...state, life: { ...lifeOf(state), ...change } });
export const lifeWeek = ({ season, week }: Pick<SoloCareerState, 'season' | 'week'>): number => (season - 1) * SEASON_WEEKS + week;

/** Como puxar a conversa. */
export type SoloTone = 'APOIAR' | 'COBRAR' | 'APRENDER' | 'RESENHA';
export const SOLO_TONES: SoloTone[] = ['APOIAR', 'COBRAR', 'APRENDER', 'RESENHA'];

export type SoloPersonKind = 'COACH' | 'IGL' | 'COLEGA' | 'AMIGO';
export interface SoloRoomPerson {
  id: string;
  nick: string;
  kind: SoloPersonKind;
  role?: PlayerRole;
  /** Clube da camisa. null na fila. */
  clubId: string | null;
  person: Person;
  /** 0..100. A do coach é a confiança dele. */
  bond: number;
  /** A última cena com esta pessoa. */
  note: SoloLifeNote | null;
}

// Nomes inventados. O clube real não empresta o técnico dele para uma história de ficção.
const COACHES: Record<RegionId, string[]> = {
  'BR/SA': ['Márcio Tavares', 'Beto Nogueira', 'Dani Queiroz', 'Rui Sampaio', 'Lucas Ferraz', 'Nico Ibarra'],
  EU: ['Mikkel Dahl', 'Jonas Weber', 'Pawel Zieba', 'Elias Lindqvist', 'Hugo Marchand', 'Robin de Wit'],
  CIS: ['Anton Belov', 'Sasha Melnyk', 'Timur Akhmetov', 'Misha Orlov', 'Zhenya Koval', 'Daniyar Seitov'],
  NA: ['Kyle Barrow', 'Jordan Pike', 'Sam Whitaker', 'Alex Trudeau', 'Casey Moran', 'Drew Colton'],
  ASIA: ['Bat Erdene', 'Lin Zhao', 'Kenji Mori', 'Ash Nolan', 'Min Seo', 'Riley Hart'],
};
const COACH_TEMPERS: Temper[] = ['LIDER', 'CASCUDO', 'METODICO', 'ESQUENTADO', 'CALADO'];
const FRIENDS = ['Bia da lan', 'Juca da lan', 'Teca da lan'];

const officially = ({ contract, coachTrust }: SoloCareerState, need: number) => !!contract && contract.rolePromise !== 'ACADEMIA' && coachTrust >= need;
/** A mesma linha do motor: abaixo dela, quem tem contrato joga com a base. */
const NEED = { ACADEMIA: 101, RESERVA: 58, ROTACAO: 45, TITULAR: 28, ESTRELA: 15 } as const;
export const playsOfficial = (state: SoloCareerState): boolean => !!state.contract && officially(state, NEED[state.contract.rolePromise]);

/** Toda relação começa perto do meio e não pesa em nada até alguém mexer nela. */
const startOf = (id: string) => 46 + Math.round(hash01(`${id}-atleta`) * 8);
export const bondWith = (state: SoloCareerState, id: string): number => (id.startsWith('coach-') ? state.coachTrust : lifeOf(state).bonds[id] ?? startOf(id));

const lastNote = (state: SoloCareerState, id: string) => lifeOf(state).notes.find((n) => n.facts.playerId === id) ?? null;

function coachOf(state: SoloCareerState): SoloRoomPerson | null {
  const club = state.contract && getClubById(state.contract.clubId);
  if (!club) return null;
  const id = `coach-${club.id}`, luck = (topic: string) => hash01(`${state.seed}-${id}-${topic}`), names = COACHES[club.region];
  return {
    id, kind: 'COACH', clubId: club.id, nick: names[Math.floor(luck('nome') * names.length)], bond: state.coachTrust, note: lastNote(state, id),
    person: { temper: COACH_TEMPERS[Math.floor(luck('jeito') * COACH_TEMPERS.length)], ambition: 'TITULO', nerve: 'PALAVRA' },
  };
}

/** Os quatro que dividem o servidor com ele hoje. Na fila, dois que sempre aparecem na mesma hora. */
function matesOf(state: SoloCareerState): RealPlayer[] {
  const { contract, player, season, seed } = state;
  const club = contract && getClubById(contract.clubId);
  if (club) return (playsOfficial(state) ? club.players.filter((p) => p.isStarter) : academyFive(club, season, seed)).filter((p) => p.role !== player.role);
  const near = REAL_CLUBS.filter((c) => c.region === player.region);
  return academyFive(near[seed % near.length], 1, seed).filter((p) => p.role !== player.role).slice(0, 2);
}

/** Quem está em volta hoje: o coach, quem chama o jogo e os outros. Sem clube, a fila e o amigo da lan. */
export function getSoloRoom(state: SoloCareerState): SoloRoomPerson[] {
  const clubId = state.contract?.clubId ?? null;
  const coach = coachOf(state);
  const mates = matesOf(state).map((p): SoloRoomPerson => ({
    id: p.id, nick: p.nick, role: p.role, clubId, kind: clubId && p.role === 'IGL' ? 'IGL' : 'COLEGA', person: personOf(p), bond: bondWith(state, p.id), note: lastNote(state, p.id),
  })).sort((a, b) => Number(b.kind === 'IGL') - Number(a.kind === 'IGL'));
  const friend: SoloRoomPerson = {
    id: 'amigo-lan', kind: 'AMIGO', clubId: null, nick: FRIENDS[state.seed % FRIENDS.length], person: { temper: 'GOZADOR', ambition: 'CASA', nerve: 'PALAVRA' },
    bond: bondWith(state, 'amigo-lan'), note: lastNote(state, 'amigo-lan'),
  };
  return [...(coach ? [coach] : []), ...mates, ...(clubId ? [] : [friend])];
}

/** Muda a relação com várias pessoas. A do coach é a confiança, e anda pelos efeitos. */
export function shiftSoloBonds(state: SoloCareerState, ids: string[], by: number, [low, high]: [number, number] = [0, 100]): SoloCareerState {
  const moved = ids.filter((id) => !id.startsWith('coach-')).flatMap((id) => {
    const now = bondWith(state, id);
    // O jogo aproxima ou afasta até certo ponto. Dali em diante, só conversa.
    const to = by > 0 ? Math.max(now, Math.min(high, now + by)) : Math.min(now, Math.max(low, now + by));
    return to === now ? [] : [[id, to] as const];
  });
  return moved.length ? withLife(state, { bonds: { ...lifeOf(state).bonds, ...Object.fromEntries(moved) } }) : state;
}

/** Força que cada ponto de relação acima (ou abaixo) do começo dá aos colegas. Quem chama o jogo vale por dois. */
const ROOM_WEIGHT = 0.02;
/** Quanto o vestiário soma na força de cada colega. Zero para quem nunca mexeu em nada. */
export function roomForm(state: SoloCareerState): number {
  const { bonds } = lifeOf(state);
  if (!Object.keys(bonds).length) return 0;
  let sum = 0, weight = 0;
  for (const p of matesOf(state)) {
    const w = p.role === 'IGL' ? 2 : 1;
    weight += w;
    if (p.id in bonds) sum += (bonds[p.id] - startOf(p.id)) * w;
  }
  return weight ? (sum / weight) * ROOM_WEIGHT : 0;
}

// ─── Puxar conversa ──────────────────────────────────────────────────────────

/** Como cada jeito recebe cada tom: 2 acerta em cheio, −1 pisa no calo. */
const HEARS: Record<Temper, Record<SoloTone, -1 | 0 | 1 | 2>> = {
  LIDER: { APOIAR: 0, COBRAR: 1, APRENDER: 2, RESENHA: 0 },
  CASCUDO: { APOIAR: -1, COBRAR: 2, APRENDER: 1, RESENHA: 0 },
  ESTRELA: { APOIAR: 2, COBRAR: -1, APRENDER: 1, RESENHA: 0 },
  PRODIGIO: { APOIAR: 2, COBRAR: -1, APRENDER: 0, RESENHA: 1 },
  CALADO: { APOIAR: 1, COBRAR: -1, APRENDER: 2, RESENHA: 0 },
  ESQUENTADO: { APOIAR: 1, COBRAR: -1, APRENDER: 0, RESENHA: 2 },
  METODICO: { APOIAR: 0, COBRAR: 1, APRENDER: 2, RESENHA: -1 },
  GOZADOR: { APOIAR: 1, COBRAR: -1, APRENDER: 0, RESENHA: 2 },
};
const BOND_BY = { [-1]: -7, 0: 1, 1: 5, 2: 9 } as const;
const COACH_BY = { [-1]: -3, 0: 0, 1: 2, 2: 3 } as const;
/** O que a pessoa mais quer ouvir de você. */
export const wantsOf = ({ person }: SoloRoomPerson): SoloTone => SOLO_TONES.reduce((a, b) => (HEARS[person.temper][b] > HEARS[person.temper][a] ? b : a));
export const landsAs = ({ person }: SoloRoomPerson, tone: SoloTone) => HEARS[person.temper][tone];

export const canTalk = (state: SoloCareerState): boolean => !state.liveMatch && lifeOf(state).talkedAbsWeek !== lifeWeek(state);

/** O que a conversa mexe em você e no time. */
export function talkEffects(p: SoloRoomPerson, tone: SoloTone): { effects: SoloEffects; bond: number } {
  const heard = landsAs(p, tone);
  const team = p.kind === 'AMIGO' ? 0 : clamp(heard, -1, 2);
  const effects: SoloEffects = {
    APOIAR: { chemistry: team, morale: 1 }, COBRAR: { chemistry: team * 2 }, APRENDER: { xp: heard > 0 ? 30 : 10, fatigue: 2 }, RESENHA: { morale: heard < 0 ? 0 : 3, fatigue: -2, chemistry: Math.min(team, 1) },
  }[tone];
  return p.kind === 'COACH' ? { effects: { ...effects, coachTrust: COACH_BY[heard] }, bond: 0 } : { effects, bond: BOND_BY[heard] };
}
