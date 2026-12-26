// O cargo do técnico: a passagem de agora, as que acabaram e quem o procura depois de uma demissão. Só leitura.
import { REAL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { hashSeed } from '../career.ts';
import { weekEvents } from './competition.ts';
import { getMarketWindow } from './depth/window.ts';
import { clubOffers } from './firstDay.ts';
import type { ClubOffer } from './firstDay.ts';
import { isAlive } from './formats.ts';
import { absWeek, getUserClub, rungOf } from './shared.ts';
import type { FmCareerState, FmStint } from './types.ts';

/** A passagem pelo clube de agora, até hoje. */
export function currentStint(state: FmCareerState): FmStint {
  const club = getUserClub(state);
  const { since: from, fromRank } = state.job ?? { since: 1, fromRank: REAL_CLUBS.find((c) => c.id === club.id)?.vrsRank ?? state.boardroom.startRank };
  return {
    clubId: club.id, name: club.name, from, to: absWeek(state), fromRank, toRank: club.vrsRank,
    wins: state.matchHistory.filter((m) => m.result === 'V').length, series: state.matchHistory.length,
    titles: (state.honours ?? []).filter((h) => h.place?.[1] === 1).map((h) => h.name),
  };
}

/** Taças da carreira inteira, em todos os clubes. */
export const careerTitles = (state: FmCareerState): number =>
  currentStint(state).titles.length + (state.past ?? []).reduce((sum, x) => sum + x.titles.length, 0);

/** Por que o clube ligou: viu uma taça, perde demais, é da mesma região, tem elenco acima do que pede ou só está por perto no ranking. */
export type JobReason = 'TACA' | 'CRISE' | 'REGIAO' | 'FOLGA' | 'PERTO';
export interface JobOffer extends ClubOffer {
  why: JobReason;
  /** O nome da taça, ou as derrotas nos últimos jogos. */
  fact: string;
}

const lossesOf = (club: RealClub) => club.form.filter((x) => x === 'D').length;
/** Quantos degraus do ranking separam o clube antigo de quem procura quem acabou de cair. */
const REACH = 25;

const asked = new WeakMap<FmCareerState, JobOffer[]>();
/** Três ou quatro clubes, cada um por um motivo. O mesmo save recebe sempre os mesmos. */
export function jobOffers(state: FmCareerState): JobOffer[] {
  let offers = asked.get(state);
  if (!offers) asked.set(state, (offers = state.fired ? readOffers(state) : []));
  return offers;
}

function readOffers(state: FmCareerState): JobOffer[] {
  const old = getUserClub(state), { titles } = currentStint(state);
  const left = new Set([old.id, ...(state.past ?? []).map((x) => x.clubId)]);
  // Quem está no meio de um campeonato de duas semanas, ou convidado para o Major que vem aí, não troca de técnico agora.
  const busy = new Set(weekEvents(state).filter((e) => e.second).flatMap(({ edition }) => edition.field.map((f) => f.clubId).filter((id) => isAlive(edition, id))));
  if (getMarketWindow(state.week).phase === 'TRAVADA') for (const id of state.majorInvites?.clubIds ?? []) busy.add(id);
  const free = clubOffers(state.clubs).filter(({ club }) => !busy.has(club.id) && !left.has(club.id) && (state.careerMode !== 'BRASIL_MAJOR' || club.region === old.region));
  const luck = ({ club }: ClubOffer) => (hashSeed(`${state.matchSalt ?? ''}-${old.id}-${absWeek(state)}-${club.id}`) % 100) / 100;
  /** Degraus abaixo do clube antigo. Negativo: acima dele. */
  const below = ({ club }: ClubOffer) => rungOf(club.vrsRank) - rungOf(old.vrsRank);
  const picked: JobOffer[] = [];
  const add = (why: JobReason, list: ClubOffer[], worst: (x: ClubOffer) => number, fact: (club: RealClub) => string = () => '') => {
    const [best] = list.filter((x) => !picked.some((p) => p.club.id === x.club.id)).map((x) => ({ x, cost: worst(x) + luck(x) })).sort((a, b) => a.cost - b.cost);
    if (best) picked.push({ ...best.x, why, fact: fact(best.x.club) });
  };
  const near = free.filter((x) => Math.abs(below(x)) <= REACH);
  // A taça abre a porta de um clube melhor.
  if (titles.length) add('TACA', near.filter((x) => below(x) < 0), (x) => Math.abs(below(x) + 5), () => titles[0]);
  add('CRISE', near.filter((x) => lossesOf(x.club) >= 3), (x) => Math.abs(below(x)) - lossesOf(x.club) * 3, (club) => String(lossesOf(club)));
  add('REGIAO', near.filter((x) => x.club.region === old.region), (x) => Math.abs(below(x) - 3));
  add('FOLGA', near.filter((x) => x.room > 0 && below(x) >= 0), (x) => Math.abs(below(x) - 6) - x.room * 2);
  // Ponta da tabela: completa com quem tem a tarefa mais leve ali perto.
  while (picked.length < 3 && picked.length < free.length) add('PERTO', [...free].sort((a, b) => Math.abs(below(a)) - Math.abs(below(b))).slice(0, 12), (x) => -x.room);
  return picked.sort((a, b) => a.club.vrsRank - b.club.vrsRank);
}
