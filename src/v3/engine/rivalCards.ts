// O que a escalação do rival conta antes do jogo e quanto vale se preparar para ela, nos modos sem semana de clube: Solo e
// Ultimate. A ficha é a mesma da carreira, e a conversão em força também.
import type { MatchTopic, PrepCard, PrepWhen, Side, TeamStyle } from '../types.ts';
import { averagePp, cardLogit } from './prep.ts';

/** Um ponto por round na média do mapa, em pontos de força. É o PP_STRENGTH da carreira: o teste segura os dois juntos. */
export const STRENGTH_PER_PP = 0.6;
/** Parte dos rounds em que o rival ainda está no estilo que a escalação mostrou: apanhando, ele muda. */
export const STYLE_KEPT = 0.6;

/** O que cada jeito de jogar pede do outro lado: quem corre se ganha no primeiro duelo; quem espera, na retomada. */
export const STYLE_ANSWER: Record<TeamStyle, MatchTopic> = { AGRESSIVO: 'OPENING', LENTO: 'RETAKE', ANTI_STRAT: 'EXECUTE', PADRAO: 'TRADES' };

const round1 = (n: number) => Math.round(n * 10) / 10 + 0;

/**
 * Ficha que rende `average` pontos por round na média do mapa. Momento raro vale mais na hora em que acende. `trained` é
 * trabalho do time: vai em logit e fica fora do teto do banco.
 */
export function averageCard(
  id: string, source: PrepCard['source'], when: PrepWhen, average: number, label: string, { side, trained = false }: { side?: Side; trained?: boolean } = {},
): PrepCard {
  const pp = round1(average / averagePp({ pp: 1, when, side }));
  return { id, source, when, pp, label, ...(side && { side }), ...(trained && { logit: Math.round(cardLogit({ pp, when }) * 1e4) / 1e4 }) };
}
