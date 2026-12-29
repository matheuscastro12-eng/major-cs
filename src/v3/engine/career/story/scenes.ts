import { worthK } from '../../../data/realTeams.ts';
// O roteiro das histórias, como dado: cada cena, o que o técnico pode dizer, o que isso faz e o que volta depois.
// Nenhum texto mora aqui. As chaves são story.<história>.<cena>.<escolha> e story.<história>.fim.<final>.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { ATTR, clamp } from '../../career.ts';
import { SEASON_WEEKS } from '../../../data/tournaments.ts';
import { goalBaseK, splitDeadline, winsGoal, YOUNG_AGE } from '../board.ts';
import { getPlayerClauses, interestedClubs, offerDelay } from '../depth/deals.ts';
import { getInfluence } from '../depth/lockerRoom.ts';
import { getDepth, round1 } from '../depth/state.ts';
import { freeDays } from '../diary.ts';
import { renewalAskFor } from '../market.ts';
import { absWeek, benchOf, getUserClub, staffLevel, startersOf } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { ratingOf } from './effects.ts';
import { bondOf, frictionOf, personOf } from './people.ts';
import type { ArcKind, ArcVoice, Deed, Ending, SceneChoice, StoryArc, StoryParams } from './types.ts';

/** Quem está em cena agora. Quem saiu do clube não aparece. */
export interface Cast { state: FmCareerState; arc: StoryArc; self?: RealPlayer; other?: RealPlayer }

export interface SceneSpec {
  /** Conversa sobre os dois: sem o outro lado no clube, ou com o assunto já resolvido na escalação, ela acaba. */
  pair?: true;
  /** O que a carta cita. null quando a cena perdeu o sentido: a história acaba em `lapse`. */
  facts?: (c: Cast) => StoryParams | null;
  choices: (c: Cast) => Record<string, SceneChoice>;
  /** O que vale para quem deixa a carta sem resposta. */
  silence: string;
  /** Final de quando a cena não cabe mais. */
  lapse?: string;
}
export interface ArcSpec {
  from: ArcVoice;
  first: string;
  /** Semanas até o assunto poder voltar com outra pessoa. */
  gap: number;
  /** Semanas até a mesma pessoa poder voltar a ele. */
  again: number;
  scenes: Record<string, SceneSpec>;
  /** null quando o final não faz mais sentido: a história acaba sem carta. */
  endings: Record<string, (c: Cast) => Ending | null>;
}

const swap = (up: 'SELF' | 'BENCH', down: 'SELF' | 'OTHER'): Deed => ({ do: 'SWAP', up, down });
const field = (code: Extract<Deed, { do: 'FIELD' }>['code'], pp: number, weeks: number, who?: 'SELF' | 'OTHER'): Deed => ({ do: 'FIELD', code, pp, weeks, ...(who && { who }) });
const market = (who: 'SELF' | 'OTHER', factor: number, weeks: number): Deed => ({ do: 'MARKET', who, factor, weeks });
const ask = (pct: number, weeks: number): Deed => ({ do: 'ASK', who: 'SELF', pct, weeks });
/** A folga que ainda cabe nesta semana. Zero também vai para a resposta: no fim de semana ela não custa treino. */
const rest = (state: FmCareerState, days: number): Deed => ({ do: 'REST', days: Math.min(days, freeDays(state).length) });

/** Quem já conversou sobre isto antes, nesta mesma camisa. */
const spoke = ({ state, arc }: Cast) => getDepth(state).arcs.some((a) => a.id !== arc.id && a.kind === arc.kind && a.playerId === arc.playerId);
/** Semanas até a última semana de jogo da temporada. */
const toSeasonEnd = (state: FmCareerState) => Math.max(1, SEASON_WEEKS - 1 - state.week);

/** Quanto rende um time que ouve este jogador, em pontos percentuais por round. */
export const callPp = (p: RealPlayer): number => round1(clamp(1 + (p.attributes[ATTR.LIDERANCA] - 65) / 16, 1, 2.5));
/** Séries do clube desde o começo da história. */
const since = ({ state, arc }: Cast) => {
  const played = state.matchHistory.filter((m) => absWeek(m) >= arc.openedAbsWeek);
  const won = played.filter((m) => m.result === 'V').length;
  return { won, lost: played.length - won };
};

// ─── Quem chama o round ──────────────────────────────────────────────────────

const CHAMADA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 18, again: 24,
  scenes: {
    ABRE: {
      silence: 'PROTOCOLO', facts: (c) => ({ v: absWeek(c.state) === 1 ? 'ESTREIA' : spoke(c) ? 'DE_NOVO' : 'NOVO' }),
      choices: ({ self }) => ({
        LIVRE: {
          self: 10, other: -4, likes: ['INTERFERENCIA'], hates: ['CHAMADA'],
          deeds: [field('CHAMADA', callPp(self!), 6, 'SELF'), { do: 'BOOK', by: -4 }, { do: 'PLEDGE', who: 'SELF', kind: 'CHAMADA_LIVRE', weeks: 6, target: 2 }],
          next: { wait: 'PLEDGE', kept: 'CUMPRIU', broken: 'QUEBROU' },
        },
        MEIO: {
          self: 3,
          deeds: [field('CHAMADA', round1(callPp(self!) / 2), 6, 'SELF'), { do: 'PLEDGE', who: 'SELF', kind: 'CHAMADA_LIVRE', weeks: 6, target: 5 }],
          next: { wait: 'PLEDGE', kept: 'CUMPRIU', broken: 'QUEBROU' },
        },
        PROTOCOLO: {
          self: -8, likes: ['METODICO'], hates: ['INTERFERENCIA'],
          deeds: [{ do: 'BOOK', by: 8 }], next: { scene: 'PEDIDO', weeks: 5 },
        },
      }),
    },
    PEDIDO: {
      silence: 'SEGURA', facts: (c) => ({ ...since(c), v: since(c).won > since(c).lost ? 'BEM' : 'MAL' }),
      choices: ({ self, other }) => ({
        CEDE: {
          self: 12, likes: ['INTERFERENCIA'], hates: ['CHAMADA'],
          deeds: [field('CHAMADA', callPp(self!), 6, 'SELF'), { do: 'BOOK', by: -4 }, { do: 'PLEDGE', who: 'SELF', kind: 'CHAMADA_LIVRE', weeks: 6, target: 2 }],
          next: { wait: 'PLEDGE', kept: 'CUMPRIU', broken: 'QUEBROU' },
        },
        SEGURA: {
          self: -10, likes: ['METODICO'], hates: ['INTERFERENCIA'],
          deeds: [{ do: 'BOOK', by: 6 }, market('SELF', 2, 8)], next: { end: 'SEGUROU' },
        },
        ...(other && {
          ESTRELA: {
            self: -16, other: 14, hates: ['LIDER'],
            deeds: [field('ESTRELA_CHAMA', 1.5, 6, 'OTHER'), market('SELF', 3, 8)], next: { end: 'TROCOU' },
          },
        }),
      }),
    },
  },
  endings: {
    CUMPRIU: () => ({ good: true, deeds: [ask(-0.08, 20)] }),
    QUEBROU: () => ({ good: false, deeds: [field('MAGOADO', -1, 3, 'SELF'), ask(0.08, 20)] }),
  },
};

// ─── A vaga ──────────────────────────────────────────────────────────────────

const levels = ({ self, other }: Cast) => ({ mine: self!.overall, theirs: other?.overall ?? self!.overall });
const VAGA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 8, again: 20,
  scenes: {
    ABRE: {
      pair: true, silence: 'DISPUTA', facts: (c) => ({ ...levels(c), v: levels(c).mine >= levels(c).theirs - 1 ? 'NIVEL' : c.self!.age <= YOUNG_AGE ? 'JOVEM' : 'BANCO' }),
      choices: () => ({
        CHANCE: {
          self: 12, other: -8, likes: ['EVOLUIR'], hates: ['CASCUDO'],
          deeds: [{ do: 'PLEDGE', who: 'SELF', kind: 'TITULAR_FIXO', weeks: 8 }], next: { wait: 'PLEDGE', kept: 'TITULAR', broken: 'ENGANADO' },
        },
        DISPUTA: {
          self: 2, other: -3, likes: ['METODICO'], hates: ['BANCO'],
          deeds: [{ do: 'GROWTH', who: 'SELF', factor: 2, weeks: 6 }, { do: 'GROWTH', who: 'OTHER', factor: 1.5, weeks: 6 }], next: { scene: 'PROVA', weeks: 6 },
        },
        ESPACO: {
          self: 6, likes: ['CONTRATO'], hates: ['CASA'],
          deeds: [market('SELF', 3, 12), { do: 'PLEDGE', who: 'SELF', kind: 'LIBERAR', weeks: 12 }], next: { wait: 'PLEDGE', kept: 'NINGUEM', broken: 'PRESO' },
        },
      }),
    },
    PROVA: {
      pair: true, silence: 'FICA', facts: (c) => (c.self!.isStarter || !c.other?.isStarter ? null : levels(c)), lapse: 'RESOLVIDO',
      choices: ({ arc, self, other }) => {
        const better = !other || self!.overall >= other.overall;
        return {
          ENTRA: {
            self: 14, other: -14, likes: ['EVOLUIR'], hates: ['CASCUDO'],
            deeds: [swap('SELF', 'OTHER'), field('PROTAGONISTA', 1, 4, 'SELF')], next: { end: 'ENTROU' },
          },
          FICA: {
            self: better ? -4 : -6, other: 6, ...(better && { hates: ['PALAVRA'] as const }),
            deeds: [...(better ? [{ do: 'BREAK', who: 'SELF', kind: 'TITULAR_FIXO' } as const] : []), market('SELF', better ? 3 : 2, 8)], next: { end: 'FICOU' },
          },
          ...(!arc.path.includes('PROVA.MAIS_TEMPO') && {
            MAIS_TEMPO: {
              self: -5, hates: ['PALAVRA'],
              deeds: [{ do: 'GROWTH', who: 'SELF', factor: 2, weeks: 4 }], next: { scene: 'PROVA', weeks: 4 },
            },
          }),
        };
      },
    },
  },
  endings: {
    TITULAR: () => ({ good: true, deeds: [{ do: 'GROWTH', who: 'SELF', factor: 1.5, weeks: 8 }] }),
    ENGANADO: () => ({ good: false, deeds: [market('SELF', 4, 8), ask(0.1, 26)] }),
    NINGUEM: () => ({ good: false, self: -4 }),
    PRESO: () => ({ good: false, deeds: [ask(0.12, 26)] }),
    FOI: () => ({ good: true }),
  },
};

// ─── O contrato ──────────────────────────────────────────────────────────────

const RENEWAL_MONTHS = 24;
/** Quem liga com proposta na mesa, e por quanto. Com multa no contrato, ninguém oferece o valor dela: pagaria e levaria. */
function caller({ state, self }: Cast) {
  const { releaseClauseK } = getPlayerClauses(state, self!.id);
  const priceK = Math.max(1, Math.min(Math.round(worthK(self!) * 0.85), releaseClauseK ? releaseClauseK - 1 : Infinity));
  const [club] = interestedClubs(state, state.userClubId, self!, priceK, 1);
  return club && { club, priceK };
}
/** A proposta que o clube manda se o técnico liberar. */
function call({ state, arc }: Cast): Deed {
  const when = offerDelay(state, String(arc.facts.clubId));
  return { do: 'OFFER', who: 'SELF', clubId: String(arc.facts.clubId), priceK: Number(arc.facts.priceK), ...(when && { when }) };
}
/** Para cobrir, o clube paga acima do pedido. */
const coverK = ({ state, self }: Cast) => Math.ceil(renewalAskFor(state, self!, RENEWAL_MONTHS) * 1.15);

const CONTRATO: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 5, again: 8,
  scenes: {
    ABRE: {
      silence: 'DEPOIS', facts: ({ state, self }) => ({ months: self!.contractMonths, salaryK: renewalAskFor(state, self!, RENEWAL_MONTHS), v: self!.contractMonths <= 2 ? 'CURTO' : 'LONGO' }),
      choices: () => ({
        AGORA: {
          self: 6, hates: ['CONTRATO'],
          deeds: [{ do: 'PLEDGE', who: 'SELF', kind: 'RENOVAR', weeks: 3 }], next: { wait: 'PLEDGE', kept: 'ASSINOU', broken: 'ENROLADO' },
        },
        DEPOIS: {
          self: -8,
          deeds: [{ do: 'BOARD', by: 2 }, market('SELF', 3, 6)], next: { scene: 'LIGARAM', weeks: 3 },
        },
        SEM_TRAVA: {
          self: 8, likes: ['CONTRATO'], hates: ['TITULO', 'CASA'],
          deeds: [market('SELF', 3, 10), { do: 'PLEDGE', who: 'SELF', kind: 'LIBERAR', weeks: 10 }], next: { wait: 'PLEDGE', kept: 'NINGUEM', broken: 'PRESO' },
        },
      }),
    },
    LIGARAM: {
      silence: 'CUMPRE', lapse: 'ESFRIOU',
      facts: (c) => {
        const bid = c.self!.contractMonths <= 6 && !c.self!.loan ? caller(c) : undefined;
        return bid ? { club: bid.club.name, clubId: bid.club.id, priceK: bid.priceK, salaryK: coverK(c) } : null;
      },
      choices: (c) => ({
        COBRE: {
          self: 6, hates: ['CONTRATO'],
          deeds: [{ do: 'RENEW', who: 'SELF', salaryK: coverK(c), months: RENEWAL_MONTHS }], next: { end: 'ASSINOU' },
        },
        VENDE: {
          self: 2, hates: ['TITULO'],
          deeds: [call(c)], next: { end: 'VENDA' },
        },
        CUMPRE: {
          self: -14, likes: ['PALAVRA'],
          deeds: [market('SELF', 0.2, 20), field('MAGOADO', -1, 6, 'SELF')], next: { end: 'ATE_O_FIM' },
        },
      }),
    },
  },
  endings: {
    ASSINOU: () => ({ good: true, deeds: [{ do: 'FANS', by: 2 }] }),
    ENROLADO: () => ({ good: false, deeds: [market('SELF', 4, 8), ask(0.1, 26)] }),
    NINGUEM: () => ({ good: false, self: -4, deeds: [ask(-0.05, 12)] }),
    ESFRIOU: () => ({ good: false, self: -2, deeds: [ask(-0.05, 12)] }),
    PRESO: () => ({ good: false, deeds: [ask(0.12, 26)] }),
    FOI: () => ({ good: true }),
  },
};

// ─── A meta ──────────────────────────────────────────────────────────────────

const title = (state: FmCareerState): SceneChoice => ({
  likes: ['TITULO', 'PROTAGONISTA'], hates: ['COBRANCA'],
  deeds: [{ do: 'FANS', by: 3 }, { do: 'GOAL', kind: 'TITULOS', target: 1, reward: 12, penalty: 12, moneyK: Math.round(goalBaseK(state) * 2.5) }],
  next: { wait: 'GOAL', kept: 'CUMPRIU', broken: 'FALHOU' },
});
const splitFacts = (state: FmCareerState): StoryParams => ({ rank: getUserClub(state).vrsRank, weeks: splitDeadline(state) - absWeek(state) + 1 });

const META: ArcSpec = {
  from: 'DIRETORIA', first: 'ESTREIA', gap: 0, again: 0,
  scenes: {
    ESTREIA: {
      silence: 'JOGO_A_JOGO', facts: ({ state }) => splitFacts(state),
      choices: ({ state }) => {
        const young = startersOf(getUserClub(state)).filter((p) => p.age <= YOUNG_AGE).length + 1;
        return {
          TITULO: title(state),
          JOVENS: {
            likes: ['EVOLUIR'], hates: ['TITULO'],
            deeds: [{ do: 'GOAL', kind: 'JOVENS', target: 6, young, reward: 8, penalty: 6, moneyK: Math.round(goalBaseK(state) * 1.2) }],
            next: { wait: 'GOAL', kept: 'CUMPRIU', broken: 'FALHOU' },
          },
          JOGO_A_JOGO: { likes: ['CANSACO', 'METODICO'], hates: ['TITULO'], deeds: [{ do: 'BOARD', by: -4 }], next: { end: 'SEM_META' } },
        };
      },
    },
    SPLIT: {
      silence: 'ALIVIAR', facts: ({ state }) => ({ ...splitFacts(state), v: state.board.confidence >= 60 ? 'BEM' : 'MAL', done: state.boardroom.goals.filter((g) => g.status === 'CUMPRIDA' && g.deadlineAbsWeek >= absWeek(state) - 10).length }),
      choices: ({ state }) => {
        const goal = winsGoal(state);
        const stretch = (target: number, money: number): Deed[] => (goal ? [{ do: 'STRETCH', target, money, from: goal.target, to: Math.max(goal.progress + 1, Math.round(goal.target * target)) }] : []);
        return {
          TITULO: title(state),
          ...(goal && { DOBRAR: { likes: ['TITULO'], hates: ['CANSACO'], deeds: stretch(1.4, 2), next: { wait: 'GOAL', kept: 'CUMPRIU', broken: 'FALHOU' } as const } }),
          ALIVIAR: { likes: ['COBRANCA', 'CANSACO'], hates: ['TITULO'], deeds: [...stretch(0.7, 0.5), { do: 'BOARD', by: -5 }], next: { end: 'ALIVIOU' } },
        };
      },
    },
  },
  endings: {
    CUMPRIU: () => ({ good: true }),
    FALHOU: () => ({ good: false }),
  },
};

// ─── A estrela quer sair ─────────────────────────────────────────────────────

const SAIDA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 10, again: 26,
  scenes: {
    ABRE: {
      silence: 'PORTA', facts: ({ state, arc }) => ({ ...arc.facts, rank: getUserClub(state).vrsRank }),
      choices: ({ self }) => ({
        MAJOR: {
          self: 6, likes: ['TITULO'],
          deeds: [{ do: 'PLEDGE', who: 'SELF', kind: 'VAGA_MAJOR', weeks: 16 }], next: { wait: 'PLEDGE', kept: 'FICOU', broken: 'TRAIDO' },
        },
        CENTRO: {
          self: 12, hates: ['PROTAGONISTA', 'ESTRELA', 'LIDER'],
          deeds: [field('PROTAGONISTA', 1, 8, 'SELF'), ...(self!.isStarter ? [{ do: 'PLEDGE', who: 'SELF', kind: 'SEM_BANCO', weeks: 10 } as const] : [])],
          next: { wait: 'PLEDGE', kept: 'FICOU', broken: 'TRAIDO' },
        },
        PORTA: {
          self: 4, likes: ['CONTRATO'], hates: ['CASA', 'TITULO'],
          deeds: [market('SELF', 5, 8), field('VITRINE', 1, 8, 'SELF'), { do: 'PLEDGE', who: 'SELF', kind: 'LIBERAR', weeks: 8 }],
          next: { wait: 'PLEDGE', kept: 'NINGUEM', broken: 'PRESO' },
        },
      }),
    },
  },
  endings: {
    FICOU: () => ({ good: true, deeds: [ask(-0.1, 26)] }),
    TRAIDO: () => ({ good: false, deeds: [market('SELF', 6, 10), field('MAGOADO', -1.5, 6, 'SELF')] }),
    NINGUEM: () => ({ good: false, self: -4, deeds: [ask(-0.06, 12)] }),
    PRESO: () => ({ good: false, deeds: [field('MAGOADO', -1.5, 6, 'SELF'), ask(0.12, 26)] }),
    FOI: () => ({ good: true }),
  },
};

// ─── Sequência ruim ──────────────────────────────────────────────────────────

const CRISE: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 12, again: 12,
  scenes: {
    ABRE: {
      silence: 'SOZINHOS', facts: ({ state }) => ({ lost: state.matchHistory.slice(0, 5).filter((m) => m.result === 'D').length, of: 5 }),
      choices: ({ state, self, other }) => ({
        SOZINHOS: {
          self: 6,
          deeds: [{ do: 'RISK', pct: Math.round(clamp(70 - getInfluence(state, self!) * 0.6 + (other ? frictionOf(self!, other) * 20 : 0), 25, 60)) }],
          next: { roll: ['UNIDO', 'RACHADO'], weeks: 1 },
        },
        VIDEO: {
          self: 2, other: -10, likes: ['METODICO', 'DERROTA'], hates: ['COBRANCA'],
          deeds: [{ do: 'BOOK', by: 6 }, { do: 'GOAL', kind: 'VITORIAS', target: 3, weeks: 4, reward: 6, penalty: 6, moneyK: Math.round(goalBaseK(state) * 0.5) }],
          next: { wait: 'GOAL', kept: 'REAGIU', broken: 'AFUNDOU' },
        },
        FOLGA: {
          self: 2, likes: ['CANSACO', 'GOZADOR'], hates: ['DERROTA', 'METODICO'],
          deeds: [{ do: 'BODY', who: 'SQUAD', burnout: -10, fatigue: -12 }, rest(state, 2), { do: 'BOARD', by: -4 }], next: { end: 'FOLGOU' },
        },
      }),
    },
  },
  endings: {
    UNIDO: () => ({ good: true, self: 4, other: 4, deeds: [field('UNIDO', 2, 3)] }),
    RACHADO: () => ({ good: false, self: -4, other: -4, deeds: [field('RACHADO', -1.5, 3)] }),
    REAGIU: () => ({ good: true, other: 6, deeds: [field('UNIDO', 1, 3)] }),
    AFUNDOU: () => ({ good: false, other: -4 }),
  },
};

// ─── Dois que não se falam ───────────────────────────────────────────────────

const BRIGA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 10, again: 26,
  scenes: {
    ABRE: {
      pair: true, silence: 'SEPARA', facts: ({ arc }) => arc.facts, lapse: 'ESFRIOU',
      choices: ({ state, arc, self, other }) => ({
        SALA: {
          self: 2, other: 2,
          deeds: [{ do: 'RISK', pct: Math.round(clamp(58 - staffLevel(state, 'PSICOLOGO') * 6 - (bondOf(state, arc.playerId) + bondOf(state, arc.otherId!) - 100) * 0.3, 20, 60)) }],
          next: { roll: ['DUPLA', 'ULTIMATO'], weeks: 1 },
        },
        LADO: {
          self: 10, other: -14, ...(self && other && { hates: [personOf(other).temper] }),
          deeds: [{ do: 'PAIR', by: -8 }, market('OTHER', 2.5, 8)], next: { end: 'LADO' },
        },
        SEPARA: {
          self: -2, other: -2, likes: ['METODICO'],
          deeds: [{ do: 'PAIR', by: -5 }, field('RACHADO', -0.5, 4)], next: { end: 'ESFRIOU' },
        },
      }),
    },
    ULTIMATO: {
      pair: true, silence: 'NINGUEM_SAI', facts: ({ other, self }) => (self?.isStarter && other?.isStarter ? {} : null),
      choices: ({ state }) => ({
        ...(benchOf(getUserClub(state)).length > 0 && {
          FICA_ELE: { self: 14, other: -22, deeds: [swap('BENCH', 'OTHER'), market('OTHER', 4, 10)], next: { end: 'SAIU_OUTRO' } } as const,
          FICA_OUTRO: { self: -22, other: 14, deeds: [swap('BENCH', 'SELF'), market('SELF', 4, 10)], next: { end: 'SAIU_ELE' } } as const,
        }),
        NINGUEM_SAI: {
          self: -10, other: -10, likes: ['LIDER', 'METODICO'],
          deeds: [field('RACHADO', -2, 4), { do: 'BOARD', by: 2 }], next: { end: 'ENGOLIRAM' },
        },
      }),
    },
  },
  endings: {
    DUPLA: ({ other }) => (other ? { good: true, self: 4, other: 4, deeds: [field('DUPLA', 1.5, 6), { do: 'PAIR', by: 10 }] } : null),
  },
};

// ─── O corpo ─────────────────────────────────────────────────────────────────

const burnoutOf = (state: FmCareerState, id: string) => getDepth(state).condition[id]?.burnoutRisk ?? 0;
const CORPO: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 8, again: 16,
  scenes: {
    ABRE: {
      silence: 'AGUENTA', facts: ({ state, self }) => (self!.isStarter ? { fatigue: Math.round(self!.fatigue), v: burnoutOf(state, self!.id) >= 45 ? 'CABECA' : 'PUNHO' } : null),
      choices: ({ state, self }) => ({
        ...(benchOf(getUserClub(state)).length > 0 && {
          PARA: {
            self: personOf(self!).nerve === 'BANCO' ? -8 : 4, likes: ['CANSACO'] as const,
            deeds: [...(self!.isStarter ? [swap('BENCH', 'SELF')] : []), { do: 'BODY', who: 'SELF', burnout: -25, fatigue: -25 } as const, { do: 'PLEDGE', who: 'SELF', kind: 'VOLTA', weeks: 4 } as const],
            next: { wait: 'PLEDGE', kept: 'VOLTOU', broken: 'ESQUECIDO' } as const,
          },
        }),
        DOSA: {
          self: 6, hates: ['METODICO'],
          deeds: [rest(state, 2), { do: 'BODY', who: 'SELF', burnout: -12, fatigue: -10 }, { do: 'PLEDGE', who: 'SELF', kind: 'FOLGA', weeks: 3, target: 2 }],
          next: { wait: 'PLEDGE', kept: 'RECUPEROU', broken: 'ESTOUROU' },
        },
        AGUENTA: {
          self: -6, likes: ['TITULO'], hates: ['CANSACO'],
          deeds: [{ do: 'RISK', pct: Math.round(clamp(28 + burnoutOf(state, self!.id) * 0.5 + Math.max(0, self!.fatigue - 50) * 0.5, 35, 75)) }],
          next: { roll: ['SEGUROU', 'ESTOUROU'], weeks: 3 },
        },
      }),
    },
  },
  endings: {
    VOLTOU: () => ({ good: true, deeds: [field('PROTAGONISTA', 1, 3, 'SELF')] }),
    ESQUECIDO: () => ({ good: false, deeds: [market('SELF', 3, 8)] }),
    RECUPEROU: () => ({ good: true }),
    SEGUROU: () => ({ good: true, self: 4, deeds: [field('PROTAGONISTA', 1.5, 3, 'SELF')] }),
    ESTOUROU: () => ({ good: false, deeds: [field('DOR', -3, 4, 'SELF'), { do: 'BODY', who: 'SELF', burnout: 15, fatigue: 10 }] }),
  },
};

// ─── A última temporada ──────────────────────────────────────────────────────

const DESPEDIDA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 20, again: 24,
  scenes: {
    ABRE: {
      silence: 'MAIS_UM', facts: ({ self }) => ({ age: self!.age }),
      choices: ({ state, self, other }) => ({
        ...(self!.isStarter && {
          TURNE: {
            self: 12, hates: ['BANCO'] as const,
            deeds: [{ do: 'FANS', by: 5 } as const, field('DESPEDIDA', 1, toSeasonEnd(state), 'SELF'), { do: 'PLEDGE', who: 'SELF', kind: 'SEM_BANCO', weeks: toSeasonEnd(state) } as const],
            next: { wait: 'PLEDGE', kept: 'FIM', broken: 'MAGOOU' } as const,
          },
        }),
        ...(other && {
          MENTOR: {
            self: 4, other: 10, likes: ['EVOLUIR'] as const,
            deeds: [{ do: 'GROWTH', who: 'OTHER', factor: 2, weeks: toSeasonEnd(state) } as const, { do: 'PAIR', by: 10 } as const], next: { scene: 'FIM', weeks: toSeasonEnd(state) } as const,
          },
        }),
        MAIS_UM: {
          self: 8, hates: ['EVOLUIR'],
          deeds: [ask(-0.1, 26), { do: 'RISK', pct: Math.round(clamp(30 + (self!.age - 33) * 12, 30, 75)) }], next: { roll: ['FICOU', 'PAROU_CEDO'], weeks: toSeasonEnd(state) + 1 },
        },
      }),
    },
    FIM: {
      silence: 'HOMENAGEM', facts: ({ self }) => ({ age: self!.age }),
      choices: ({ state }) => ({
        COMISSAO: { self: 10, likes: ['CASA', 'LIDER'], deeds: [{ do: 'BOARD', by: -2 }], next: { later: 'VIROU_COMISSAO', weeks: 2 } },
        HOMENAGEM: {
          self: 8, likes: ['CASA'],
          deeds: [{ do: 'FANS', by: 8 }, { do: 'MONEY', k: Math.round(goalBaseK(state) * 1.5) }], next: { later: 'PAROU', weeks: 2 },
        },
        MAIS_UM_ANO: { self: 6, hates: ['EVOLUIR'], deeds: [ask(0.1, 26), { do: 'RISK', pct: 50 }], next: { roll: ['FICOU', 'PAROU_CEDO'], weeks: 2 } },
      }),
    },
  },
  endings: {
    MAGOOU: () => ({ good: false, deeds: [{ do: 'FANS', by: -4 }, field('MAGOADO', -1.5, 6, 'SELF')] }),
    FICOU: () => ({ good: true, deeds: [field('PROTAGONISTA', 1, 4, 'SELF')] }),
    PAROU_CEDO: () => ({ good: false, deeds: [{ do: 'RETIRE', who: 'SELF', staff: false }] }),
    PAROU: () => ({ good: true, deeds: [{ do: 'RETIRE', who: 'SELF', staff: false }] }),
    VIROU_COMISSAO: () => ({ good: true, deeds: [{ do: 'RETIRE', who: 'SELF', staff: true }] }),
  },
};

// ─── A fase boa ──────────────────────────────────────────────────────────────

/** Mapas que contam como a fase de agora. */
export const HOT_MAPS = 6;
/** Manter a fase um pouco abaixo do auge já paga a aposta. */
const HOT_KEEP = 0.08;
const MOMENTO: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 9, again: 18,
  scenes: {
    ABRE: {
      silence: 'PE_NO_CHAO', facts: ({ state, self }) => ratingOf(state, self!.id, { last: HOT_MAPS }),
      choices: ({ state, arc }) => ({
        BOLA: {
          self: 8, hates: ['PROTAGONISTA', 'ESTRELA'],
          deeds: [field('PROTAGONISTA', 1.5, 4, 'SELF'), { do: 'FORM', rating: Math.round(Math.max(1, Number(arc.facts.rating ?? 1.1) - HOT_KEEP) * 100) / 100, weeks: 4 }],
          next: { form: ['ENTREGOU', 'PESOU'] },
        },
        PE_NO_CHAO: {
          self: -4, likes: ['METODICO', 'CASCUDO', 'LIDER'],
          deeds: [{ do: 'GROWTH', who: 'SELF', factor: 1.8, weeks: 6 }, { do: 'BOOK', by: 3 }], next: { end: 'TRABALHO' },
        },
        CAPA: {
          self: 5, likes: ['GOZADOR'], hates: ['CANSACO', 'METODICO'],
          deeds: [{ do: 'MONEY', k: Math.round(goalBaseK(state)) }, { do: 'FANS', by: 5 }, market('SELF', 2.5, 8), { do: 'BODY', who: 'SELF', burnout: 6, fatigue: 8 }], next: { end: 'CAPA' },
        },
      }),
    },
  },
  endings: {
    ENTREGOU: () => ({ good: true, self: 6, deeds: [{ do: 'FANS', by: 4 }, field('PROTAGONISTA', 1, 4, 'SELF'), ask(0.08, 20)] }),
    PESOU: () => ({ good: false, self: -3, deeds: [field('MAGOADO', -1, 2, 'SELF')] }),
  },
};

// ─── Mudar de país ───────────────────────────────────────────────────────────

/** Quem recebe ajuda para se instalar, e o que ela vale em salários. */
const HELP_SALARIES = 3;
const MUDANCA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 0, again: 0,
  scenes: {
    ABRE: {
      silence: 'ORDEM', facts: (c) => {
        const offer = c.arc.facts.clubId ? null : caller(c);
        const facts: StoryParams = {};
        return offer ? { clubId: offer.club.id, clubName: offer.club.name, priceK: offer.priceK } : facts;
      },
      choices: (c) => ({
        AJUDA: {
          self: 8, hates: ['CONTRATO'],
          deeds: [{ do: 'MONEY', k: -Math.max(3, Math.round(c.self!.salaryK * HELP_SALARIES)) }, { do: 'ADAPT', who: 'SELF', weeks: 3 }], next: { end: 'VAI' },
        },
        FOLGA: {
          self: 4, likes: ['CANSACO', 'CASA'], hates: ['METODICO'],
          deeds: [{ do: 'PLEDGE', who: 'SELF', kind: 'FOLGA', weeks: 6, target: 2 }, { do: 'ADAPT', who: 'SELF', weeks: 2 }], next: { wait: 'PLEDGE', kept: 'EM_CASA', broken: 'SOZINHO' },
        },
        ORDEM: {
          self: -12, likes: ['TITULO'], hates: ['CASA'],
          deeds: [market('SELF', 2.5, 10)], next: { later: 'LONGE', weeks: 8 },
        },
        ...(c.arc.facts.clubId && { LIBERA: { self: 4, hates: ['TITULO', 'LIDER'], deeds: [call(c)], next: { end: 'SAIU' } } as SceneChoice }),
      }),
    },
  },
  endings: {
    EM_CASA: () => ({ good: true, self: 4, deeds: [ask(-0.05, 20)] }),
    SOZINHO: () => ({ good: false, deeds: [field('MAGOADO', -1, 4, 'SELF')] }),
    LONGE: () => ({ good: false, deeds: [ask(0.08, 20)] }),
  },
};

// ─── Campeão ─────────────────────────────────────────────────────────────────

/** Semanas em que a frase ainda espera o reencontro. */
const DUEL_WEEKS = 20;
const fans = (by: number): Deed => ({ do: 'FANS', by });
const board = (by: number): Deed => ({ do: 'BOARD', by });
const heat = (by: number): Deed => ({ do: 'RIVAL', by });
const risk = (pct: number): Deed => ({ do: 'RISK', pct });
const body = (who: 'SELF' | 'SQUAD', burnout: number, fatigue: number): Deed => ({ do: 'BODY', who, burnout, fatigue });

const TITULO: ArcSpec = {
  from: 'IMPRENSA', first: 'ABRE', gap: 0, again: 0,
  scenes: {
    ABRE: {
      silence: 'PROXIMA', facts: ({ arc }) => arc.facts,
      choices: () => ({
        CHORA: { likes: ['CASA', 'CASCUDO'], deeds: [fans(6)], next: { end: 'CHOROU' } },
        ELENCO: { likes: ['PROTAGONISTA', 'CALADO', 'COBRANCA'], deeds: [field('UNIDO', 1, 2), board(-2)], next: { end: 'DEDICOU' } },
        CUTUCA: { likes: ['GOZADOR', 'ESQUENTADO'], hates: ['METODICO'], deeds: [fans(8), heat(16)], next: { rematch: ['CALOU', 'PAGOU'], weeks: DUEL_WEEKS } },
        PROXIMA: { likes: ['METODICO', 'TITULO'], hates: ['CANSACO', 'GOZADOR'], deeds: [board(3), { do: 'BOOK', by: 4 }], next: { end: 'SEGUIU' } },
      }),
    },
  },
  endings: {
    CALOU: () => ({ good: true, deeds: [fans(5), board(2)] }),
    PAGOU: () => ({ good: false, deeds: [fans(-6), board(-2)] }),
  },
};

// ─── A queda e a volta ───────────────────────────────────────────────────────

const QUEDA: ArcSpec = {
  from: 'IMPRENSA', first: 'ABRE', gap: 4, again: 4,
  scenes: {
    ABRE: {
      silence: 'SAI', facts: ({ arc }) => arc.facts,
      choices: ({ state }) => ({
        CULPA: { likes: ['COBRANCA', 'PROTAGONISTA', 'CALADO'], deeds: [board(-4)], next: { end: 'ASSUMIU' } },
        COBRA: { likes: ['METODICO', 'DERROTA'], hates: ['COBRANCA', 'ESTRELA', 'PRODIGIO'], deeds: [board(3), { do: 'BOOK', by: 4 }], next: { end: 'COBROU' } },
        PACTO: {
          likes: ['TITULO', 'LIDER'], hates: ['CANSACO'],
          deeds: [fans(3), { do: 'GOAL', kind: 'VITORIAS', target: 5, weeks: 6, reward: 8, penalty: 7, moneyK: Math.round(goalBaseK(state) * 0.6) }],
          next: { wait: 'GOAL', kept: 'VOLTA', broken: 'NAO_VOLTOU' },
        },
        SAI: { likes: ['ESQUENTADO'], hates: ['LIDER'], deeds: [fans(-4), board(-1), body('SQUAD', -3, -4)], next: { end: 'SAIU' } },
      }),
    },
    // A volta por cima: a mesma sala de imprensa, semanas depois.
    VOLTA: {
      silence: 'TRABALHO', facts: ({ arc }) => arc.facts,
      choices: () => ({
        CHORA: { likes: ['CASA', 'CASCUDO'], deeds: [fans(8)], next: { end: 'CHOROU' } },
        ELES: { likes: ['PROTAGONISTA', 'COBRANCA', 'LIDER'], deeds: [field('UNIDO', 1.5, 3)], next: { end: 'DEDICOU' } },
        TRABALHO: { likes: ['METODICO'], hates: ['GOZADOR'], deeds: [board(4), { do: 'BOOK', by: 4 }], next: { end: 'SEGUIU' } },
      }),
    },
  },
  endings: { NAO_VOLTOU: () => ({ good: false, deeds: [fans(-4)] }) },
};

// ─── O outro lado fala ───────────────────────────────────────────────────────

const PROVOCA: ArcSpec = {
  from: 'RIVAL', first: 'ABRE', gap: 5, again: 5,
  scenes: {
    ABRE: {
      silence: 'IGNORA', facts: ({ arc }) => arc.facts,
      choices: () => ({
        RESPONDE: { likes: ['ESQUENTADO', 'GOZADOR'], hates: ['METODICO'], deeds: [fans(5), heat(14), board(-2)], next: { rematch: ['CALOU', 'PAGOU'], weeks: DUEL_WEEKS } },
        MURAL: {
          likes: ['TITULO', 'DERROTA'], hates: ['CANSACO', 'CALADO'],
          deeds: [{ do: 'FIELD', code: 'REVANCHE', pp: 2, weeks: DUEL_WEEKS, vs: true }, heat(6), body('SQUAD', 3, 3)], next: { rematch: ['VINGOU', 'DE_NOVO'], weeks: DUEL_WEEKS },
        },
        BRINCA: { likes: ['GOZADOR'], hates: ['DERROTA'], deeds: [fans(4), risk(35)], next: { roll: ['MEME', 'VIROU_MEME'], weeks: 1 } },
        IGNORA: { likes: ['METODICO', 'CALADO', 'CASCUDO'], hates: ['ESQUENTADO'], deeds: [board(2), heat(-8)], next: { end: 'IGNOROU' } },
      }),
    },
  },
  endings: {
    CALOU: () => ({ good: true, deeds: [fans(6), board(2)] }),
    PAGOU: () => ({ good: false, deeds: [fans(-6), board(-2)] }),
    VINGOU: () => ({ good: true, deeds: [fans(5), field('UNIDO', 1.5, 3)] }),
    DE_NOVO: () => ({ good: false, deeds: [fans(-2), field('RACHADO', -0.5, 2)] }),
    MEME: () => ({ good: true, deeds: [fans(4)] }),
    VIROU_MEME: () => ({ good: false, deeds: [fans(-9), heat(8)] }),
  },
};

// ─── O dia a dia ─────────────────────────────────────────────────────────────

/** Grito no meio do treino. Não depende de fase ruim: basta gente junta o dia inteiro. */
const TRETA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 8, again: 18,
  scenes: {
    ABRE: {
      pair: true, silence: 'DEIXA', facts: ({ arc }) => arc.facts,
      choices: ({ state, self, other }) => ({
        DEIXA: { deeds: [risk(Math.round(clamp(30 + (self && other ? frictionOf(self, other) * 30 : 10), 30, 60)))], next: { roll: ['LAVARAM', 'RACHOU'], weeks: 1 } },
        PARA: { self: -5, other: -5, likes: ['METODICO', 'LIDER'], deeds: [rest(state, 1), { do: 'PAIR', by: 4 }], next: { end: 'PAROU' } },
        PIADA: { self: 4, other: 3, likes: ['GOZADOR'], hates: ['DERROTA', 'METODICO'], deeds: [{ do: 'BOOK', by: -4 }], next: { end: 'RIRAM' } },
      }),
    },
  },
  endings: {
    LAVARAM: () => ({ good: true, self: 3, other: 3, deeds: [{ do: 'PAIR', by: 8 }, field('EMBALO', 1, 2)] }),
    RACHOU: () => ({ good: false, self: -3, other: -3, deeds: [{ do: 'PAIR', by: -6 }, field('RACHADO', -1, 2)] }),
  },
};

const VAZOU: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 20, again: 30,
  scenes: {
    ABRE: {
      silence: 'SEGUE', facts: ({ arc }) => arc.facts,
      choices: () => ({
        TROCA: { self: 6, likes: ['METODICO'], hates: ['CANSACO'], deeds: [{ do: 'BOOK', by: -8 }], next: { end: 'TROCOU' } },
        ISCA: { self: 3, likes: ['GOZADOR', 'CHAMADA'], deeds: [risk(45)], next: { roll: ['CAIRAM', 'LERAM'], weeks: 1 } },
        SEGUE: { self: -5, likes: ['CASCUDO'], deeds: [field('LIDO', -0.5, 3)], next: { end: 'SEGUIU' } },
      }),
    },
  },
  endings: {
    CAIRAM: () => ({ good: true, self: 4, deeds: [field('EMBALO', 1.5, 3)] }),
    LERAM: () => ({ good: false, deeds: [field('LIDO', -1.5, 2)] }),
  },
};

const POST: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 11, again: 24,
  scenes: {
    ABRE: {
      silence: 'APAGA', facts: ({ arc }) => arc.facts,
      choices: () => ({
        APAGA: { self: -6, likes: ['METODICO'], hates: ['INTERFERENCIA'], deeds: [board(3)], next: { end: 'APAGOU' } },
        BANCA: { self: 10, likes: ['PALAVRA'], deeds: [board(-4), fans(3)], next: { end: 'BANCOU' } },
        ENTRA: { self: 5, likes: ['GOZADOR'], hates: ['CASCUDO'], deeds: [risk(40)], next: { roll: ['VIRALIZOU', 'PEGOU_MAL'], weeks: 1 } },
      }),
    },
  },
  endings: {
    VIRALIZOU: () => ({ good: true, self: 3, deeds: [fans(7)] }),
    PEGOU_MAL: () => ({ good: false, deeds: [fans(-5), board(-3)] }),
  },
};

const TORCIDA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 14, again: 26,
  scenes: {
    ABRE: {
      silence: 'FECHA', facts: ({ arc }) => arc.facts,
      choices: () => ({
        ABRE: { self: 5, likes: ['CASA', 'PROTAGONISTA'], hates: ['CANSACO'], deeds: [fans(7), body('SQUAD', 2, 6)], next: { end: 'ABRIU' } },
        FOTO: { self: 2, deeds: [fans(3)], next: { end: 'FOTO' } },
        FECHA: { self: -3, likes: ['METODICO', 'CALADO'], deeds: [fans(-3), { do: 'BOOK', by: 6 }], next: { end: 'FECHOU' } },
      }),
    },
  },
  endings: {},
};

const MANIA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 12, again: 26,
  scenes: {
    ABRE: {
      silence: 'DEIXA', facts: ({ arc }) => arc.facts,
      choices: () => ({
        DEIXA: { self: 6, hates: ['METODICO'], deeds: [field('EMBALO', 0.5, 3)], next: { end: 'DEIXOU' } },
        TODOS: { self: 9, likes: ['GOZADOR', 'CASA'], hates: ['METODICO', 'CASCUDO'], deeds: [risk(45)], next: { roll: ['PEGOU', 'ZICOU'], weeks: 1 } },
        CORTA: { self: -6, likes: ['METODICO'], deeds: [{ do: 'BOOK', by: 5 }], next: { end: 'CORTOU' } },
      }),
    },
  },
  endings: {
    PEGOU: () => ({ good: true, self: 3, deeds: [field('EMBALO', 1.5, 3)] }),
    ZICOU: () => ({ good: false, deeds: [fans(-3), field('RACHADO', -0.5, 2)] }),
  },
};

const MADRUGADA: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 12, again: 24,
  scenes: {
    ABRE: {
      silence: 'LIBERA', facts: ({ arc }) => arc.facts,
      choices: () => ({
        CORTA: { self: -8, likes: ['METODICO', 'CASCUDO'], hates: ['INTERFERENCIA'], deeds: [body('SELF', -8, -10), board(2)], next: { end: 'CORTOU' } },
        LIMITE: { self: 2, deeds: [body('SELF', -2, -3)], next: { end: 'COMBINOU' } },
        LIBERA: { self: 8, likes: ['GOZADOR'], hates: ['METODICO'], deeds: [fans(4), body('SELF', 6, 10)], next: { end: 'LIBEROU' } },
      }),
    },
  },
  endings: {},
};

const MESTRE: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 16, again: 30,
  scenes: {
    ABRE: {
      pair: true, silence: 'POUPA', facts: ({ arc }) => arc.facts,
      choices: () => ({
        JUNTA: { self: 6, other: 8, likes: ['EVOLUIR'], deeds: [{ do: 'GROWTH', who: 'OTHER', factor: 1.7, weeks: 6 }, { do: 'PAIR', by: 8 }, body('SELF', 3, 8)], next: { end: 'JUNTOU' } },
        LIVRO: { self: 2, other: 1, likes: ['METODICO'], deeds: [{ do: 'BOOK', by: 7 }, body('SELF', 1, 3)], next: { end: 'LIVRO' } },
        POUPA: { self: -4, other: -4, likes: ['CANSACO'], deeds: [body('SELF', -5, -8)], next: { end: 'POUPOU' } },
      }),
    },
  },
  endings: {},
};

const CONVITE: ArcSpec = {
  from: 'JOGADOR', first: 'ABRE', gap: 13, again: 24,
  scenes: {
    ABRE: {
      silence: 'FICA', facts: ({ arc }) => arc.facts,
      choices: ({ state }) => ({
        VAI: { self: 6, hates: ['METODICO'], deeds: [{ do: 'MONEY', k: Math.round(goalBaseK(state) * 0.4) }, fans(4), body('SELF', 3, 8)], next: { end: 'FOI_SOZINHO' } },
        TODOS: { self: 3, likes: ['GOZADOR', 'CASA'], hates: ['CANSACO', 'METODICO'], deeds: [{ do: 'MONEY', k: Math.round(goalBaseK(state) * 0.9) }, fans(5), rest(state, 1), body('SQUAD', 2, 6)], next: { end: 'FORAM_TODOS' } },
        FICA: { self: -5, likes: ['METODICO', 'DERROTA'], deeds: [{ do: 'BOOK', by: 5 }], next: { end: 'FICOU_TREINO' } },
      }),
    },
  },
  endings: {},
};

export const ARCS: Record<ArcKind, ArcSpec> = {
  CHAMADA, VAGA, CONTRATO, META, SAIDA, CRISE, BRIGA, CORPO, DESPEDIDA, MOMENTO, TITULO, QUEDA, PROVOCA, TRETA, VAZOU, POST, TORCIDA, MANIA, MADRUGADA, MESTRE, CONVITE, MUDANCA,
};
/** Quem puxa esta conversa. */
export const voiceOfArc = (kind: ArcKind): ArcVoice => ARCS[kind].from;
/** Conversa que chega de fora do clube: não é do elenco nem do conselho. */
export const fromOutside = (kind: ArcKind): boolean => ARCS[kind].from === 'IMPRENSA' || ARCS[kind].from === 'RIVAL';
