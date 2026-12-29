// O resumo que uma partida de Squad Battles assistida manda ao servidor, e a conferência que o servidor faz dele.
//
// Nível de autoridade: quem joga a partida assistida é o navegador, com ordens, pausas e lances da pessoa. O servidor não a
// refaz (com o mundo 3D são 4 a 6 s de processador e 300 a 465 MB por partida). O que ele garante é que o resumo descreve uma
// partida que as regras permitem: rounds em ordem, lado certo em cada um, motivo que combina com quem venceu, mapa que só
// acaba no último, prorrogação, metades sem eco, baixas e estatísticas que fecham com os rounds, e tempo de sobra para ela
// ter acontecido. Um resumo inventado, mas perfeitamente coerente, passa por esta conferência, e quem o alcança é a sequência:
// battleAudit.ts compara as vitórias da conta com a chance que o servidor calculou em cada abertura. O que uma partida rende
// segue limitado pela sessão de uso único, por um resultado por adversário e pelo teto diário (server/ut-battles.ts).
// A simulação rápida não usa nada disto: ela roda inteira no servidor.
import type { LiveMatchState, RoundEndReason, Side } from '../../types.ts';
import { isMapOver, opensHalf, swapsBy } from '../overtime.ts';
import { linesOfMatch } from './performance.ts';
import type { UtMatchLine } from './performance.ts';

export interface BattleRound {
  won: boolean;
  /** Lado do usuário. */
  side: Side;
  reason: RoundEndReason;
  planted: boolean;
  /** Mortes do usuário no round. */
  fallen: number;
  /** O primeiro abate foi nosso. */
  opened: boolean;
  /** Lado que entrou de arma barata contra compra cheia. */
  eco?: Side;
}

export interface BattleReport { rounds: BattleRound[]; lines: UtMatchLine[] }

export const battleReport = (match: LiveMatchState): BattleReport => ({
  rounds: match.roundLog.map(({ winner, reason, facts }) => ({
    won: winner === 'USER', side: facts?.side ?? 'TR', reason, planted: !!facts?.planted, fallen: facts?.fallen ?? 0, opened: !!facts?.opener?.mine,
    ...(facts?.eco ? { eco: facts.eco } : {}),
  })),
  lines: linesOfMatch(match),
});

/** O usuário abre a partida de TR e troca no intervalo e no meio de cada prorrogação. */
const sideAt = (round: number): Side => (swapsBy(round) % 2 ? 'CT' : 'TR');
const REASONS: readonly RoundEndReason[] = ['ELIMINACAO', 'BOMBA', 'DEFUSE', 'TEMPO'];
const STATS = ['kills', 'entryKills', 'clutches', 'flashAssists', 'headshots', 'awpKills'] as const;
const isCount = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function roundProblem(raw: unknown, round: number): string | null {
  if (!isObject(raw)) return 'vazio';
  const { won, side, reason, planted, fallen, opened, eco } = raw as Partial<Record<keyof BattleRound, unknown>>;
  if (typeof won !== 'boolean' || typeof planted !== 'boolean' || typeof opened !== 'boolean' || !isCount(fallen, 5)) return 'incompleto';
  if (side !== sideAt(round)) return 'lado trocado';
  const winner: Side = won ? side as Side : side === 'TR' ? 'CT' : 'TR';
  if (!REASONS.includes(reason as RoundEndReason)) return 'motivo desconhecido';
  if (reason === 'BOMBA' && !(winner === 'TR' && planted)) return 'explosão sem plant do TR';
  if (reason === 'DEFUSE' && !(winner === 'CT' && planted)) return 'defuse sem plant';
  if (reason === 'TEMPO' && !(winner === 'CT' && !planted)) return 'tempo esgotado com plant';
  if (reason === 'ELIMINACAO' && !won && fallen !== 5) return 'eliminado com gente viva';
  if (reason === 'ELIMINACAO' && winner === 'CT' && planted) return 'eliminação do CT com a bomba no chão';
  // Todo mundo abre a metade com o mesmo dinheiro: no pistol e na volta da prorrogação não existe eco contra compra cheia.
  if (eco !== undefined && eco !== 'TR' && eco !== 'CT') return 'compra desconhecida';
  if (eco !== undefined && (round === 1 || opensHalf(round))) return 'eco na abertura da metade';
  return null;
}

/** Por que este resumo não pode ser de uma partida com este placar e este quinteto. null quando pode. */
export function reportProblem(report: unknown, scoreUser: number, scoreOpponent: number, squad: readonly string[]): string | null {
  if (!isObject(report) || !Array.isArray(report.rounds) || !Array.isArray(report.lines)) return 'Falta o resumo dos rounds.';
  const { rounds, lines } = report;
  if (rounds.length !== scoreUser + scoreOpponent) return 'O número de rounds não bate com o placar.';
  let us = 0, them = 0, opened = 0, wiped = 0;
  for (const [i, raw] of rounds.entries()) {
    if (isMapOver(us, them)) return `O mapa já tinha acabado antes do round ${i + 1}.`;
    const problem = roundProblem(raw, i + 1);
    if (problem) return `Round ${i + 1}: ${problem}.`;
    const r = raw as BattleRound;
    if (r.won) us++;
    else them++;
    opened += Number(r.opened);
    wiped += Number(r.won && r.reason === 'ELIMINACAO');
  }
  if (us !== scoreUser || them !== scoreOpponent) return 'Os rounds não somam o placar.';

  if (lines.length !== squad.length || new Set(lines.map((l) => (isObject(l) ? l.cardId : null))).size !== squad.length) return 'As estatísticas não são dos cinco titulares.';
  const sum = { kills: 0, entryKills: 0, clutches: 0, flashAssists: 0, headshots: 0, awpKills: 0 };
  for (const line of lines) {
    if (!isObject(line) || !squad.includes(String(line.cardId))) return 'As estatísticas não são dos cinco titulares.';
    const l = line as unknown as UtMatchLine;
    if (STATS.some((k) => !isCount(l[k], rounds.length * 5))) return 'Estatística fora do possível.';
    if (Math.max(l.headshots, l.awpKills, l.entryKills) > l.kills) return 'Estatística maior que os abates.';
    for (const k of STATS) sum[k] += l[k];
  }
  if (sum.kills > rounds.length * 5 || sum.kills < wiped * 5) return 'Os abates não fecham com os rounds.';
  if (sum.entryKills !== opened) return 'Os primeiros abates não fecham com os rounds.';
  if (sum.clutches > us || sum.flashAssists > sum.kills) return 'Clutches ou flashes acima do possível.';
  return null;
}
