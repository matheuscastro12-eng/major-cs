// O que pesa em cada chamada agora: quem está lá, se dá tempo e o que ela custa. Só o que a transmissão já mostra.
import type { BookCall, LiveMatchState, LiveUnit, Side } from '../types.ts';
import { bookBlocker, bookSuits, CALL_BOOK } from './callBook.ts';
import type { CallOption, CallText } from './callStory.ts';
import { habitSite, knowsHabit } from './habits.ts';
import { allIn, callTarget, DEFUSE_SECONDS, FAKE_CHANCE, FAKE_CHANCE_EARLY, HOLD_SECONDS, KEEP_PRICE, LATE_ROUND_SECONDS, metresTo, PLANT_SECONDS, RUN_SPEED, siteLandmark, TRAP_CHANCE, WEAPONS } from './liveMatch.ts';
import { near, posted } from './roundRead.ts';
import * as exact from './exact.ts';

/** good: vale a pena agora. bad: não dá, ou custa caro. edge: dá, no limite. */
export type FactTone = 'good' | 'bad' | 'edge' | 'flat';
export interface CallFact extends CallText { tone: FactTone }

/**
 * Do pedido até a C4 no outro bomb. Medido em campo: além de andar, o time leva uns 19 s para se juntar e passar calado
 * por quem está perto.
 */
const ROTATE = { settle: 19, pace: RUN_SPEED * 1.08 };
/** Da ordem até o CT sair correndo para a bomba. */
const RETAKE_SETTLE = 1;
/** O toque no kit e a volta para desarmar de verdade. */
const TAP_SECONDS = 4;
/** Folga que a retomada pede. Com mais gente que eles basta pouca; empatado ou com um a menos, abaixo disto deu certo 1 em 25. */
const SPARE = { ahead: 6, even: 18 };
/** Dois a menos com a C4 no chão: em campo, 1 retomada dessas em 60 deu certo. */
const HOPELESS = 2;
/** Metade já vinha para o bomb da armadilha; do resto, esta parte troca. */
const TRAP_LANDS = 0.5 + 0.5 * TRAP_CHANCE;
/** Rounds em que eles já atacaram antes de o painel falar em costume, e a parte deles num bomb só que faz um. */
const ENOUGH_ROUNDS = 3;
const FAVOURITE = 0.6;

export const fact = (tone: FactTone, key: CallText['key'], params?: CallText['params']): CallFact => ({ tone, key, ...(params && { params }) });
const living = (m: LiveMatchState, side: Side): LiveUnit[] => m.units.filter((u) => u.alive && u.side === side);
const metres = (m: LiveMatchState, u: LiveUnit, site: 'A' | 'B') => metresTo(m, u, siteLandmark(m.mapId, site));

/** O que as armas vivas do time valem no próximo round. */
export const gunsWorth = (m: LiveMatchState, side: Side): number => living(m, side).reduce((sum, u) => sum + (WEAPONS[u.weapon].price >= KEEP_PRICE ? WEAPONS[u.weapon].price : 0), 0);

/** Segundos que sobram na C4 se o time retomar: com o primeiro que chega, ou esperando o segundo na porta. */
export function retakeSpare(m: LiveMatchState, together: boolean): number {
  const site = m.c4Site ?? m.targetSite, team = living(m, 'CT');
  const runs = team.map((u) => ({ at: metres(m, u, site) / RUN_SPEED + RETAKE_SETTLE, defuse: u.hasKit ? DEFUSE_SECONDS.kit : DEFUSE_SECONDS.bare }));
  const door = together ? runs.map((r) => r.at).sort((a, b) => a - b)[Math.min(1, runs.length - 1)] : 0;
  return m.c4TimerSec - Math.min(...runs.map((r) => Math.max(r.at, door) + r.defuse));
}

/** Quantos o time tem a menos que o outro. */
const short = (m: LiveMatchState, side: Side) => living(m, side === 'TR' ? 'CT' : 'TR').length - living(m, side).length;

function attackFact(m: LiveMatchState, { call }: CallOption): CallFact | null {
  if (call === 'SEGURAR_BOMB') {
    const cost = Math.round(Math.min(HOLD_SECONDS, m.roundClockSec - LATE_ROUND_SECONDS));
    return cost < 5 ? fact('bad', 'live.fact.noWait') : fact('flat', 'live.fact.wait', { sec: cost });
  }
  const { site, decoy } = callTarget(m, 'TR', call), carrier = m.units.find((u) => u.alive && u.hasC4);
  if (!site || !carrier) return null;
  const sec = Math.round(ROTATE.settle + metres(m, carrier, site) / ROTATE.pace);
  if (m.roundClockSec < sec + PLANT_SECONDS) return fact('bad', 'live.fact.noTime');
  // No online ninguém conta quantos o rival tem lá.
  if (m.tape) return fact('flat', 'live.fact.eta', { sec });
  const there = near(m, 'CT', site);
  if (call === 'ROTACIONAR') return there ? fact(there === 1 ? 'good' : there === 2 ? 'flat' : 'bad', 'live.fact.rotate', { count: there, sec }) : fact('good', 'live.fact.rotateFree', { sec });
  // A âncora do bomb de verdade não sai do lugar, então com um só defensor lá ele é quem pode cair.
  const free = living(m, 'CT').filter((u) => metres(m, u, site) < metres(m, u, decoy!)).length;
  if (!free) return fact('flat', 'live.fact.noPull', { site });
  const early = knowsHabit(m, 'ROTACIONA_CEDO');
  const pct = Math.round(100 * (1 - exact.pow(1 - (early ? FAKE_CHANCE_EARLY : FAKE_CHANCE), Math.max(1, free - 1))));
  return early ? fact('good', 'live.fact.biteEarly', { pct }) : fact(pct >= 80 ? 'good' : 'flat', 'live.fact.bite', { pct, sec });
}

/** Onde eles atacaram nos rounds deste mapa em que defendemos. */
function habitOf(m: LiveMatchState, site: 'A' | 'B'): { count: number; total: number } {
  const seen = m.roundLog.filter((r) => r.facts?.side === 'CT');
  return { count: seen.filter((r) => r.facts!.site === site).length, total: seen.length };
}

/** O costume deles neste bomb, com rounds bastantes para falar dele. */
export function habitFact(m: LiveMatchState, site: 'A' | 'B', key: CallText['key'] = 'live.fact.habit'): CallFact | null {
  const { count, total } = habitOf(m, site);
  return total >= ENOUGH_ROUNDS ? fact(count / total >= FAVOURITE ? 'good' : 'flat', key, { count, total }) : null;
}

function defendFact(m: LiveMatchState, { call, wanted }: CallOption): CallFact | null {
  if (call === 'SEGURAR_BOMB') return null;
  if (call === 'FAKE') {
    const { site, decoy } = callTarget(m, 'CT', call);
    if (m.tape) return null;
    return near(m, 'TR', decoy!) >= 2 ? fact('bad', 'live.fact.atDoor') : fact('good', 'live.fact.trap', { pct: Math.round(100 * TRAP_LANDS), site: site! });
  }
  const site = wanted!, theirs = near(m, 'TR', site), ours = near(m, 'CT', site);
  if (site === habitSite(m) && knowsHabit(m, 'EXECUCAO_REPETIDA')) return fact('good', 'live.hintRepeat');
  if (theirs >= 2) return fact(ours < theirs ? 'good' : 'flat', 'live.fact.near', { theirs, ours });
  // Ainda sem ninguém por perto, vale onde cada um foi posto: é a conta do alto da tela.
  return habitFact(m, site) ?? fact('flat', 'live.fact.ours', { ours: posted(m, 'CT')[site] });
}

function plantedFact(m: LiveMatchState, side: Side, { call }: CallOption): CallFact | null {
  if (side === 'TR') return knowsHabit(m, 'RETAKE_EM_FILA') ? fact('good', 'live.hintLine') : fact('flat', 'live.fact.boom', { sec: Math.ceil(m.c4TimerSec) });
  const spare = Math.floor(retakeSpare(m, call === 'SEGURAR_BOMB') - (call === 'FAKE' ? TAP_SECONDS : 0));
  if (spare < 0) return fact('bad', 'live.fact.noDefuse');
  const theirs = living(m, 'TR').length, fewer = short(m, 'CT');
  if (call === 'FAKE') return theirs ? fact('flat', 'live.fact.peek') : null;
  const tone = fewer >= HOPELESS ? 'bad' : fewer < 0 ? (spare < SPARE.ahead ? 'edge' : 'good') : spare < SPARE.even ? 'bad' : 'edge';
  return fact(tone, 'live.fact.odds', { ours: living(m, 'CT').length, theirs, sec: spare });
}

/**
 * O que a pessoa precisa saber antes de apertar este botão; o que o estudo do rival descobriu vem antes do resto. null: não
 * há nada a dizer que a tela já não diga.
 */
export function callFact(m: LiveMatchState, side: Side, option: CallOption): CallFact | null {
  if (option.call === 'SAVE' && allIn(m, side)) return fact('bad', 'live.fact.allIn');
  if (option.call === 'SAVE') return saveNow(m, side) ? fact('good', 'live.fact.saveNow') : null;
  if (m.c4State === 'planted') return plantedFact(m, side, option);
  return side === 'TR' ? attackFact(m, option) : defendFact(m, option);
}

/** Salvar é a boa saída: a C4 não dá mais para desarmar, ou eles são tantos a mais que o round já foi. */
function saveNow(m: LiveMatchState, side: Side): boolean {
  if (!gunsWorth(m, side)) return false;
  const fewer = short(m, side);
  if (side === 'CT' && m.c4State === 'planted') return fewer >= HOPELESS || retakeSpare(m, false) < 0;
  return fewer > HOPELESS || (fewer === HOPELESS && living(m, side).length === 1);
}

/** O que dizer de uma chamada do livro: por que não sai agora, por que é a hora, ou por que custa caro. No meio-termo, nada. */
export function bookFact(m: LiveMatchState, side: Side, call: BookCall, site?: 'A' | 'B'): CallFact | null {
  const blocker = bookBlocker(m, side, call, site);
  if (blocker) return blocker === 'PHASE' || blocker === 'MAP' ? null : fact('flat', `calls.block.${blocker}`, { men: CALL_BOOK[call].men });
  const suits = bookSuits(m, side, call, site);
  return suits === 'flat' ? null : fact(suits, `calls.${suits}.${call}`);
}
