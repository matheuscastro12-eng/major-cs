// A pergunta do round: na hora em que algo muda, o jogo oferece duas saídas ao técnico, e cada uma é a mesma chamada do
// painel. Só as viradas em que a escolha mudou o round na medida ficaram. Retomada, bomba caída, entrada travada, reforço no
// escuro e guardar a arma foram medidos e saíram: ou uma saída ganhava sempre, ou nenhuma ajudava.
// Aqui não se gasta o rng da partida nem se muda a simulação: sem resposta, tudo segue igual.
import type { LiveAsk, LiveMatchState, LiveUnit, MomentKind, MomentOption, Side } from '../types.ts';
import { bookBlocker, isBookCall } from './callBook.ts';
import { bookFact, callFact, fact } from './callFacts.ts';
import type { CallFact } from './callFacts.ts';
import { drillOf, heedOf } from './callObey.ts';
import type { CallText } from './callStory.ts';
import { openCall } from './calls.ts';
import { applyLiveQuickCall, metresTo, siteLandmark } from './liveMatch.ts';
import { clutchOffer } from './minigames/matchMinigames.ts';
import { near } from './roundRead.ts';

/** Uma por round e, no mapa todo, até oito, soltas ao longo dele. */
export const MAX_MOMENTS = 8;
const ROUNDS_EACH = 3;
/** Segundos de jogo em que a pergunta fica aberta, e a velocidade da partida enquanto isso: na tela dá uns oito segundos. */
export const MOMENT_SECONDS = 2.6;
export const MOMENT_SPEED = MOMENT_SECONDS / 8;
/** O último abate precisa ter sido visto antes de o cartão subir. */
const AFTER_KILL = 1;
/** Com menos relógio que isto não dá mais para trocar de bomb. */
const LATE_CLOCK = 48;
/** Dois ou mais deles, vistos ou ouvidos há pouco, a esta distância do bomb. */
const CROWD = 2;
const CROWD_M = 34;
const FRESH_SEC = 5;
/** Com três nossos no bomb não há mais quem chamar. */
const FULL_SITE = 3;

const living = (m: LiveMatchState, side: Side): LiveUnit[] => m.units.filter((u) => u.alive && u.side === side);
const other = (side: Side): Side => (side === 'TR' ? 'CT' : 'TR');

/** O bomb em que a defesa sabe que tem gente deles. Empate não diz nada. */
function crowded(m: LiveMatchState): 'A' | 'B' | null {
  const { sim } = m;
  if (!sim) return null;
  const known = m.units.filter((u, i) => { const seen = sim.know.CT[i]; return u.alive && u.side === 'TR' && !!seen && sim.t - seen.t < FRESH_SEC; });
  const [a, b] = (['A', 'B'] as const).map((site) => known.filter((u) => metresTo(m, u, siteLandmark(m.mapId, site)) < CROWD_M).length);
  return Math.max(a, b) < CROWD || a === b ? null : a > b ? 'A' : 'B';
}

/** Só entra a saída que o painel aceitaria agora. */
const works = (m: LiveMatchState, side: Side, { call, site }: MomentOption): boolean => !isBookCall(call) || !bookBlocker(m, side, call, site);

/** A virada que está em campo, com as saídas dela. */
function turn(m: LiveMatchState): { kind: MomentKind; options: MomentOption[] } | null {
  const side = m.userSide, us = living(m, side).length, them = living(m, other(side)).length, setup = m.roundPhase === 'setup';
  if (us < 2 || !them || m.c4State !== 'carried') return null;
  if (side === 'TR') {
    // Depois da primeira morte: entrar calado, em qual bomb? O mais vazio ajuda, o mais cheio custa o round.
    if (!setup || us === them || m.roundClockSec < LATE_CLOCK || !m.units.some((u) => u.alive && u.hasC4)) return null;
    return { kind: us > them ? 'AHEAD' : 'BEHIND', options: (['A', 'B'] as const).map((site) => ({ call: 'CONTATO', site })) };
  }
  // De CT só com notícia deles: mandar gente para um bomb no escuro piorou o round na medida.
  const site = crowded(m);
  return site && near(m, 'CT', site) < FULL_SITE ? { kind: 'SEEN', options: [{ call: 'ROTACIONAR', site }, { call: 'CRUZADO', site }] } : null;
}

/** A pergunta que cabe neste instante, ou null. Só lê. */
export function momentOf(m: LiveMatchState): { kind: MomentKind; options: MomentOption[] } | null {
  if (m.solo || m.tape || !m.sim || m.finished || m.roundPhase === 'ended') return null;
  const asks = m.asks ?? [], last = asks.at(-1);
  // Estas viradas acontecem quase todo round: em dois seguidos a pergunta cansa.
  if ((last && last.round >= m.round - 1) || asks.length >= Math.min(MAX_MOMENTS, 1 + Math.floor(m.round / ROUNDS_EACH))) return null;
  const kill = m.roundKills.at(-1);
  if (kill && m.roundElapsedSec - kill.t < AFTER_KILL) return null;
  // Quem já chamou neste round está conduzindo, e o clutch tem a tela dele.
  const call = openCall(m, m.userSide);
  if ((call && !call.rehearsed) || m.coach?.pending || clutchOffer(m)) return null;
  const found = turn(m);
  if (!found) return null;
  const options = found.options.filter((o) => works(m, m.userSide, o));
  return options.length >= 2 ? { kind: found.kind, options } : null;
}

const opened = new WeakMap<LiveMatchState, LiveMatchState>();
/** O mesmo instante com a pergunta aberta. A mesma entrada devolve sempre o mesmo objeto: é dele que o rolo é gravado. */
export function openMoment(m: LiveMatchState): LiveMatchState {
  const done = opened.get(m);
  if (done) return done;
  const found = momentOf(m);
  if (!found) return m;
  const side = m.userSide, at = m.roundElapsedSec;
  const ask: LiveAsk = { ...found, round: m.round, at, until: at + MOMENT_SECONDS, us: living(m, side).length, them: living(m, other(side)).length };
  const next = { ...m, asks: [...(m.asks ?? []), ask] };
  opened.set(m, next);
  return next;
}

/** A pergunta que ainda aceita resposta. Uma chamada pelo painel também responde. */
export function askOpen(m: LiveMatchState): LiveAsk | null {
  const ask = m.asks?.at(-1);
  if (!ask || ask.round !== m.round || ask.pick !== undefined || m.finished || m.roundPhase === 'ended' || m.roundElapsedSec >= ask.until) return null;
  const call = openCall(m, m.userSide);
  return call && !call.rehearsed ? null : ask;
}

/** Ainda vale agora: em dois segundos a bomba pode cair, ou o time perder quem a chamada exige. */
export const optionReady = (m: LiveMatchState, option: MomentOption): boolean => works(m, m.userSide, option);

/** A resposta. `null` deixa com o IGL. A escolha é a chamada do painel, com a mesma obediência. */
export function answerMoment(m: LiveMatchState, index: number | null): LiveMatchState {
  const ask = askOpen(m), option = index === null ? null : ask?.options[index];
  if (!ask || option === undefined) return m;
  const note = (x: LiveMatchState, change: Partial<LiveAsk>) => ({ ...x, asks: [...x.asks!.slice(0, -1), { ...ask, ...change }] });
  if (!option) return note(m, { pick: null });
  if (!optionReady(m, option)) return m;
  const next = applyLiveQuickCall(m, m.userSide, option.call, option.site);
  return next === m ? m : note(next, { pick: index, callId: next.calls!.at(-1)!.id });
}

export interface OptionRead { fact: CallFact | null; drill: number | null; /** Segundos até sair, e quem tende a não obedecer. */ sec: number; doubt: string[] }
/** O que a pessoa lê antes de escolher: quem está lá, quanto o time sabe disto e quem pode não ouvir. */
export function readOption(m: LiveMatchState, { call, site }: MomentOption): OptionRead {
  const side = m.userSide;
  return {
    fact: isBookCall(call) ? fact(bookFact(m, side, call, site)?.tone ?? 'flat', 'live.fact.near', { theirs: near(m, other(side), site!), ours: near(m, side, site!) }) : callFact(m, side, { key: '', call, wanted: site }),
    drill: m.board?.drills ? Math.round(drillOf(m, side, call)) : null, ...heedOf(m, side, call),
  };
}

export interface MomentResult { ask: LiveAsk; option: MomentOption; won: boolean; kills: number; deaths: number }
/** O que veio depois da escolha, com o round já fechado. */
export function resultOf(m: LiveMatchState, ask: LiveAsk): MomentResult | null {
  const call = ask.callId ? m.calls?.find((c) => c.id === ask.callId) : undefined;
  if (!call || call.won === null || typeof ask.pick !== 'number') return null;
  return { ask, option: ask.options[ask.pick], won: call.won, kills: call.swing?.kills ?? 0, deaths: call.swing?.deaths ?? 0 };
}
/** As decisões do mapa, para o relatório. */
export const momentResults = (m: LiveMatchState): MomentResult[] => (m.asks ?? []).flatMap((ask) => resultOf(m, ask) ?? []);
/** Uma linha: como estava, e o que veio depois da escolha. O placar de abates não quebra no traço. */
export const momentLine = ({ ask, kills, deaths }: MomentResult): CallText => ({ key: 'moment.after', params: { us: ask.us, them: ask.them, kills, deaths: `\u2060${deaths}` } });
