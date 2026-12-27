// As cenas da vida de pro: que fato puxa cada uma, quem aparece, onde é e o que cada resposta custa.
// Nenhuma sai do nada: `when` devolve os fatos do save que a contam, ou null.
import { getClubById, PLAYER_ROLES } from '../../../data/realTeams.ts';
import type { PlayerRole } from '../../../types.ts';
import { roleScore } from '../../career.ts';
import { hash01 } from '../../career/depth/state.ts';
import { getSoloAttributes } from '../keyMoments.ts';
import type { ScoutRadarEntry, SoloCareerState, SoloEffects, SoloFixture, SoloMatchRecord, SoloOffer } from '../types.ts';
import { getSoloRoom, lifeOf, lifeWeek, playsOfficial } from './room.ts';
import type { SoloRoomPerson } from './room.ts';
import type { SoloPlace, SoloSceneFacts, SoloSceneId, SoloWho } from './types.ts';

/** O que o motor da carreira empresta à vida: quem mexe em medidor, faz proposta e sabe do jogo da semana. */
export interface SoloKit {
  apply: (state: SoloCareerState, effects: SoloEffects) => SoloCareerState;
  /** Põe a proposta deste clube na mesa. */
  offer: (state: SoloCareerState, clubId: string) => SoloCareerState;
  fixture: (state: SoloCareerState) => SoloFixture | null;
  radar: (state: SoloCareerState) => ScoutRadarEntry[];
}

export interface SceneEffects extends SoloEffects {
  /** Pressão do celular. */
  pressure?: number;
  /** Relação com quem está na cena. */
  bond?: number;
  /** Relação com o time inteiro. */
  room?: number;
}
export interface PactTerms { maps: number; rating: number; kept: SceneEffects; broken: SceneEffects }
/** O que só a cena faz, além dos medidores. */
export type SceneAct = 'MUDA_FUNCAO' | 'ESTICA_PRAZO' | 'RECUSA_PROPOSTA' | 'FORCA_SAIDA' | 'FICA_COM_AUMENTO';
export interface SceneChoice {
  id: string;
  effects: (s: SoloCareerState, f: SoloSceneFacts) => SceneEffects;
  pact?: PactTerms;
  act?: SceneAct;
  /** Em USD. Sem o dinheiro, a resposta fica à vista e trancada. */
  cost?: (s: SoloCareerState) => number;
  /** Só faz sentido para quem tem clube. */
  club?: true;
}
export interface SceneSpec {
  place: SoloPlace;
  who: SoloWho;
  /** Versões da fala. */
  says: number;
  /** Semanas até poder voltar. */
  rest: number;
  /** Tem hora: não espera o respiro entre uma cena e outra. */
  hot?: true;
  when: (s: SoloCareerState, kit: SoloKit) => SoloSceneFacts | null;
  choices: SceneChoice[];
}

// ─── Fatos ───────────────────────────────────────────────────────────────────

/** Jogos da semana que acabou para trás, só com o clube de hoje. */
const recent = (s: SoloCareerState, n: number): SoloMatchRecord[] => {
  const last = s.history[0];
  if (!last || lifeWeek(s) - lifeWeek(last) > 2) return [];
  return s.history.slice(0, n).filter((h) => h.clubId === (s.contract?.clubId ?? null));
};
const meanRating = (list: SoloMatchRecord[]) => list.reduce((sum, h) => sum + h.rating, 0) / (list.length || 1);
const lost = (list: SoloMatchRecord[], n: number) => list.length >= n && list.slice(0, n).every((h) => h.result === 'D');
const pro = (s: SoloCareerState) => !!s.contract && s.contract.rolePromise !== 'ACADEMIA';
const clubName = (s: SoloCareerState) => (s.contract ? getClubById(s.contract.clubId)?.name : undefined);
const home = (s: SoloCareerState): SoloSceneFacts => ({ club: clubName(s), clubId: s.contract?.clubId });
const about = (p: SoloRoomPerson | undefined): SoloSceneFacts => (p ? { nick: p.nick, playerId: p.id } : {});
const coach = (s: SoloCareerState) => about(getSoloRoom(s).find((p) => p.kind === 'COACH'));
const match = (h: SoloMatchRecord): SoloSceneFacts => ({ rival: h.fixture.opponentName, rating: h.rating, score: `${h.scoreUser}–${h.scoreOpponent}`, event: h.fixture.tournamentName });
const agent = (s: SoloCareerState): SoloSceneFacts => ({ nick: s.immersion.phone.messages.find((m) => m.from === 'AGENTE')?.senderName ?? 'Otávio Prado' });
const better = (a: SoloOffer, b: SoloOffer) => b.prestige - a.prestige;

/** A vaga mais fraca do time: é para lá que o coach empurra quem não está rendendo. null quando já é a dele. */
export function weakestSeat(s: SoloCareerState): PlayerRole | null {
  const club = s.contract && getClubById(s.contract.clubId);
  if (!club) return null;
  const seats = PLAYER_ROLES.filter((role) => role !== s.player.role).map((role) => ({ role, level: club.players.find((p) => p.isStarter && p.role === role)?.overall ?? 99 }));
  const attributes = getSoloAttributes(s.player);
  // Entre as vagas, a que mais ganha com ele nela.
  return seats.sort((a, b) => (roleScore(b.role, attributes) - b.level) - (roleScore(a.role, attributes) - a.level))[0]?.role ?? null;
}

/** Multa para sair antes da hora: 60% do salário que falta, até dois anos. */
const CLAUSE = 0.6;
export interface SoloBuyout { clubId: string; amount: number; monthsLeft: number }
/** Quanto outro clube paga ao seu para levar você hoje. null sem contrato profissional. */
export function soloBuyout(s: Pick<SoloCareerState, 'contract'>): SoloBuyout | null {
  const { contract: c } = s;
  if (!c || c.rolePromise === 'ACADEMIA') return null;
  return { clubId: c.clubId, monthsLeft: c.monthsLeft, amount: Math.round((c.salaryK * 1000 * Math.min(24, c.monthsLeft) * CLAUSE) / 100) * 100 };
}

const weekPay = (s: SoloCareerState) => Math.round((s.contract?.salaryK ?? 0) * 250);
const fans = (s: SoloCareerState, floor: number, rate: number) => Math.round(floor + (s.followers * rate) / (1 + s.followers / 400_000));
const scaled = (s: SoloCareerState, floor: number, weeks: number) => Math.round(Math.max(floor, weekPay(s) * weeks) / 10) * 10;
const fixed = (e: SceneEffects) => () => e;

// ─── Roteiros ────────────────────────────────────────────────────────────────

export const SOLO_SCENES: Record<SoloSceneId, SceneSpec> = {
  // Proposta de fora na mesa.
  GRINGA: {
    place: 'LIGACAO', who: 'AGENTE', says: 2, rest: 20, hot: true,
    when: (s) => {
      const [offer] = s.offers.filter((o) => o.kind === 'PROPOSTA' && o.international).sort(better);
      return offer ? { ...agent(s), club: offer.clubName, clubId: offer.clubId, n: offer.monthsLeft } : null;
    },
    choices: [
      { id: 'abrir', act: 'ESTICA_PRAZO', effects: fixed({ hype: 4, morale: 4, coachTrust: -4 }) },
      { id: 'segredo', effects: fixed({ morale: -2 }) },
      { id: 'ficar', act: 'RECUSA_PROPOSTA', effects: (s) => ({ coachTrust: 6, chemistry: s.contract ? 4 : 0, room: 4, followers: fans(s, 80, 0.01) }) },
    ],
  },
  // Um clube melhor quer, e o seu não quer abrir mão.
  MULTA: {
    place: 'LIGACAO', who: 'DIRETORIA', says: 1, rest: 26, hot: true,
    when: (s) => {
      const now = s.clubs.find((c) => c.id === s.contract?.clubId);
      if (!pro(s) || !now || s.contract!.monthsLeft < 6) return null;
      const [offer] = s.offers.filter((o) => o.kind === 'PROPOSTA' && (s.clubs.find((c) => c.id === o.clubId)?.vrsRank ?? 99) < now.vrsRank).sort(better);
      return offer ? { ...home(s), rival: offer.clubName, rivalId: offer.clubId, n: soloBuyout(s)!.amount } : null;
    },
    choices: [
      { id: 'forcar', act: 'FORCA_SAIDA', effects: fixed({ coachTrust: -12, chemistry: -6, room: -6, hype: 3 }) },
      { id: 'aumento', act: 'FICA_COM_AUMENTO', effects: fixed({ coachTrust: 5, morale: 2 }) },
      { id: 'jogar', effects: fixed({ morale: -2, coachTrust: 1 }) },
    ],
  },
  VESPERA_MAJOR: {
    place: 'VESTIARIO', who: 'COLEGA', says: 2, rest: 14, hot: true,
    when: (s, kit) => {
      const f = kit.fixture(s);
      return f?.tournamentKind === 'MAJOR' && f.kind === 'OFICIAL'
        ? { ...about(getSoloRoom(s).find((p) => p.kind !== 'COACH')), rival: f.opponentName, event: f.tournamentName } : null;
    },
    choices: [
      { id: 'dormir', effects: fixed({ fatigue: -10, hype: -2 }) },
      { id: 'falar', effects: fixed({ chemistry: 4, morale: 3, fatigue: 3, bond: 6 }) },
      { id: 'demo', effects: fixed({ xp: 50, coachTrust: 3, fatigue: 9 }) },
    ],
  },
  LESAO: {
    place: 'LIGACAO', who: 'FISIO', says: 2, rest: 8, hot: true,
    when: (s) => (s.player.fatigue >= 80 ? { n: s.player.fatigue } : null),
    choices: [
      { id: 'parar', effects: fixed({ fatigue: -28, coachTrust: -4 }) },
      { id: 'exame', cost: (s) => scaled(s, 200, 0.6), effects: (s) => ({ wealth: -scaled(s, 200, 0.6), fatigue: -22, morale: 2 }) },
      { id: 'faixa', effects: fixed({ coachTrust: 3, morale: -4, fatigue: 4 }) },
    ],
  },
  BANCO: {
    place: 'SALA_COACH', who: 'COACH', says: 2, rest: 10,
    when: (s) => (pro(s) && !playsOfficial(s) ? { ...home(s), ...coach(s), n: s.coachTrust } : null),
    choices: [
      { id: 'prazo', effects: fixed({ morale: 2 }), pact: { maps: 3, rating: 1.08, kept: { coachTrust: 14, morale: 4 }, broken: { coachTrust: -5, morale: -5 } } },
      { id: 'cedo', effects: fixed({ coachTrust: 4, fatigue: 10 }) },
      { id: 'cobrar', effects: fixed({ coachTrust: -4, morale: 5, hype: 2 }) },
    ],
  },
  BASE_IMPACIENTE: {
    place: 'LIGACAO', who: 'AGENTE', says: 2, rest: 12,
    when: (s) => (s.contract?.rolePromise === 'ACADEMIA' && s.careerStats.maps >= 10 ? { ...home(s), ...agent(s), n: s.careerStats.maps } : null),
    choices: [
      { id: 'prazo', effects: fixed({ morale: 2, coachTrust: -1 }), pact: { maps: 3, rating: 1.1, kept: { coachTrust: 12, morale: 4 }, broken: { coachTrust: -4, morale: -4 } } },
      { id: 'ladder', effects: fixed({ xp: 60, fatigue: 10, coachTrust: -2 }) },
      { id: 'esperar', effects: fixed({ coachTrust: 3, morale: -3 }) },
    ],
  },
  // Um clube está a um passo de propor e quer ver de perto.
  TESTE: {
    place: 'LIGACAO', who: 'OLHEIRO', says: 2, rest: 12,
    when: (s, kit) => {
      if (s.offers.length > 1) return null;
      const near = kit.radar(s).find((e) => e.status !== 'PROPOSTA' && !e.mapsLeft && !e.wait && e.gap > 0 && e.gap <= TRYOUT_GAP);
      return near ? { club: near.clubName, clubId: near.clubId, n: 2 } : null;
    },
    choices: [
      { id: 'aceitar', effects: (s) => ({ fatigue: 8, coachTrust: s.contract ? -3 : 0 }), pact: { maps: 2, rating: 1.12, kept: { morale: 6, hype: 3 }, broken: { morale: -5 } } },
      { id: 'contar', club: true, effects: fixed({ coachTrust: 5 }) },
      { id: 'agora-nao', effects: fixed({ morale: -1, fatigue: -3 }) },
    ],
  },
  RIVAL_PROVOCA: {
    place: 'TIMELINE', who: 'RIVAL', says: 2, rest: 14,
    when: (s, kit) => {
      const f = kit.fixture(s);
      return f?.duel ? { nick: s.nemesis.nick, playerId: s.nemesis.playerId, rival: f.opponentName, ...(s.duels && { score: `${s.duels.won}–${s.duels.lost}` }) } : null;
    },
    choices: [
      { id: 'aposta', effects: fixed({ hype: 3 }), pact: { maps: 1, rating: 1.1, kept: { hype: 7, morale: 4 }, broken: { hype: -6, morale: -4 } } },
      { id: 'elogio', effects: fixed({ pressure: -6, hype: 1 }) },
      { id: 'servidor', effects: fixed({ coachTrust: 2, hype: -1 }) },
    ],
  },
  BAGRE_DA_VEZ: {
    place: 'TIMELINE', who: 'TORCIDA', says: 2, rest: 9,
    when: (s) => {
      const [h] = recent(s, 1);
      return h && h.fixture.kind === 'OFICIAL' && h.rating < 0.8 ? match(h) : null;
    },
    choices: [
      { id: 'rir', effects: (s) => ({ hype: 5, followers: fans(s, 120, 0.015), morale: -2, coachTrust: -1 }) },
      { id: 'prometer', effects: fixed({ hype: 3 }), pact: { maps: 2, rating: 1.15, kept: { hype: 9, morale: 6 }, broken: { hype: -7, morale: -6 } } },
      { id: 'silencio', effects: fixed({ pressure: -5, morale: -3 }) },
    ],
  },
  PRESSAO: {
    place: 'TIMELINE', who: 'TORCIDA', says: 2, rest: 9,
    when: (s) => {
      const list = recent(s, 8);
      if (!pro(s) || !lost(list, 3)) return null;
      const end = list.findIndex((h) => h.result === 'V');
      return { ...home(s), ...match(list[0]), n: end < 0 ? list.length : end };
    },
    choices: [
      { id: 'sumir', effects: (s) => ({ pressure: -12, hype: -4, followers: -fans(s, 10, 0.005) }) },
      { id: 'assumir', effects: fixed({ pressure: -5, coachTrust: 3, room: 3, morale: -3 }) },
      { id: 'bater', effects: (s) => ({ hype: 7, followers: fans(s, 150, 0.015), pressure: 12, coachTrust: -3 }) },
    ],
  },
  HEROI: {
    place: 'TIMELINE', who: 'TORCIDA', says: 3, rest: 8,
    when: (s) => {
      const [h] = recent(s, 1);
      return h && h.result === 'V' && h.rating >= (h.fixture.kind === 'OFICIAL' ? 1.35 : 1.5) ? match(h) : null;
    },
    choices: [
      { id: 'clipe', effects: (s) => ({ hype: 6, followers: fans(s, 200, 0.02), pressure: 6 }) },
      { id: 'dividir', effects: fixed({ chemistry: 4, room: 4, morale: 2 }) },
      { id: 'publi', effects: (s) => ({ wealth: Math.round((60 + s.followers * 0.02) / 10) * 10, fatigue: 6, coachTrust: -2 }) },
    ],
  },
  IGL_CONFLITO: {
    place: 'SERVIDOR', who: 'IGL', says: 2, rest: 11,
    when: (s) => {
      if (s.player.role === 'IGL') return null;
      const igl = getSoloRoom(s).find((p) => p.kind === 'IGL');
      return igl && (igl.bond < 38 || (s.chemistry < 45 && lost(recent(s, 2), 2))) ? { ...about(igl), ...home(s) } : null;
    },
    choices: [
      { id: 'ouvir', effects: fixed({ bond: 10, morale: -2 }) },
      { id: 'jogada', effects: fixed({ bond: 2 }), pact: { maps: 3, rating: 1.1, kept: { bond: 14, coachTrust: 4 }, broken: { bond: -10, chemistry: -4 } } },
      { id: 'peitar', effects: fixed({ bond: -12, morale: 4, hype: 2 }) },
    ],
  },
  // Clube pequeno em má fase: o dinheiro some antes dos resultados voltarem.
  SALARIO_ATRASADO: {
    place: 'VESTIARIO', who: 'COLEGA', says: 1, rest: 26,
    when: (s) => {
      const club = s.clubs.find((c) => c.id === s.contract?.clubId);
      if (!pro(s) || club?.tier !== 3 || club.form.filter((r) => r === 'D').length < 4 || s.wealth < weekPay(s) * 2) return null;
      return { ...home(s), ...about(getSoloRoom(s).findLast((p) => p.kind === 'COLEGA')), n: weekPay(s) * 2 };
    },
    choices: [
      { id: 'segurar', effects: (s) => ({ wealth: -weekPay(s) * 2, chemistry: 6, room: 5 }), pact: { maps: 3, rating: 1, kept: { wealth: 0, morale: 6 }, broken: { morale: -6 } } },
      { id: 'cobrar', effects: fixed({ coachTrust: -5, chemistry: -3, morale: 1 }) },
    ],
  },
  COLEGA_EM_CRISE: {
    place: 'VESTIARIO', who: 'COLEGA', says: 2, rest: 12,
    when: (s) => {
      if (!lost(recent(s, 2), 2)) return null;
      const mates = getSoloRoom(s).filter((p) => p.kind === 'COLEGA');
      const mate = mates[Math.floor(hash01(`${s.seed}-${lifeWeek(s)}-crise`) * mates.length)];
      return mate ? { ...about(mate), rival: s.history[0].fixture.opponentName } : null;
    },
    choices: [
      { id: 'ficar', effects: fixed({ bond: 14, chemistry: 3, fatigue: 9 }) },
      { id: 'coach', club: true, effects: fixed({ coachTrust: 4, bond: -10 }) },
      { id: 'foco', effects: fixed({ xp: 40, bond: -4 }) },
    ],
  },
  TROCA_FUNCAO: {
    place: 'SALA_COACH', who: 'COACH', says: 2, rest: 26,
    when: (s) => {
      const list = recent(s, 4);
      const role = weakestSeat(s);
      return playsOfficial(s) && role && list.length >= 4 && meanRating(list) < 0.98 && !roleWait(s) ? { ...coach(s), ...home(s), role, rating: Math.round(meanRating(list) * 100) / 100 } : null;
    },
    choices: [
      { id: 'aceitar', act: 'MUDA_FUNCAO', effects: fixed({ coachTrust: 9, morale: -3 }) },
      { id: 'dividir', effects: fixed({ xp: 60, fatigue: 9, coachTrust: 2 }) },
      { id: 'recusar', effects: fixed({ coachTrust: -7, morale: 4 }) },
    ],
  },
  CASA_CHAMA: {
    place: 'LIGACAO', who: 'FAMILIA', says: 3, rest: 13,
    when: (s) => {
      const club = s.contract && getClubById(s.contract.clubId);
      const away = !!club && club.region !== s.player.region;
      return away || s.player.morale < 45 ? { ...home(s), n: s.player.morale } : null;
    },
    choices: [
      { id: 'visitar', cost: (s) => scaled(s, 120, 0.8), effects: (s) => ({ wealth: -scaled(s, 120, 0.8), morale: 11, fatigue: -4, coachTrust: -3 }) },
      { id: 'chamada', effects: fixed({ morale: 5, fatigue: 3 }) },
      { id: 'depois', effects: fixed({ xp: 30, morale: -4 }) },
    ],
  },
};

/** Reputação que falta, no máximo, para um clube chamar para teste em vez de esperar. */
const TRYOUT_GAP = 2;

/** Semanas entre uma troca de função e outra. */
export const ROLE_REST = 10;
export const roleWait = (s: SoloCareerState): number => {
  const last = lifeOf(s).roleAbsWeek;
  return last === undefined ? 0 : Math.max(0, last + ROLE_REST - lifeWeek(s));
};

/** Do que mais aperta ao que pode esperar. */
export const SCENE_ORDER: SoloSceneId[] = [
  'VESPERA_MAJOR', 'MULTA', 'GRINGA', 'LESAO', 'BANCO', 'TESTE', 'BASE_IMPACIENTE', 'RIVAL_PROVOCA', 'BAGRE_DA_VEZ', 'PRESSAO', 'HEROI', 'IGL_CONFLITO', 'SALARIO_ATRASADO',
  'COLEGA_EM_CRISE', 'TROCA_FUNCAO', 'CASA_CHAMA',
];

/** As saídas que valem para este atleta. */
export const choicesOf = (s: SoloCareerState, script: SoloSceneId): SceneChoice[] => SOLO_SCENES[script].choices.filter((c) => !c.club || s.contract);
