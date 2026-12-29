// A auditoria das partidas assistidas do Squad Battles: as vitórias desta conta cabem no que os elencos dela conseguem?
//
// O navegador joga a partida assistida, e o servidor não a refaz: com o mundo 3D são 3 a 5 s de processador, e uma diferença no
// último bit de Math.sin ou Math.hypot, que muda de um navegador para outro, já troca o vencedor de parte das partidas. Punir por
// isso puniria quem jogou limpo. O que o servidor sabe com certeza é a chance do confronto: ele monta os mesmos quintetos, com
// química, técnico, mapa e nível do rival, na abertura da sessão. Daqui sai um teto generoso de vitórias.
//
// Uma partida só não prova nada (13 a 0 saiu até com 35% de chance nas partidas medidas). A sequência prova: cada vitória acima
// do esperado multiplica a marca da conta, cada derrota a derruba, e ela nunca desce de 1. É um teste sequencial: para quem joga
// no teto, a marca sobe na média 1 para 1, e por isso leva na média SUSPICION_LIMIT partidas ou mais até um alarme por azar.
// Calibração e números em docs/ANTICHEAT-SQUAD-BATTLES.md.

/**
 * O teto: a chance de vitória de quem acerta tudo (chamadas, perguntas do round, decisões do banco e todo minigame perfeito) com
 * folga de três desvios. Medido nas duas engines: a partida 3D e a de corredor, que entra quando o mapa não carrega.
 */
const CEILING = { base: 1.9, slope: 0.85 };
/** Acima disto o elenco é favorito demais: ganhar não diz nada, e a partida não conta. */
export const FAVOURITE = 0.9;
/** Parte da marca apostada em cada partida. Mais alto pega antes quem só vence, e perdoa mais quem intercala derrotas. */
const STAKE = 0.7;
/** A marca que pede revisão. */
export const SUSPICION_LIMIT = 1_000_000;
/** Simulações rápidas, jogadas no servidor, para voltar a assistir. Dobra a cada revisão da conta. */
export const REVIEW_MATCHES = 5;
const MAX_REVIEW = 80;

/** O que fica guardado na conta, em economy_state. */
export interface BattleAudit {
  mark: number;
  /** Quantas revisões a conta já teve, e quantas simulações faltam nesta. */
  reviews?: number;
  left?: number;
}

/** A maior chance de vitória que este confronto dá a alguém, pela chance que a tela mostra antes da partida. */
export function winCeiling(chance: number): number {
  const p = Math.min(0.999, Math.max(0.001, chance));
  return 1 / (1 + Math.exp(-(CEILING.base + CEILING.slope * Math.log(p / (1 - p)))));
}

/** A conta depois de uma partida assistida. Sem chance conhecida (sessão antiga), nada muda. */
export function auditWatched(audit: BattleAudit | undefined, chance: number | null | undefined, won: boolean): BattleAudit {
  const now = audit ?? { mark: 1 };
  if (typeof chance !== 'number' || now.left) return now;
  const top = winCeiling(chance);
  if (top > FAVOURITE) return now;
  const mark = Math.max(1, now.mark * (1 - STAKE + (won ? STAKE / top : 0)));
  if (mark < SUSPICION_LIMIT) return { ...now, mark: Math.round(mark * 1000) / 1000 };
  const reviews = (now.reviews ?? 0) + 1;
  return { mark: 1, reviews, left: Math.min(MAX_REVIEW, REVIEW_MATCHES * 2 ** (reviews - 1)) };
}

/** A conta depois de uma simulação rápida: ela é toda do servidor, e abate da revisão. */
export function auditQuick(audit: BattleAudit | undefined): BattleAudit | undefined {
  if (!audit?.left) return audit;
  const { left, ...rest } = audit;
  return left > 1 ? { ...rest, left: left - 1 } : rest;
}
