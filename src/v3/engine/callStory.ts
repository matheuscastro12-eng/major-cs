// A chamada contada em passos curtos: o que o time está fazendo, o que o outro lado fez, no que deu. Só lê o registro.
import { guideNow } from './guide.ts';
import type { TranslationKey, TranslationParams } from '../i18n/types';
import type { CallOrder, CallRecord, LiveMatchState, LiveQuickCall, LiveUnit, Side } from '../types.ts';
import { CALL_BOOK, isBookCall } from './callBook.ts';
import { KNOWN_HEAT } from './callPlays.ts';
import { openCall } from './calls.ts';

export type CallTone = 'wait' | 'good' | 'bad' | 'flat';
export interface CallText { key: TranslationKey; params?: TranslationParams }
export interface CallLine extends CallText { id: string; tone: CallTone }
/** Um botão do painel: a tecla, a chamada e, de CT, o bomb escolhido. */
export interface CallOption { key: string; call: LiveQuickCall; wanted?: 'A' | 'B' }

/** Quanto a etiqueta da ordem fica no jogador, em segundos de round. */
const TAG_SECONDS = { GO: 26, BAIT: 14, HOLD: 9, SAVE: 99, POST: 20 };
const FOOLED_SECONDS = 9;

/** O que dá para chamar agora. V segura e G guarda dos dois lados; o CT escolhe o bomb que quer fechar. */
export function callOptions(m: LiveMatchState, side: Side): CallOption[] {
  const save: CallOption = { key: 'G', call: 'SAVE' };
  const hold: CallOption = { key: 'V', call: 'SEGURAR_BOMB' };
  if (m.c4State === 'planted') return side === 'TR' ? [hold, save] : [{ key: 'Z', call: 'ROTACIONAR' }, { key: 'C', call: 'SEGURAR_BOMB' }, { key: 'B', call: 'FAKE' }, save];
  if (side === 'TR') return [{ key: 'Z', call: 'ROTACIONAR' }, { key: 'C', call: 'FAKE' }, hold, save];
  return [{ key: 'Z', call: 'ROTACIONAR', wanted: 'A' }, { key: 'C', call: 'ROTACIONAR', wanted: 'B' }, hold, { key: 'B', call: 'FAKE' }, save];
}

/** O nome da chamada, com os bombs dela. */
export function callName({ side, call, site, decoy, planted }: Pick<CallRecord, 'side' | 'call' | 'site' | 'decoy' | 'planted'>): CallText {
  if (call === 'SAVE') return { key: 'live.salvarArmas' };
  if (isBookCall(call)) return CALL_BOOK[call].sites ? { key: `calls.at.${call as 'EXECUTAR'}`, params: { site } } : { key: `calls.name.${call}` };
  if (side === 'TR') {
    if (planted) return { key: 'live.callProtect' };
    return call === 'ROTACIONAR' ? { key: 'live.callRotate', params: { site } } : call === 'FAKE' ? { key: 'live.callFake', params: { decoy, site } } : { key: 'live.callWait' };
  }
  if (planted) return call === 'ROTACIONAR' ? { key: 'live.callRetake', params: { site } } : call === 'FAKE' ? { key: 'live.callTap' } : { key: 'live.callGroup', params: { site } };
  return call === 'ROTACIONAR' ? { key: 'live.callStack', params: { site } } : call === 'FAKE' ? { key: 'live.callTrap', params: { decoy, site } } : { key: 'live.callHold' };
}

/**
 * Os passos da chamada até agora, do mais antigo ao mais novo. No PvP o que o outro lado fez com ela só chega no fim do
 * round: até lá a tela conta onde o time está, e não diz que o bomb estava vazio nem que ninguém percebeu.
 */
export function callLines(m: LiveMatchState, call: CallRecord): CallLine[] {
  const { side, site, decoy } = call;
  const lines: CallLine[] = [];
  const add = (id: string, tone: CallTone, key: TranslationKey, params?: TranslationParams) => lines.push({ id: `${call.id}:${id}`, tone, key, params });
  const who = call.fooled.map((id) => m.units.find((u) => u.id === id)?.nick).filter(Boolean).join(', ');
  const tested = call.testedAt !== null;
  const over = call.won !== null;
  const blind = !!m.tape && !over;
  const trip = () => (call.arrivedAt === null ? add('going', 'wait', 'live.callGoing', { site }) : add('arrived', 'flat', 'live.callArrived', { site }));
  if (call.call === 'SAVE') {
    if (!call.saved) add('saving', 'wait', 'live.callSaving');
    else add('saved', call.saved.guns ? 'good' : 'flat', 'live.callSaved', { guns: call.saved.guns, value: `$${call.saved.value}` });
    return lines;
  }
  if (call.heat && call.heat >= KNOWN_HEAT && !blind) add('known', 'bad', 'live.callKnown');
  for (const [mood, key, tone] of HEARD) {
    const nicks = call.orders.filter((o) => o.mood === mood && (mood === 'STUBBORN' || mood === 'DEAF' || !over)).flatMap((o) => m.units.find((u) => u.id === o.unitId)?.nick ?? []);
    if (nicks.length) add(`heard-${mood}`, tone, key, { who: nicks.join(', ') });
  }
  if (isBookCall(call.call)) {
    if (!over) {
      const going = call.orders.filter((o) => o.duty !== 'HOLD'), out = going.filter((o) => !o.way && o.mood !== 'STUBBORN').length;
      if (call.doneAt !== undefined) add('done', 'flat', 'live.callDone');
      else add('doing', 'wait', going.length ? 'live.callOut' : call.call === 'ROTACAO_CEDO' ? 'live.callNoise' : 'live.callPatience', { out, total: going.length });
    }
    if (side === 'TR' && call.site && !call.planted && !blind && call.arrivedAt !== null) add('there', !call.foesThere || call.foesThere < 2 ? 'good' : call.foesThere > 2 ? 'bad' : 'flat', call.foesThere ? 'live.callMet' : 'live.callEmpty', { site, count: call.foesThere });
  } else if (call.planted) {
    if (!over) add('planted', 'wait', side === 'TR' ? 'live.callGuard' : call.call === 'ROTACIONAR' ? 'live.callRetaking' : call.call === 'FAKE' ? 'live.callTapping' : 'live.callGrouping', { site });
  } else if (side === 'TR' && call.call === 'SEGURAR_BOMB') {
    if (tested) add('lure', who ? 'good' : 'flat', who ? 'live.callLured' : 'live.callNoLure', { who });
    else if (!over) add('patience', 'wait', 'live.callPatience');
  } else if (side === 'TR') {
    if (call.call === 'FAKE') {
      if (tested) add('bait', who ? 'good' : 'bad', who ? 'live.callBit' : 'live.callNoBite', { who });
      else if (!over && !(blind && m.roundElapsedSec >= call.baitAt!)) add('baiting', 'wait', 'live.callBaiting', { decoy });
    }
    if (!blind && call.noticedAt !== null && (call.arrivedAt === null || call.noticedAt < call.arrivedAt)) add('noticed', 'bad', 'live.callNoticed');
    if (blind) trip();
    else if (call.arrivedAt !== null) add('there', !call.foesThere || call.foesThere < 2 ? 'good' : call.foesThere > 2 ? 'bad' : 'flat', call.foesThere ? 'live.callMet' : 'live.callEmpty', { site, count: call.foesThere });
    else if (!over && call.noticedAt === null) add('quiet', 'wait', 'live.callQuiet');
  } else if (call.call === 'ROTACIONAR') {
    if (blind) trip();
    else if (call.arrivedAt !== null) add('there', call.foesThere ? 'bad' : 'good', call.foesThere ? 'live.callLate' : 'live.callEarly', { site });
    else if (!over) add('moving', 'wait', 'live.callMoving', { site });
  } else if (call.call === 'FAKE') {
    if (tested) add('trap', who ? 'good' : 'flat', who ? 'live.callTrapped' : 'live.callNoTrap', { site });
    else if (!over) add('trapping', 'wait', 'live.callTrapSet', { site });
  } else if (!over) add('discipline', 'wait', 'live.callDiscipline');
  if (over) {
    const why = callWhy(call);
    if (why) add('why', why.tone, why.key, why.params);
  }
  if (over) add('end', call.won ? 'good' : 'bad', call.won ? 'live.callWon' : 'live.callLost');
  return lines;
}

const HEARD = [['LATE', 'live.callLateMen', 'wait'], ['DUEL', 'live.callDuel', 'wait'], ['DEAF', 'live.callDeaf', 'bad'], ['STUBBORN', 'live.callStubborn', 'bad']] as const;

/** O que a chamada mudou no round, e o que mais pesou nisso: o rival já sabia, saiu desencontrada, ou a troca que veio depois dela. */
export function callWhy(call: CallRecord): (CallText & { tone: CallTone }) | null {
  if (call.won === null || !call.swing || call.call === 'SAVE' || !call.orders.some((o) => o.mood)) return null;
  const { kills, deaths } = call.swing, tone: CallTone = kills > deaths ? 'good' : kills < deaths ? 'bad' : 'flat';
  const missed = call.orders.filter((o) => o.mood === 'STUBBORN' || o.mood === 'DEAF' || o.way || o.lost).length;
  const key = !call.won && call.heat && call.heat >= KNOWN_HEAT ? 'live.why.known' : !call.won && missed >= 2 ? 'live.why.apart' : call.won && call.fit === 1 ? 'live.why.right' : !call.won && call.fit === -1 ? 'live.why.wrong' : 'live.why.trade';
  return { tone, key, params: { kills, deaths, missed } };
}

/** Quem ainda não saiu para cumprir: atrasado, em duelo, sem ouvir. Quem teimou não sai. */
const MOOD_TAG = { LATE: 'live.tagLate', DUEL: 'live.tagDuel', DEAF: 'live.tagDeaf', STUBBORN: 'live.tagStubborn' } as const;
const moodTag = ({ mood, way }: CallOrder): (CallText & { tone: CallTone }) | null =>
  (mood && mood !== 'NOW' && (way || mood === 'STUBBORN') ? { key: MOOD_TAG[mood], tone: mood === 'LATE' ? 'wait' : 'bad' } : null);

const DUTY_TAG = { AVANCA: 'guide.tagPush', SEGURA: 'live.tagHold', APOIA: 'guide.tagSupport' } as const;

/** A etiqueta de quem recebeu ordem na última chamada do usuário, ou de quem caiu nela. */
export function callTag(m: LiveMatchState, unit: LiveUnit): (CallText & { tone: CallTone }) | null {
  const duty = unit.side === m.userSide && m.roundPhase !== 'ended' ? guideNow(m, unit) : null;
  if (duty) return { key: DUTY_TAG[duty], tone: 'flat' };
  const call = openCall(m, m.userSide);
  if (!call || !unit.alive || m.roundPhase === 'ended') return null;
  const now = m.roundElapsedSec;
  if (call.fooled.includes(unit.id)) return now - (call.testedAt ?? now) < FOOLED_SECONDS ? { key: 'live.tagFooled', tone: 'good' } : null;
  const order = call.orders.find((o) => o.unitId === unit.id);
  if (!order || now - call.at > TAG_SECONDS[order.duty]) return null;
  const heard = moodTag(order);
  if (heard) return heard;
  if (call.doneAt !== undefined) return null;
  if (isBookCall(call.call) && order.duty === 'GO' && (!call.site || call.arrivedAt !== null)) return { key: 'live.tagOnIt', tone: 'flat' };
  if (order.duty === 'POST') return { key: 'live.tagPost', tone: 'flat' };
  if (order.duty === 'GO') return call.arrivedAt !== null || !call.site ? null : { key: 'live.tagGo', params: { site: call.site }, tone: 'flat' };
  if (order.duty === 'BAIT') return { key: 'live.tagBait', params: { site: call.decoy }, tone: 'flat' };
  return { key: order.duty === 'HOLD' ? 'live.tagHold' : 'live.tagSave', tone: 'flat' };
}
