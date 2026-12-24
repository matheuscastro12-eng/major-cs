// A chamada contada em passos curtos: o que o time está fazendo, o que o outro lado fez, no que deu. Só lê o registro.
import type { TranslationKey, TranslationParams } from '../i18n/types';
import type { CallRecord, LiveMatchState, LiveQuickCall, LiveUnit, Side } from '../types.ts';
import { openCall } from './calls.ts';
import { habitSite, knowsHabit } from './habits.ts';

export type CallTone = 'wait' | 'good' | 'bad' | 'flat';
export interface CallText { key: TranslationKey; params?: TranslationParams }
export interface CallLine extends CallText { id: string; tone: CallTone }
/** Um botão do painel: a tecla, a chamada e, de CT, o bomb escolhido. */
export interface CallOption { key: string; call: LiveQuickCall; wanted?: 'A' | 'B' }

/** Quanto a etiqueta da ordem fica no jogador, em segundos de round. */
const TAG_SECONDS = { GO: 26, BAIT: 14, HOLD: 9, SAVE: 99 };
const FOOLED_SECONDS = 9;

/** O que dá para chamar agora. V segura e G guarda dos dois lados; o CT escolhe o bomb que quer fechar. */
export function callOptions(m: LiveMatchState, side: Side): CallOption[] {
  const save: CallOption = { key: 'G', call: 'SAVE' };
  const hold: CallOption = { key: 'V', call: 'SEGURAR_BOMB' };
  if (m.c4State === 'planted') return side === 'TR' ? [hold, save] : [{ key: 'Z', call: 'ROTACIONAR' }, { key: 'C', call: 'SEGURAR_BOMB' }, { key: 'B', call: 'FAKE' }, save];
  if (side === 'TR') return [{ key: 'Z', call: 'ROTACIONAR' }, { key: 'C', call: 'FAKE' }, hold, save];
  return [{ key: 'Z', call: 'ROTACIONAR', wanted: 'A' }, { key: 'C', call: 'ROTACIONAR', wanted: 'B' }, hold, { key: 'B', call: 'FAKE' }, save];
}

/** O que o estudo do rival diz sobre esta chamada agora. É a hora de usar o que se descobriu. */
export function callHint(m: LiveMatchState, { call, wanted }: Pick<CallOption, 'call' | 'wanted'>): TranslationKey | null {
  const planted = m.c4State === 'planted';
  if (m.userSide === 'TR') {
    if (!planted && call === 'FAKE' && knowsHabit(m, 'ROTACIONA_CEDO')) return 'live.hintEarly';
    return planted && call === 'SEGURAR_BOMB' && knowsHabit(m, 'RETAKE_EM_FILA') ? 'live.hintLine' : null;
  }
  return !planted && call === 'ROTACIONAR' && wanted === habitSite(m) && knowsHabit(m, 'EXECUCAO_REPETIDA') ? 'live.hintRepeat' : null;
}

/** O nome da chamada, com os bombs dela. */
export function callName({ side, call, site, decoy, planted }: Pick<CallRecord, 'side' | 'call' | 'site' | 'decoy' | 'planted'>): CallText {
  if (call === 'SAVE') return { key: 'live.salvarArmas' };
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
  if (call.planted) {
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
  if (over) add('end', call.won ? 'good' : 'bad', call.won ? 'live.callWon' : 'live.callLost');
  return lines;
}

/** A etiqueta de quem recebeu ordem na última chamada do usuário, ou de quem caiu nela. */
export function callTag(m: LiveMatchState, unit: LiveUnit): (CallText & { tone: CallTone }) | null {
  const call = openCall(m, m.userSide);
  if (!call || !unit.alive || m.roundPhase === 'ended') return null;
  const now = m.roundElapsedSec;
  if (call.fooled.includes(unit.id)) return now - (call.testedAt ?? now) < FOOLED_SECONDS ? { key: 'live.tagFooled', tone: 'good' } : null;
  const order = call.orders.find((o) => o.unitId === unit.id);
  if (!order || now - call.at > TAG_SECONDS[order.duty]) return null;
  if (order.duty === 'GO') return call.arrivedAt !== null || !call.site ? null : { key: 'live.tagGo', params: { site: call.site }, tone: 'flat' };
  if (order.duty === 'BAIT') return { key: 'live.tagBait', params: { site: call.decoy }, tone: 'flat' };
  return { key: order.duty === 'HOLD' ? 'live.tagHold' : 'live.tagSave', tone: 'flat' };
}
