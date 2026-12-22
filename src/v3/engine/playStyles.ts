// PlayStyles: o que uma carta faz de diferente dentro do duelo. Valem para os dois lados e não sorteiam nada a mais.
import type { LiveMatchState, LiveUnit, PlayStyleId, Side } from '../types.ts';

export interface PlayStyleInfo {
  id: PlayStyleId;
  name: string;
  /** O efeito exato, pronto para exibir. */
  description: string;
}

/** Pontos percentuais por duelo, na escala dos planos táticos. Headshot e assistência são chance direta. */
export const PLAY_STYLE_VALUES = {
  ONE_TAPPER_HEADSHOT: 8, ICE_VEINS: 5, SMOKE_CRIMINAL: 10, IGL_MASTERMIND: 1.5, FLASH_ARCHITECT: 2.5, FLASH_ARCHITECT_ASSIST: 8, CLUTCH_MINISTER: 8,
} as const;

const V = PLAY_STYLE_VALUES;

export const PLAY_STYLES: Record<PlayStyleId, PlayStyleInfo> = {
  ONE_TAPPER: { id: 'ONE_TAPPER', name: 'One Tapper', description: `+${V.ONE_TAPPER_HEADSHOT} pontos de chance de headshot.` },
  ICE_VEINS: { id: 'ICE_VEINS', name: 'Sangue Frio', description: `+${V.ICE_VEINS}% nos duelos com a C4 plantada.` },
  SMOKE_CRIMINAL: { id: 'SMOKE_CRIMINAL', name: 'Smoke Criminal', description: `+${V.SMOKE_CRIMINAL}% nos duelos através da smoke.` },
  IGL_MASTERMIND: { id: 'IGL_MASTERMIND', name: 'Mente do IGL', description: `+${V.IGL_MASTERMIND}% para o time inteiro enquanto estiver vivo.` },
  FLASH_ARCHITECT: {
    id: 'FLASH_ARCHITECT', name: 'Arquiteto da Flash',
    description: `+${V.FLASH_ARCHITECT}% para o time na entrada do bomb e +${V.FLASH_ARCHITECT_ASSIST} pontos de chance de flash assist, enquanto estiver vivo.`,
  },
  CLUTCH_MINISTER: { id: 'CLUTCH_MINISTER', name: 'Ministro do Clutch', description: `+${V.CLUTCH_MINISTER}% quando é o último vivo.` },
};
export const PLAY_STYLE_IDS = Object.keys(PLAY_STYLES) as PlayStyleId[];

const has = (u: LiveUnit, id: PlayStyleId) => !!u.playStyles?.includes(id);
const teamHas = (m: LiveMatchState, side: Side, id: PlayStyleId) => m.units.some((u) => u.side === side && u.alive && has(u, id));

/** O time está entrando no bomb: execução de TR ou retomada de CT. */
export const isEntering = (m: LiveMatchState, side: Side): boolean => (side === 'TR' ? m.roundPhase === 'execute' : m.c4State === 'planted');

/** Pontos percentuais a favor deste jogador neste duelo. */
export function playStyleEdge(m: LiveMatchState, unit: LiveUnit, throughSmoke: boolean): number {
  let edge = 0;
  if (m.c4State === 'planted' && has(unit, 'ICE_VEINS')) edge += V.ICE_VEINS;
  if (throughSmoke && has(unit, 'SMOKE_CRIMINAL')) edge += V.SMOKE_CRIMINAL;
  if (m.clutch?.unitId === unit.id && has(unit, 'CLUTCH_MINISTER')) edge += V.CLUTCH_MINISTER;
  if (teamHas(m, unit.side, 'IGL_MASTERMIND')) edge += V.IGL_MASTERMIND;
  if (isEntering(m, unit.side) && teamHas(m, unit.side, 'FLASH_ARCHITECT')) edge += V.FLASH_ARCHITECT;
  return edge;
}

/** Somado à chance de headshot, 0..1. */
export const headshotBonus = (unit: LiveUnit): number => (has(unit, 'ONE_TAPPER') ? V.ONE_TAPPER_HEADSHOT / 100 : 0);

/** Somado à chance de flash assist do time, 0..1. */
export const flashArchitectBonus = (m: LiveMatchState, side: Side): number => (teamHas(m, side, 'FLASH_ARCHITECT') ? V.FLASH_ARCHITECT_ASSIST / 100 : 0);
