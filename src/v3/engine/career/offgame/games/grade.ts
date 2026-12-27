// A nota de todos os jogos: 0,35 para quem ficou até o fim, 1 para a noite perfeita. Regra pura.
/**
 * `raw`: 0 a 1 do que foi feito. `bend` acerta a régua de cada jogo para uma pessoa comum ficar entre 0,5 e 0,75, com a comissão em 0,5:
 * quanto maior, mais capricho a nota pede. O perfeito e o parado não mudam.
 */
export const grade = (raw: number, bend: number): number => 0.35 + 0.65 * Math.min(1, Math.max(0, raw)) ** bend;
