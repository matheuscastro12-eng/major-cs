// O que o save guarda dos academies: só o que mudou. Quem são os garotos dos rivais sai de data/academies.ts.
import type { RegionId } from '../../../data/realTeams.ts';
import type { MapId } from '../../../types.ts';
import type { GrowTopic } from '../depth/types.ts';

/** Uma partida entre dois academies. Na liga é um mapa, com os rounds; no mata-mata, os mapas da série. */
export interface AcademyTie { a: string; b: string; sa: number; sb: number }
export type AcademyRow = [clubId: string, won: number, lost: number, rounds: number];
/** Uma divisão da liga de uma região. Dois turnos por temporada. */
export interface AcademyGroup {
  region: RegionId;
  /** 0 é a primeira. */
  div: number;
  /** Na ordem do sorteio: é ela que faz as rodadas. */
  rows: AcademyRow[];
  /** Duas semifinais e a final. */
  po?: AcademyTie[];
}
export type AcademyStage = 'LIGA' | 'SEMI' | 'FINAL' | 'MUNDIAL';
/** Um jogo do nosso academy, com a nota de quem jogou. */
export interface AcademyGame { abs: number; foe: string; map: MapId; us: number; them: number; stage: AcademyStage }

/** O que acompanhamos de um garoto nosso. */
export interface AcademyKid {
  /** Overall no começo da temporada, ou na chegada. */
  from: number;
  since: number;
  /** Pontos desta temporada que só vieram porque a pessoa investiu tempo. */
  mine: number;
  maps: number;
  /** Soma das notas, em centésimos. */
  sum: number;
  talk?: number;
  /** Semana em que pediu uma chance. */
  asked?: number;
  /** Já subiu e voltou; `debut` é a semana em que estreou no principal. */
  up?: { debut?: number };
  /** Substituto: o garoto emprestado que ele cobre. Sai quando esse voltar. */
  cover?: string;
}
export interface AcademyOffer {
  id: string;
  playerId: string;
  nick: string;
  buyerId: string;
  priceK: number;
  /** Empréstimo: por quantas semanas. */
  weeks?: number;
  dueAbsWeek: number;
}
/** O que o dono pede além do dinheiro. */
export type AcademyWish = 'PCT' | 'FIRST';
export interface AcademyBid { abs: number; tries: number; askK: number; wish?: AcademyWish }

/** A parte do academy que é do clube em que a pessoa trabalha. */
export interface AcademyDesk {
  clubId: string;
  kids: Record<string, AcademyKid>;
  /** Os cinco escolhidos. Sem ela, o técnico do academy escala. */
  five?: string[];
  /** Mapa em que o time trabalha, e o que já aprendeu de cada um, 0..20. */
  map?: MapId;
  maps: Partial<Record<MapId, number>>;
  focus?: { topic: GrowTopic; until: number };
  guests: { id: string; until: number }[];
  /** Conversas da semana: contam nas horas. */
  talks: { abs: number; n: number };
  games: AcademyGame[];
  offers: AcademyOffer[];
  listed: string[];
  bids: Record<string, AcademyBid>;
  /** Quem subiu, e se já estreou. */
  grads: Record<string, { nick: string; abs: number; debut?: number }>;
  /** Quem saiu daqui para o time de outro clube. */
  sold: Record<string, { nick: string; clubId: string; abs: number; met?: number }>;
  /** Clube que tem a preferência se este garoto sair. */
  first: Record<string, string>;
}

export interface AcademyStar { abs: number; id: string; nick: string; clubId: string; overall: number; region: RegionId }
export interface AcademyTitle { season: number; /** 3 é o mundial. */ split: 1 | 2 | 3; region?: RegionId; clubId: string }

export interface AcademyWorld {
  /** Por clube, a geração e a semana em que cada vaga começou. Só de quem já trocou alguém. */
  slots: Record<string, [gen: number, since: number][]>;
  groups: AcademyGroup[];
  /** A última rodada da nossa divisão. */
  last: AcademyTie[];
  /** O mundial: oito times, e os sete jogos na ordem da chave. */
  cup?: { teams: string[]; ties: AcademyTie[] };
  titles: AcademyTitle[];
  /** Mais recente primeiro. */
  stars: AcademyStar[];
  desk?: AcademyDesk;
}
