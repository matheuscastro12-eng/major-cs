// A vida fora do jogo pede uma coisa por vez: a proposta que chegou, o dilema, a coletiva ou a mensagem no celular.
import type { HltvInterview } from '../hltv/hltvEngine.ts';
import type { PhoneMessage } from '../immersion/backstagePhone.ts';
import { answerSoloEvent, answerSoloInterview, answerSoloPhone, isBoldAnswer, OFFER_WEEKS, soloAbsWeek } from './soloCareer.ts';
import type { SoloCareerState, SoloLifeEvent, SoloOffer, SoloReceipt } from './types.ts';

export type SoloAsk =
  | { kind: 'OFERTA'; id: string; offer: SoloOffer }
  | { kind: 'DILEMA'; id: string; event: SoloLifeEvent }
  | { kind: 'ENTREVISTA'; id: string; interview: HltvInterview }
  | { kind: 'CELULAR'; id: string; message: PhoneMessage };

/** Tudo o que espera resposta agora, do que mais muda a carreira para o que menos muda. */
export function getSoloAsks(s: SoloCareerState): SoloAsk[] {
  const interview = s.hltv.interviews.find((i) => i.status === 'ABERTA'),
    message = s.immersion.phone.messages.find((m) => m.season === s.season && m.week === s.week && !m.answeredId && m.replies.length > 0);
  return [
    ...s.offers.map((offer): SoloAsk => ({ kind: 'OFERTA', id: offer.id, offer })),
    ...(s.pendingEvent ? [{ kind: 'DILEMA' as const, id: s.pendingEvent.id, event: s.pendingEvent }] : []),
    ...(interview ? [{ kind: 'ENTREVISTA' as const, id: interview.id, interview }] : []),
    ...(message ? [{ kind: 'CELULAR' as const, id: message.id, message }] : []),
  ];
}

const LIFE: SoloReceipt['kind'][] = ['DILEMA', 'ENTREVISTA', 'CELULAR'];

/**
 * O que toma a cena quando a semana começa, ou null. Proposta entra na semana em que chega, e o dilema sempre. Coletiva e
 * celular se revezam, uma semana sim e outra não, e só se nada da vida fora do jogo foi respondido nela.
 */
export function getSoloWeekAsk(s: SoloCareerState): SoloAsk | null {
  const now = soloAbsWeek(s),
    asks = getSoloAsks(s),
    first = (kind: SoloAsk['kind']) => asks.find((a) => a.kind === kind);
  const urgent = asks.find((a) => a.kind === 'OFERTA' && a.offer.expiresAbsWeek - now === OFFER_WEEKS) ?? first('DILEMA');
  if (urgent) return urgent;
  if (now % 2 || s.receipts?.some((r) => LIFE.includes(r.kind) && soloAbsWeek(r) === now)) return null;
  const [one, other] = now % 4 ? ['CELULAR', 'ENTREVISTA'] as const : ['ENTREVISTA', 'CELULAR'] as const;
  return first(one) ?? first(other) ?? null;
}

export interface SoloAskOption {
  id: string;
  /** O que o atleta faz ou diz, em pt-BR. */
  label: string;
  /** O que acontece depois, em pt-BR. */
  outcome: string;
  /** Banca o resultado em público: o próximo jogo cobra. */
  bold: boolean;
  /** A carreira com a resposta dada. O primeiro recibo é o dela, com o que mexeu. */
  after: SoloCareerState;
}

/** As saídas de cada momento. A proposta se responde no radar, onde está a conta inteira. */
export function soloAskOptions(s: SoloCareerState, ask: SoloAsk): SoloAskOption[] {
  switch (ask.kind) {
    case 'OFERTA': return [];
    case 'DILEMA': return ask.event.choices.map(({ id, label, outcome }) => ({ id, label, outcome, bold: false, after: answerSoloEvent(s, id) }));
    case 'ENTREVISTA': return ask.interview.options.map(({ id, quote, headline }) => ({
      id, label: `“${quote}”`, outcome: headline, bold: isBoldAnswer(id), after: answerSoloInterview(s, ask.interview.id, id),
    }));
    case 'CELULAR': return ask.message.replies.map(({ id, label, outcome }) => ({ id, label, outcome, bold: isBoldAnswer(id), after: answerSoloPhone(s, ask.message.id, id) }));
  }
}
