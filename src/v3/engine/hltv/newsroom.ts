// A redação do portal: do fato para o título, o texto e o que muda na tabela. Só frase: não lê save nem guarda estado.
import type { FixtureOutcome } from '../career/formats.ts';
import type { FmRound } from '../career/types.ts';
import { decimalText, formatMoneyK, mapDisplayName } from '../career.ts';
import type { HltvArticleKind, MatchDrama, MatchStory } from './hltvEngine.ts';

/** O que o jogo mexeu no campeonato e no ranking. Quem não tem chave própria, como a solo, não manda. */
export interface MatchTable {
  /** Rodada em que o jogo aconteceu. */
  round?: FmRound;
  /** Para onde o clube vai depois dele. */
  outcome?: FixtureOutcome;
  /** Passar de fase aqui é chegar ao mata-mata. */
  toPlayoffs?: true;
  /** Próximo jogo da semana. */
  next?: { name: string; rank: number };
  /** Colocação final, quando a campanha acabou. */
  place?: [number, number];
  prizeK?: number;
  vrsDelta?: number;
  /** Posição no ranking depois do jogo. */
  rankTo?: number;
}

/** "o Major", "a Liga": circuito, campeonato e classificatório são masculinos; liga, copa e a marca do organizador, femininas. */
const MASCULINE_EVENT = /^(Major|CCT|CBCS|Circuito|Open Qualifier|Closed Qualifier|Thunderpick)/;
export const theEvent = (before: 'pel' | '', name: string) => `${before}${MASCULINE_EVENT.test(name) ? 'o' : 'a'} ${name}`;

/** O título de quem levou a taça, em duas versões. */
export const titleLines = (champion: string, runnerUp: string, event: string) =>
  [`${champion} conquista ${theEvent('', event)}`, `${champion} vence ${runnerUp} na final e fica com a taça`];
/** Pontos dentro de frase: 2064 → "2.064". A tradução troca o separador. */
export const pointsText = (points: number) => points.toLocaleString('pt-BR');
export const standingText = (rank: number, points: number) => `#${rank} no VRS, com ${pointsText(points)} pontos.`;
export const playerFacts = (p: { nick: string; age: number; stats: { rating: number } }) => `${p.nick} tem ${p.age} anos e rating ${decimalText(p.stats.rating)}.`;
/** Distância até quem está na frente. Com a diferença no fim, não há o que contar. */
export const gapTo = (points: number, above: { name: string; rank: number } | null | undefined) =>
  (above && points >= 2 ? `Faltam ${points} pontos para passar ${above.name}, #${above.rank}.` : '');
export const behindBy = (points: number, name: string) => (points >= 2 ? `${name} vem logo atrás, a ${points} pontos.` : '');

// ─── Partida ─────────────────────────────────────────────────────────────────

const LOST_IN = { R16: 'nas oitavas', QF: 'nas quartas', SF: 'na semifinal' } as const;
const GOES_TO = { R16: 'às quartas', QF: 'à semifinal', SF: 'à final' } as const;
const isKnockout = (r: FmRound | undefined): r is keyof typeof LOST_IN => !!r && Object.hasOwn(LOST_IN, r);
/** Do grupo direto para o mata-mata também é passar de fase. */
const goesThrough = (o?: FixtureOutcome) => o?.kind === 'QUALIFIED' || (o?.kind === 'ROUND' && isKnockout(o.round));
const inLower = (o?: FixtureOutcome) => o?.kind === 'ROUND' && o.round[0] === 'L';
/** Perder o próximo é ir embora: placar do suíço no limite ou o jogo de baixo do grupo. */
const onTheEdge = (o?: FixtureOutcome) => (o?.kind === 'RECORD' ? o.losses === 2 : o?.kind === 'ROUND' && (o.round === 'ELIM' || o.round === 'DECIDER'));

export interface Angle {
  kind: HltvArticleKind;
  weight: 1 | 2 | 3;
  /** Versões que contam o mesmo: sai uma delas. */
  headlines: string[];
  /** Só o placar, para quando as outras já estão na lista. */
  plain: string;
}

/** Placar com o maior na frente. */
export const scoreText = (a: number, b: number) => `${Math.max(a, b)}–${Math.min(a, b)}`;
const sidesOf = ({ user, opponent, scoreUser, scoreOpponent }: MatchStory) => (scoreUser > scoreOpponent ? [user, opponent] : [opponent, user]);

/** Quem ganhou, de quanto, onde e valendo o quê. */
export function leadOf(s: MatchStory): string {
  const [winner, loser] = sidesOf(s);
  return `${winner.name} fez ${scoreText(s.scoreUser, s.scoreOpponent)} em ${loser.name}${s.bestOf ? '' : ` na ${mapDisplayName(s.mapId)}`}, ${theEvent('pel', s.tournamentName)}.`;
}

/** O que é a notícia deste jogo: a taça, a eliminação, a virada, a zebra, a vaga e, sem nada disso, o placar. */
export function angleOf(s: MatchStory, d: MatchDrama): Angle {
  const us = s.user.name;
  const them = s.opponent.name;
  const [winner, loser] = sidesOf(s).map((c) => c.name);
  const { round, outcome, toPlayoffs } = s.table ?? {};
  const score = scoreText(s.scoreUser, s.scoreOpponent);
  const map = mapDisplayName(s.mapId);
  const big = s.major ? 3 : 2;
  const small = s.major ? 2 : 1;
  const plain = `${us} ${d.won ? 'vence' : 'perde para'} ${them} por ${score}`;
  const drama: HltvArticleKind = d.comebackFrom ? 'VIRADA' : d.collapseFrom ? 'COLAPSO' : d.upset ? 'ZEBRA' : 'RESULTADO';
  const tell = (kind: HltvArticleKind, weight: Angle['weight'], ...headlines: string[]): Angle => ({ kind, weight, headlines, plain });

  if (s.trophy && d.won) return tell('TITULO', 3, ...titleLines(us, them, s.tournamentName));
  if (round === 'F') return tell(drama, big, `${us} perde a final para ${them}`, `${them} vence ${us} na final e fica com a taça`);
  if (isKnockout(round)) {
    return d.won ? tell(drama, big, `${us} elimina ${them} ${LOST_IN[round]}`, `${us} passa por ${them} e vai ${GOES_TO[round]}`)
      : tell(drama, big, `${them} elimina ${us} ${LOST_IN[round]}`);
  }
  if (outcome?.kind === 'OUT') return tell(drama, big, `${them} elimina ${us}`, `${us} perde para ${them} e se despede do campeonato`);
  if (d.comebackFrom) {
    return tell('VIRADA', d.comebackFrom >= 6 ? 3 : big, `${us} sai de ${d.comebackFrom} rounds atrás e vira sobre ${them}`, `De ${d.comebackFrom} rounds atrás: ${us} vira sobre ${them}`);
  }
  if (d.upset === 'AZARAO') return tell('ZEBRA', big, `${us} derruba ${them}, #${s.opponent.rank} do mundo`);
  if (d.won && goesThrough(outcome)) return tell('RESULTADO', big, `${us} vence ${them} e ${toPlayoffs ? 'vai aos playoffs' : 'passa de fase'}`);
  if (d.collapseFrom) return tell('COLAPSO', 2, `${us} abre ${d.collapseFrom} rounds e deixa ${them} virar`, `${them} vira um jogo que era de ${us}`);
  if (d.upset) return tell('ZEBRA', 2, `${us} perde para ${them}, #${s.opponent.rank} do mundo`, `${us} cai para ${them} e estraga os palpites`);
  if (d.won && outcome?.kind === 'RECORD' && outcome.wins === 2) return tell('RESULTADO', small, `${us} vence ${them} e fica a uma vitória da vaga`);
  if (!d.won && onTheEdge(outcome)) return tell('RESULTADO', small, `${us} perde para ${them} e joga a vida na próxima`);
  if (!d.won && inLower(outcome)) return tell('RESULTADO', small, `${us} perde para ${them} e cai para a chave inferior`);
  if (s.bestOf) return tell('RESULTADO', small, ...(d.close ? [`${winner} vence ${loser} no último mapa`] : [plain, `${winner} fecha em ${score} sem dar chance`]));
  if (d.stomp) return tell('ATROPELO', 2, `${winner} atropela ${loser} na ${map}`, `${winner} fecha em ${score} sem dar chance`);
  return tell('RESULTADO', small, ...(d.close ? [`${winner} sobrevive a ${loser} na ${map}`] : [plain, `${winner} supera ${loser} na ${map}`]));
}

/** O que o resultado vale no campeonato: prêmio, vaga ou o que falta. */
function campaignText({ outcome, place, prizeK = 0 }: MatchTable): string[] {
  const prize = formatMoneyK(prizeK);
  if (place) {
    const [from, to] = place;
    if (to <= 2) return prizeK ? [`${to === 1 ? 'A taça' : 'O segundo lugar'} vale ${prize} em prêmios.`] : [];
    return [`A campanha termina entre o ${from}º e o ${to}º lugar${prizeK ? `, com ${prize} em prêmios` : ''}.`];
  }
  if (goesThrough(outcome)) return ['A vaga na próxima fase está garantida.'];
  if (inLower(outcome)) return ['Na chave inferior, outra derrota elimina.'];
  const edge = onTheEdge(outcome);
  if (outcome?.kind !== 'RECORD') return edge ? ['A próxima derrota elimina.'] : [];
  const { wins: won, losses } = outcome;
  return [`A campanha está em ${won}–${losses}.`, won === 2 ? (edge ? 'O próximo jogo vale a vaga.' : 'Falta uma vitória para a vaga.') : edge ? 'A próxima derrota elimina.' : ''];
}

/** O que o resultado vale no ranking. */
function rankText({ user, table: { vrsDelta = 0, rankTo = user.rank } = {} }: MatchStory): string {
  const points = Math.abs(vrsDelta);
  if (points < 2) return '';
  const [subject, verb, move] = vrsDelta > 0 ? ['A vitória', 'rende', rankTo < user.rank && 'leva'] : ['A derrota', 'custa', rankTo > user.rank && 'derruba'];
  return `${subject} ${verb} ${points} pontos de VRS${move ? ` e ${move} o time do #${user.rank} para o #${rankTo}` : ''}.`;
}

/** A frase que estava no ar, cobrada pelo placar. Vai sem ponto: quem fecha é a aspa. */
function wordText({ said }: MatchStory, won: boolean): string {
  if (!said) return '';
  return `O placar ${won ? 'deu razão' : 'respondeu'} ${said.by ? `a ${said.by}` : 'ao técnico'}, que tinha dito: “${said.quote}”`;
}

/** O texto da partida: o que decidiu e o que vem agora, o ranking e quem se destacou, os palpites, a frase que estava no ar. */
export function bodyOf(s: MatchStory, d: MatchDrama): string[] {
  const { user, table = {}, mvp, athlete } = s;
  const [winner, loser] = sidesOf(s);
  const swing = d.comebackFrom ? `O time chegou a estar ${d.comebackFrom} rounds atrás.` : d.collapseFrom ? `A vantagem chegou a ${d.collapseFrom} rounds.` : '';
  return [
    [swing, ...campaignText(table), table.next ? `O próximo jogo é contra ${table.next.name}, #${table.next.rank}.` : ''],
    [
      table.vrsDelta === undefined ? `${winner.name} é #${winner.rank} no VRS; ${loser.name}, #${loser.rank}.` : rankText(s),
      mvp ? `${mvp.nick} foi o melhor em campo, com rating ${decimalText(mvp.rating)}.` : '',
      athlete && athlete.nick !== mvp?.nick ? `${athlete.nick} fechou o jogo com rating ${decimalText(athlete.rating)}.` : '',
    ],
    [d.upset ? `Antes do jogo, ${s.crowdPct}% dos palpites estavam com ${user.name}.` : ''],
    [wordText(s, d.won)],
  ].map((sentences) => sentences.filter(Boolean).join(' ')).filter(Boolean);
}
