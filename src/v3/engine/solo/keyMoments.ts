// Momentos-chave da carreira solo: quando aparecem na partida 3D, quanto valem e o que mudam no round.
import { makeRng, pick } from '../../../engine/rng.ts';
import type { LiveMatchState, LiveQuickCall, LiveUnit, MapMeta, PlayerAttributes } from '../../types.ts';
import { ATTR, clamp, hashSeed } from '../career.ts';
import {
  addLiveComm, applyLiveQuickCall, applyScriptedKills, getOpponentScore, getUserScore, isPistolRound, nudgeTilt, tickLiveMatch,
} from '../liveMatch.ts';
import {
  computeClutchHeartbeat, createFlickChallenge, createHoldChallenge, createSprayChallenge, recordFeat,
} from '../minigames/matchMinigames.ts';
import type {
  FlickChallenge, HoldChallenge, MinigameKind, MinigameResult, PointerKind, SprayChallenge,
} from '../minigames/matchMinigames.ts';
import { SOLO_PERKS, START_MORALE } from './content.ts';
import { stagePoints } from './home.ts';
import { isMapPoint, opensHalf, REGULATION_ROUNDS, roundsToWin } from '../overtime.ts';
import type {
  SoloCareerState, SoloKeyMoment, SoloMomentChoice, SoloMomentKind, SoloMomentResult, SoloPlayer, SoloRisk, SoloStake,
} from './types.ts';

export const MAX_MOMENTS_PER_MATCH = 7;
/** Momento que já apareceu dá a vez aos outros: só volta depois de dois diferentes ou, se nada mais acontece, de seis rounds. */
const REPEAT_AFTER = { others: 2, rounds: 6 };
/** Fatia de tempo entre duas checagens. Curta para o 4x não pular um clutch. */
const CHECK_EVERY_SEC = 0.25;

export function getSoloAttributes(player: SoloPlayer): PlayerAttributes {
  const attributes = [...player.attributes] as PlayerAttributes;
  for (const perk of SOLO_PERKS) {
    if (player.perks.includes(perk.id)) for (const [at, bonus] of perk.attributes) attributes[at] = Math.min(99, attributes[at] + bonus);
  }
  return attributes;
}

// ─── Escolhas ────────────────────────────────────────────────────────────────

export interface MomentOutcome {
  /** Abates do jogador, limitados a quem está vivo. */
  kills?: number;
  dies?: boolean;
  /** Fecha o round pela C4: defuse para o CT, explosão para o TR. */
  bomb?: 'DEFUSE' | 'EXPLODE';
  call?: LiveQuickCall;
  /** Pontos percentuais para o time até o fim do round. */
  teamPct?: number;
  tilt: number;
  trust: number;
  hype: number;
}

interface ChoiceSpec {
  id: string;
  label: string;
  description: string;
  risk: SoloRisk;
  attributes: number[];
  /** Chance com atributos em 72 e um adversário só. */
  base: number;
  /** Pontos perdidos por adversário além do primeiro. */
  perEnemy?: number;
  win: MomentOutcome;
  lose: MomentOutcome;
}

const { AIM, REFLEXO, POSICIONAMENTO, UTILITARIO, CLUTCH, COMUNICACAO, LIDERANCA, CONSISTENCIA, MENTAL } = ATTR;
const ALL = 5;

const clutchChoices = (m: LiveMatchState): ChoiceSpec[] => {
  const planted = m.c4State === 'planted';
  const isolate: ChoiceSpec = {
    id: 'isolar', label: 'Isolar os duelos', description: 'Um ângulo por vez, sempre no 1v1.', risk: 'MEDIO',
    attributes: [CLUTCH, POSICIONAMENTO, AIM], base: 62, perEnemy: 9,
    win: { kills: ALL, tilt: 22, trust: 4, hype: 6 }, lose: { dies: true, tilt: -10, trust: -1, hype: 0 },
  };
  const save: ChoiceSpec = {
    id: 'guardar', label: 'Guardar a arma', description: 'O próximo round também vale. Some do mapa.', risk: 'BAIXO',
    attributes: [POSICIONAMENTO, MENTAL], base: 82, perEnemy: 2,
    win: { call: 'SAVE', tilt: 0, trust: 1, hype: -2 }, lose: { dies: true, tilt: -12, trust: -2, hype: -2 },
  };
  if (planted && m.userSide === 'CT') {
    return [isolate, {
      id: 'ninja', label: 'Defuse ninja', description: 'Fumaça no pé, kit na mão, coragem no resto.', risk: 'ALTO',
      attributes: [MENTAL, CLUTCH, UTILITARIO], base: 46, perEnemy: 4,
      win: { bomb: 'DEFUSE', tilt: 30, trust: 5, hype: 11 }, lose: { dies: true, tilt: -16, trust: -4, hype: 1 },
    }, save];
  }
  const rush: ChoiceSpec = {
    id: 'avancar', label: 'Avançar no barulho', description: 'Eles esperam você parado. Vai na direção do som.', risk: 'ALTO',
    attributes: [REFLEXO, AIM, CLUTCH], base: 52, perEnemy: 10,
    win: { kills: ALL, tilt: 30, trust: 3, hype: 11 }, lose: { dies: true, tilt: -16, trust: -4, hype: 0 },
  };
  if (planted) {
    return [isolate, rush, {
      id: 'tempo', label: 'Jogar pelo tempo da C4', description: 'A bomba é sua parceira. Atrasa e sobrevive.', risk: 'BAIXO',
      attributes: [POSICIONAMENTO, MENTAL, CONSISTENCIA], base: 66, perEnemy: 9,
      win: { bomb: 'EXPLODE', tilt: 14, trust: 5, hype: 3 }, lose: { dies: true, tilt: -10, trust: -1, hype: 0 },
    }];
  }
  return [isolate, rush, save];
};

const MOMENT_CHOICES: Record<SoloMomentKind, (m: LiveMatchState) => ChoiceSpec[]> = {
  CLUTCH: clutchChoices,
  ENTRY: () => [
    { id: 'seco', label: 'Entrar seco', description: 'Sem flash, sem aviso. Dois ângulos em meio segundo.', risk: 'ALTO', attributes: [REFLEXO, AIM], base: 50, win: { kills: 2, teamPct: 6, tilt: 18, trust: 2, hype: 6 }, lose: { dies: true, tilt: -10, trust: -3, hype: 0 } },
    { id: 'flash', label: 'Pedir a flash e entrar junto', description: 'Um segundo a mais, um cego a mais.', risk: 'MEDIO', attributes: [REFLEXO, UTILITARIO, COMUNICACAO], base: 62, win: { kills: 1, teamPct: 9, tilt: 10, trust: 3, hype: 2 }, lose: { dies: true, tilt: -7, trust: -1, hype: 0 } },
    { id: 'trade', label: 'Entrar para ser trocado', description: 'Você cai, o time entra. Alguém precisa fazer isso.', risk: 'BAIXO', attributes: [CONSISTENCIA, COMUNICACAO], base: 74, win: { kills: 1, dies: true, teamPct: 12, tilt: 0, trust: 5, hype: 0 }, lose: { dies: true, tilt: -5, trust: 1, hype: 0 } },
  ],
  RETAKE: () => [
    { id: 'seco', label: 'Retake seco pelo CT', description: 'Não dá tempo de esperar. Você na frente.', risk: 'ALTO', attributes: [AIM, REFLEXO, MENTAL], base: 46, win: { kills: 3, call: 'ROTACIONAR', tilt: 20, trust: 3, hype: 8 }, lose: { dies: true, tilt: -12, trust: -3, hype: 0 } },
    { id: 'flash', label: 'Coordenar flash e entrada dupla', description: 'Cegar o bomb e entrar por dois lados.', risk: 'MEDIO', attributes: [UTILITARIO, COMUNICACAO, POSICIONAMENTO], base: 58, win: { kills: 2, call: 'ROTACIONAR', teamPct: 10, tilt: 12, trust: 4, hype: 4 }, lose: { dies: true, teamPct: -4, tilt: -8, trust: -1, hype: 0 } },
    { id: 'cobertura', label: 'Cobrir quem vai defusar', description: 'Ângulo longo. Ninguém encosta no kit.', risk: 'BAIXO', attributes: [POSICIONAMENTO, CONSISTENCIA], base: 68, win: { kills: 1, call: 'ROTACIONAR', teamPct: 8, tilt: 6, trust: 3, hype: 1 }, lose: { teamPct: -4, tilt: -5, trust: -1, hype: 0 } },
  ],
  ECO_DEAGLE: () => [
    { id: 'cabeca', label: 'Só cabeça, à distância', description: 'Sete balas. Você precisa de duas.', risk: 'ALTO', attributes: [AIM, MENTAL], base: 40, win: { kills: 2, teamPct: 6, tilt: 24, trust: 2, hype: 10 }, lose: { dies: true, tilt: -4, trust: -1, hype: 0 } },
    { id: 'quina', label: 'Colar na quina', description: 'De perto a Deagle vira espingarda.', risk: 'MEDIO', attributes: [POSICIONAMENTO, REFLEXO], base: 54, win: { kills: 1, teamPct: 6, tilt: 12, trust: 2, hype: 4 }, lose: { dies: true, tilt: -4, trust: 0, hype: 0 } },
    { id: 'stack', label: 'Pedir o stack dos cinco', description: 'Todo mundo no mesmo bomb. Se acertar o lado, é roubo.', risk: 'BAIXO', attributes: [COMUNICACAO, LIDERANCA], base: 60, win: { teamPct: 12, tilt: 6, trust: 3, hype: 1 }, lose: { teamPct: -6, tilt: -3, trust: 0, hype: 0 } },
  ],
  CALL_IGL: () => [
    { id: 'ousada', label: 'Jogada nunca treinada', description: 'Ninguém no mundo tem demo disso.', risk: 'ALTO', attributes: [LIDERANCA, MENTAL], base: 46, win: { teamPct: 18, tilt: 16, trust: 6, hype: 7 }, lose: { teamPct: -10, tilt: -10, trust: -6, hype: -1 } },
    { id: 'fake', label: 'Fake e troca de bomb', description: 'Barulho de um lado, C4 do outro.', risk: 'MEDIO', attributes: [LIDERANCA, UTILITARIO, COMUNICACAO], base: 57, win: { call: 'FAKE', teamPct: 12, tilt: 9, trust: 4, hype: 3 }, lose: { call: 'FAKE', teamPct: -7, tilt: -6, trust: -3, hype: 0 } },
    { id: 'padrao', label: 'O feijão com arroz', description: 'O padrão que o time faz de olho fechado.', risk: 'BAIXO', attributes: [CONSISTENCIA, COMUNICACAO], base: 72, win: { teamPct: 7, tilt: 4, trust: 2, hype: 0 }, lose: { teamPct: -3, tilt: -3, trust: -1, hype: 0 } },
  ],
  PICK_AWP: () => [
    { id: 'duplo', label: 'Buscar dois no mesmo ângulo', description: 'O primeiro cai. O segundo vem ver o que houve.', risk: 'ALTO', attributes: [AIM, REFLEXO], base: 44, win: { kills: 2, teamPct: 4, tilt: 20, trust: 2, hype: 8 }, lose: { dies: true, tilt: -10, trust: -4, hype: 0 } },
    { id: 'pick', label: 'Pick e recuo', description: 'Uma bala e volta para trás da parede.', risk: 'MEDIO', attributes: [AIM, POSICIONAMENTO], base: 58, win: { kills: 1, teamPct: 6, tilt: 10, trust: 3, hype: 3 }, lose: { dies: true, tilt: -8, trust: -2, hype: 0 } },
    { id: 'segurar', label: 'Segurar a linha', description: 'Quem tiver pressa que apareça.', risk: 'BAIXO', attributes: [POSICIONAMENTO, CONSISTENCIA], base: 62, win: { kills: 1, tilt: 5, trust: 2, hype: 1 }, lose: { tilt: -2, trust: 0, hype: 0 } },
  ],
  LURK: () => [
    { id: 'costas', label: 'Aparecer nas costas', description: 'Eles olham para o bomb. Você olha para eles.', risk: 'ALTO', attributes: [POSICIONAMENTO, MENTAL, AIM], base: 47, win: { kills: 2, teamPct: 6, tilt: 18, trust: 3, hype: 8 }, lose: { dies: true, tilt: -10, trust: -3, hype: 0 } },
    { id: 'corte', label: 'Cortar a rotação', description: 'Um abate no corredor certo isola o bomb.', risk: 'MEDIO', attributes: [POSICIONAMENTO, REFLEXO], base: 58, win: { kills: 1, teamPct: 8, tilt: 10, trust: 3, hype: 3 }, lose: { dies: true, tilt: -7, trust: -1, hype: 0 } },
    { id: 'info', label: 'Só trazer informação', description: 'Contar passos também ganha round.', risk: 'BAIXO', attributes: [COMUNICACAO, CONSISTENCIA], base: 74, win: { teamPct: 8, tilt: 3, trust: 3, hype: 0 }, lose: { teamPct: -2, tilt: -2, trust: 0, hype: 0 } },
  ],
  ANCORA: () => [
    { id: 'peek', label: 'Abrir na cara da execução', description: 'Antes da smoke fechar, três pela frente.', risk: 'ALTO', attributes: [AIM, REFLEXO, MENTAL], base: 40, win: { kills: 3, tilt: 24, trust: 3, hype: 10 }, lose: { dies: true, tilt: -10, trust: -4, hype: 0 } },
    { id: 'crossfire', label: 'Crossfire com o parceiro', description: 'Quem olhar para um morre para o outro.', risk: 'MEDIO', attributes: [POSICIONAMENTO, COMUNICACAO], base: 56, win: { kills: 2, tilt: 12, trust: 4, hype: 4 }, lose: { dies: true, tilt: -7, trust: -1, hype: 0 } },
    { id: 'molotov', label: 'Molotov e recuar', description: 'Dez segundos de fogo valem uma rotação.', risk: 'BAIXO', attributes: [UTILITARIO, CONSISTENCIA], base: 72, win: { call: 'ROTACIONAR', teamPct: 9, tilt: 4, trust: 3, hype: 0 }, lose: { teamPct: -4, tilt: -3, trust: -1, hype: 0 } },
  ],
  PISTOL: () => [
    { id: 'correria', label: 'Correr para cima deles', description: 'Cinco pistolas na mesma porta, antes que alguém se arrume.', risk: 'ALTO', attributes: [REFLEXO, AIM], base: 46, win: { kills: 2, teamPct: 6, tilt: 18, trust: 2, hype: 6 }, lose: { dies: true, tilt: -8, trust: -2, hype: 0 } },
    { id: 'mira', label: 'Esperar com a mira na cabeça', description: 'Sem capacete, um tiro resolve. Dos dois lados.', risk: 'MEDIO', attributes: [AIM, POSICIONAMENTO], base: 57, win: { kills: 1, teamPct: 6, tilt: 10, trust: 2, hype: 3 }, lose: { dies: true, tilt: -6, trust: -1, hype: 0 } },
    { id: 'dupla', label: 'Andar colado no parceiro', description: 'Quem derrubar um dos dois morre para o outro.', risk: 'BAIXO', attributes: [COMUNICACAO, CONSISTENCIA], base: 71, win: { teamPct: 9, tilt: 4, trust: 3, hype: 0 }, lose: { teamPct: -4, tilt: -3, trust: 0, hype: 0 } },
  ],
  MATCH_POINT: () => [
    { id: 'decidir', label: 'Buscar o abate que decide', description: 'Se for para acabar, que acabe na sua mira.', risk: 'ALTO', attributes: [AIM, MENTAL], base: 44, win: { kills: 2, teamPct: 6, tilt: 22, trust: 3, hype: 9 }, lose: { dies: true, tilt: -12, trust: -4, hype: 0 } },
    { id: 'flash', label: 'Combinar a flash e abrir junto', description: 'Dois ângulos ao mesmo tempo. Eles só olham um.', risk: 'MEDIO', attributes: [UTILITARIO, COMUNICACAO, REFLEXO], base: 57, win: { kills: 1, teamPct: 9, tilt: 11, trust: 4, hype: 3 }, lose: { dies: true, tilt: -8, trust: -1, hype: 0 } },
    { id: 'calma', label: 'Pedir calma no comms', description: 'O básico bem feito, sem ninguém querendo ser herói.', risk: 'BAIXO', attributes: [MENTAL, COMUNICACAO], base: 70, win: { teamPct: 9, tilt: 6, trust: 3, hype: 0 }, lose: { teamPct: -4, tilt: -4, trust: -1, hype: 0 } },
  ],
  PRORROGACAO: () => [
    { id: 'espaco', label: 'Tomar espaço na frente de todos', description: 'Todo mundo cansado. Quem anda primeiro manda.', risk: 'ALTO', attributes: [REFLEXO, MENTAL, AIM], base: 45, win: { kills: 2, teamPct: 7, tilt: 20, trust: 3, hype: 8 }, lose: { dies: true, tilt: -11, trust: -3, hype: 0 } },
    { id: 'guardada', label: 'Abrir a jogada guardada', description: 'Ficou no caderno o jogo inteiro. É agora.', risk: 'MEDIO', attributes: [LIDERANCA, UTILITARIO, COMUNICACAO], base: 56, win: { teamPct: 14, tilt: 10, trust: 5, hype: 3 }, lose: { teamPct: -7, tilt: -7, trust: -2, hype: 0 } },
    { id: 'folego', label: 'Respirar e dividir os ângulos', description: 'Água, dez segundos de silêncio e cada um no seu canto.', risk: 'BAIXO', attributes: [CONSISTENCIA, MENTAL], base: 70, win: { teamPct: 9, tilt: 6, trust: 3, hype: 0 }, lose: { teamPct: -3, tilt: -3, trust: 0, hype: 0 } },
  ],
};

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

/** O texto sai do próprio efeito: a tela nunca promete o que a engine não entrega. */
function describe(o: MomentOutcome, enemies: number): string {
  const kills = Math.min(o.kills ?? 0, enemies);
  return [
    o.bomb === 'DEFUSE' ? 'C4 desarmada' : o.bomb === 'EXPLODE' ? 'C4 explode' : '',
    kills ? `${kills} ${kills > 1 ? 'abates' : 'abate'}` : '',
    o.call === 'SAVE' ? 'arma salva' : '',
    o.dies ? 'você cai' : '',
    o.teamPct ? `time ${signed(o.teamPct)}% no round` : '',
    o.trust ? `coach ${signed(o.trust)}` : '',
    o.hype ? `hype ${signed(o.hype)}` : '',
  ].filter(Boolean).join(' • ') || 'nada muda';
}

/** O que cada lado da escolha faz, com os abates limitados a quem está vivo. null para uma escolha que não existe. */
export function momentOutcomes(match: LiveMatchState, moment: SoloKeyMoment, choiceId: string): { win: MomentOutcome; lose: MomentOutcome } | null {
  const spec = MOMENT_CHOICES[moment.kind](match).find((c) => c.id === choiceId);
  const real = (o: MomentOutcome): MomentOutcome => ({ ...o, kills: Math.min(o.kills ?? 0, moment.enemiesAlive) });
  return spec ? { win: real(spec.win), lose: real(spec.lose) } : null;
}

/** A chance da jogada depois do mini-game: de 0 (errou tudo) a 1 (gesto perfeito). */
export const gestureChance = (successPct: number, quality: number): number => clamp(successPct + (quality - 0.5) * GESTURE_SWING_PCT, 2, 98);

/** A parte da chance que vem das habilidades e da moral. */
const personChance = (spec: ChoiceSpec, attributes: PlayerAttributes, morale: number): number =>
  spec.base + (spec.attributes.reduce((s, at) => s + attributes[at], 0) / spec.attributes.length - 72) * 0.9 + (morale - 70) * 0.06;

/** O acerto médio das três jogadas de um momento para quem estreia com estas habilidades: mano a mano, descansado e sem arena cheia. */
export function momentOdds(kind: SoloMomentKind, attributes: PlayerAttributes): number {
  const specs = MOMENT_CHOICES[kind]({ c4State: 'carried', userSide: 'TR' } as LiveMatchState);
  return specs.reduce((s, spec) => s + personChance(spec, attributes, START_MORALE), 0) / specs.length;
}

function successChance(spec: ChoiceSpec, kind: SoloMomentKind, m: LiveMatchState, unit: LiveUnit, player: SoloPlayer, enemies: number): number {
  const perks = SOLO_PERKS.reduce((s, p) => s + (player.perks.includes(p.id) ? p.moments[kind] ?? 0 : 0), 0);
  return Math.round(clamp(
    personChance(spec, getSoloAttributes(player), player.morale) + perks + stagePoints(player, m.venueContext) + unit.tilt * 0.06
      - Math.max(0, player.fatigue - 45) * 0.18 - (spec.perEnemy ?? 0) * Math.max(0, enemies - 1),
    5, 95,
  ));
}

// ─── Gatilhos ────────────────────────────────────────────────────────────────

const soloUnit = (m: LiveMatchState, id: string) => m.units.find((u) => u.id === id);
const enemiesOf = (m: LiveMatchState) => m.units.filter((u) => u.alive && u.side !== m.userSide);
const chance = (m: LiveMatchState, kind: SoloMomentKind, pct: number) => hashSeed(`${m.id}-${m.round}-${kind}`) % 100 < pct;

const PISTOLS: string[] = ['Glock-18', 'USP-S'];

/** O momento que a situação atual pede, sem olhar limites. */
function detectKind(m: LiveMatchState, unit: LiveUnit): SoloMomentKind | null {
  const planted = m.c4State === 'planted';
  if (m.clutch?.unitId === unit.id && m.quickCall?.call !== 'SAVE') return 'CLUTCH';
  if (m.roundPhase === 'setup') {
    const tied = getUserScore(m) === 11 && getOpponentScore(m) === 11;
    if (tied || (unit.role === 'IGL' && m.round % 5 === 3)) return 'CALL_IGL';
    // Dá tempo de a tela mostrar a compra e a saída do spawn.
    if (m.roundElapsedSec < 6) return null;
    if (m.ecoSide === m.userSide) return 'ECO_DEAGLE';
    const [us, them] = [getUserScore(m), getOpponentScore(m)];
    if (isMapPoint(us, them)) return chance(m, 'MATCH_POINT', 70) ? 'MATCH_POINT' : null;
    // Na prorrogação, a cena é a da volta do intervalo. No pistol, só com a pistola inicial na mão.
    if (m.round > REGULATION_ROUNDS && opensHalf(m.round) && us + them === m.round - 1) return 'PRORROGACAO';
    if (isPistolRound(m.round) && PISTOLS.includes(unit.weapon) && us + them === m.round - 1 && chance(m, 'PISTOL', 45)) return 'PISTOL';
    if (unit.weapon === 'AWP' && m.roundElapsedSec >= 14 && chance(m, 'PICK_AWP', unit.role === 'AWP' ? 45 : 20)) return 'PICK_AWP';
    return null;
  }
  if (planted) {
    return m.userSide === 'CT' && m.c4TimerSec <= 24 && m.c4TimerSec > 8 && m.quickCall?.call !== 'SAVE' ? 'RETAKE' : null;
  }
  if (m.roundPhase !== 'execute' || enemiesOf(m).length < 3) return null;
  if (m.userSide === 'CT') return chance(m, 'ANCORA', unit.role === 'ANCHOR' ? 55 : 20) ? 'ANCORA' : null;
  if (unit.role === 'LURKER') return chance(m, 'LURK', 50) ? 'LURK' : null;
  return chance(m, 'ENTRY', unit.role === 'ENTRY' ? 55 : 22) ? 'ENTRY' : null;
}

/** O que está em jogo além do round, do mais raro para o mais comum. */
function stakeOf({ solo, units }: LiveMatchState): SoloStake | undefined {
  if (!solo) return undefined;
  const { fixture, rivalId, debut } = solo;
  const major = fixture.tournamentKind === 'MAJOR';
  if (fixture.kind === 'OFICIAL' && fixture.phase === 'FINAL') return major ? 'FINAL_MAJOR' : 'FINAL';
  if (rivalId && units.some((u) => u.id === rivalId && u.alive)) return 'RIVAL';
  if (major) return 'MAJOR';
  if (debut) return 'ESTREIA';
  return fixture.lan && fixture.pressure === 'MAXIMA' ? 'ARENA' : undefined;
}

function describeMoment(kind: SoloMomentKind, m: LiveMatchState, enemies: number): [title: string, situation: string, seconds: number] {
  const site = m.c4Site ?? m.targetSite;
  const clock = Math.ceil(m.c4TimerSec);
  switch (kind) {
    case 'CLUTCH': return [`Clutch 1v${enemies} no Site ${site}`, 'Os outros quatro só podem assistir. O comms ficou mudo.', 12];
    case 'ENTRY': return ['A entrada é sua', `Smokes no ar, o time colado nas suas costas. O bomb ${site} está na sua frente.`, 10];
    case 'RETAKE': return [`Retake com ${clock}s na C4`, `Bomba no ${site} e ${enemies} ${enemies > 1 ? 'adversários esperando' : 'adversário esperando'}.`, 10];
    case 'ECO_DEAGLE': {
      const before = m.solo?.resolved.filter((r) => r.kind === kind).length ?? 0;
      const score = `${getUserScore(m)}–${getOpponentScore(m)}`;
      if (!before) return ['Eco heroica de Deagle', 'Eles de rifle e colete. Vocês com setecentos dólares e uma ideia.', 12];
      return before === 1
        ? ['Outra eco, a mesma Deagle', `${score} no placar e o caixa vazio. Eles já viram a sua Deagle hoje.`, 12]
        : ['Mais um round sem compra', `${score} no placar. Cair de Deagle custa pouco. Perder um rifle custa caro para eles.`, 12];
    }
    case 'CALL_IGL': return [`Sua call no ${getUserScore(m)}–${getOpponentScore(m)}`, 'O coach não pode falar. Quatro pares de olhos viram para você.', 15];
    case 'PICK_AWP': return ['A linha da AWP está aberta', 'O primeiro abate do round pode sair da sua mira.', 10];
    case 'LURK': return ['Timing nas costas', `O time faz barulho no ${site}. Ninguém sabe onde você está.`, 10];
    case 'ANCORA': return [`Âncora sob ataque no ${site}`, 'Smokes fechando, passos em cima. A rotação ainda demora.', 10];
    case 'PISTOL': return m.round === 1
      ? ['Pistol: o primeiro round', 'Ninguém tem dinheiro, ninguém tem desculpa. Quem levar este compra primeiro.', 12]
      : ['Pistol da virada', `Lados trocados e ${getUserScore(m)}–${getOpponentScore(m)} no placar. A economia de todo mundo volta ao zero.`, 12];
    case 'MATCH_POINT': {
      const [us, them] = [getUserScore(m), getOpponentScore(m)];
      return us > them
        ? [`Match point: ${us}–${them}`, 'Falta um round para fechar. O comms ficou educado de repente.', 13]
        : [`Match point deles: ${us}–${them}`, 'Mais um round perdido e acabou. Ninguém quer ser o último a cair.', 13];
    }
    case 'PRORROGACAO': return ['Prorrogação', `${getUserScore(m)}–${getOpponentScore(m)}. Ganha quem chegar a ${roundsToWin(getUserScore(m), getOpponentScore(m))}, e a mão já pesa.`, 14];
  }
}

/**
 * Momento-chave da situação atual, ou null. Não muda a partida e, para o mesmo estado, devolve sempre o mesmo
 * momento. No máximo um por round e MAX_MOMENTS_PER_MATCH por partida, sem repetir o tipo enquanto há outros.
 */
export function generateSoloKeyMoment(match: LiveMatchState, soloPlayer: SoloPlayer): SoloKeyMoment | null {
  const track = match.solo;
  if (!track || match.finished || match.roundPhase === 'ended') return null;
  if (track.pending) return track.pending;
  const unit = soloUnit(match, track.playerId);
  const enemies = enemiesOf(match).length;
  if (!unit?.alive || !enemies || track.resolved.length >= MAX_MOMENTS_PER_MATCH) return null;
  const kind = detectKind(match, unit);
  if (!kind) return null;
  const last = track.resolved[track.resolved.length - 1];
  // Clutch pode vir no mesmo round de outro momento; o resto respeita um intervalo.
  const alreadyHere = track.resolved.some((r) => r.round === match.round && (r.kind === kind || kind !== 'CLUTCH'));
  const decisive = kind === 'CLUTCH' || kind === 'CALL_IGL';
  const seen = track.resolved.findLastIndex((r) => r.kind === kind);
  const tooSoon = !!last && match.round - last.round < 2;
  const repeated = seen >= 0 && track.resolved.length - 1 - seen < REPEAT_AFTER.others && match.round - track.resolved[seen].round < REPEAT_AFTER.rounds;
  if (alreadyHere || (!decisive && (tooSoon || repeated))) return null;
  const [title, situation, timeLimitSec] = describeMoment(kind, match, enemies);
  const stake = stakeOf(match);
  return {
    id: `${match.id}-r${match.round}-${kind}`, kind, round: match.round, title, situation, enemiesAlive: enemies, timeLimitSec, ...(stake && { stake }),
    choices: MOMENT_CHOICES[kind](match).map((spec): SoloMomentChoice => ({
      id: spec.id, label: spec.label, description: spec.description, risk: spec.risk, attributes: spec.attributes,
      successPct: successChance(spec, kind, match, unit, soloPlayer, enemies),
      reward: describe(spec.win, enemies), penalty: describe(spec.lose, enemies),
    })),
  };
}

/** A eco é de Deagle desde que a cena abre: a arma na mão é a do título, antes mesmo da escolha. */
const withDeagle = (m: LiveMatchState, playerId: string): LiveMatchState =>
  ({ ...m, units: m.units.map((u) => (u.id === playerId ? { ...u, weapon: 'Desert Eagle' } : u)) });

/**
 * tickLiveMatch para a carreira solo: quando surge um momento-chave, pausa a partida e o deixa em solo.pending.
 * A tela mostra as três escolhas e chama resolveSoloKeyMoment, que retoma o jogo.
 */
export function tickSoloMatch(match: LiveMatchState, soloPlayer: SoloPlayer, dtSec: number, meta: MapMeta): LiveMatchState {
  if (match.solo?.pending || !Number.isFinite(dtSec)) return match;
  let m = match;
  for (let left = dtSec; left > 1e-9; left -= CHECK_EVERY_SEC) {
    const next = tickLiveMatch(m, Math.min(CHECK_EVERY_SEC, left), meta);
    if (next === m) return m;
    m = next;
    const pending = m.solo ? generateSoloKeyMoment(m, soloPlayer) : null;
    if (pending) return { ...(pending.kind === 'ECO_DEAGLE' ? withDeagle(m, m.solo!.playerId) : m), paused: true, solo: { ...m.solo!, pending } };
  }
  return m;
}

// ─── Mini-games ──────────────────────────────────────────────────────────────

/** Escolha que se decide na cabeça, sem gesto. */
const NO_GESTURE = ['guardar', 'tempo', 'stack', 'ousada', 'fake', 'padrao', 'info', 'trade', 'cobertura', 'dupla', 'calma', 'guardada', 'folego'];

/** Mini-game que executa a escolha, ou null quando ela é só decisão. */
export function minigameForChoice(match: LiveMatchState, moment: SoloKeyMoment, choiceId: string): MinigameKind | null {
  if (!moment.choices.some((c) => c.id === choiceId) || NO_GESTURE.includes(choiceId)) return null;
  if (choiceId === 'ninja') return 'DEFUSE_NINJA';
  if (choiceId === 'flash' || choiceId === 'molotov') return 'POP_FLASH';
  if (moment.kind === 'ECO_DEAGLE' || moment.kind === 'PICK_AWP') return 'FLICK';
  const weapon = match.units.find((u) => u.id === match.solo?.playerId)?.weapon;
  return weapon === 'AK-47' || weapon === 'M4A4' || weapon === 'M4A1-S' ? 'SPRAY' : 'FLICK';
}

/**
 * Desafio pronto para a tela desenhar, com a mira do jogador e o batimento da situação. O duplo de AWP é sem luneta.
 * A nota (scoreFlick, scoreSpray ou scoreHold) vai no último argumento de resolveSoloKeyMoment.
 */
export function createMomentMinigame(
  match: LiveMatchState, soloPlayer: SoloPlayer, moment: SoloKeyMoment, choiceId: string, pointer: PointerKind,
): FlickChallenge | SprayChallenge | HoldChallenge | null {
  const kind = minigameForChoice(match, moment, choiceId);
  const unit = soloUnit(match, match.solo?.playerId ?? '');
  if (!kind || !unit) return null;
  const attributes = getSoloAttributes(soloPlayer);
  const { intensity } = computeClutchHeartbeat(moment.enemiesAlive, unit.hp, match.c4State === 'planted' ? match.c4TimerSec : null);
  const setup = {
    seed: `${moment.id}-${choiceId}`, pointer, intensity: moment.kind === 'CLUTCH' ? intensity : intensity / 2,
    skill: attributes[kind === 'FLICK' || kind === 'SPRAY' ? AIM : kind === 'DEFUSE_NINJA' ? MENTAL : UTILITARIO],
  };
  if (kind === 'FLICK') return createFlickChallenge(setup, moment.kind === 'ECO_DEAGLE' ? 'Desert Eagle' : unit.weapon, choiceId === 'duplo');
  if (kind === 'SPRAY') return createSprayChallenge(setup, unit.weapon === 'M4A4' || unit.weapon === 'M4A1-S' ? unit.weapon : 'AK-47');
  return createHoldChallenge(setup, kind);
}

/** Pontos de chance entre o pior e o melhor gesto. O atributo ainda decide; a mão desempata. */
export const GESTURE_SWING_PCT = 70;

// ─── Resolução ───────────────────────────────────────────────────────────────

const WIN_LINES: Record<SoloMomentKind, ((n: string) => string)[]> = {
  CLUTCH: [(n) => `ELE FEZ! ${n} resolve o clutch sozinho e a arena explode!`, (n) => `Gelo puro! ${n} fecha o round que ninguém fecharia!`],
  ENTRY: [(n) => `${n} arromba a porta! O bomb está aberto!`, (n) => `Que entrada de ${n}! Eles nem viram de onde veio!`],
  RETAKE: [(n) => `${n} comanda a retomada! O relógio ainda respira!`, (n) => `Retake de manual, assinado por ${n}!`],
  ECO_DEAGLE: [(n) => `DE DEAGLE! ${n} está cobrando pedágio de rifle!`, (n) => `Setecentos dólares bem gastos por ${n}!`],
  CALL_IGL: [(n) => `Que leitura de ${n}! O adversário caiu inteiro na chamada!`, (n) => `${n} viu o round antes de todo mundo!`],
  PICK_AWP: [(n) => `Um tiro, um buraco na defesa! ${n} de AWP!`, (n) => `${n} já abriu o round e nem suou!`],
  LURK: [(n) => `De onde saiu ${n}?! Nas costas de todo mundo!`, (n) => `Timing perfeito de ${n}. Isso não se ensina.`],
  ANCORA: [(n) => `${n} é um muro! Ninguém entra nesse bomb!`, (n) => `Seguraram! ${n} comprou o tempo que o time precisava!`],
  PISTOL: [(n) => `De pistola na mão, ${n} abre a metade do jeito certo!`, (n) => `O pistol tem dono! ${n} põe o time na frente da economia!`],
  MATCH_POINT: [(n) => `Com o mapa na mesa, ${n} não treme!`, (n) => `${n} aparece no round que todo mundo vai lembrar!`],
  PRORROGACAO: [(n) => `Pernas cansadas, cabeça no lugar. ${n} manda na prorrogação!`, (n) => `${n} achou fôlego onde ninguém mais tinha!`],
};
const LOSE_LINES: Record<SoloMomentKind, ((n: string) => string)[]> = {
  CLUTCH: [(n) => `Não deu para ${n}. Faltou um passo.`, (n) => `${n} tentou. O round escapa.`],
  ENTRY: [(n) => `Estavam esperando ${n}. Entrada lida.`, (n) => `${n} paga o preço de ir na frente.`],
  RETAKE: [(n) => `A retomada trava. ${n} não acha o espaço.`, (n) => `O tempo joga contra ${n}.`],
  ECO_DEAGLE: [(n) => `A eco não vinga. ${n} já pensa na próxima compra.`, (n) => `Desta vez a Deagle de ${n} ficou muda.`],
  CALL_IGL: [(n) => `A chamada de ${n} foi lida do outro lado.`, (n) => `Não encaixou. ${n} vai ouvir sobre esse round.`],
  PICK_AWP: [(n) => `${n} abre e não acha ninguém onde esperava.`, (n) => `Bala no ar. ${n} dá a posição de graça.`],
  LURK: [(n) => `Passo na hora errada. ${n} é descoberto.`, (n) => `O corredor não estava vazio para ${n}.`],
  ANCORA: [(n) => `O bomb cai. ${n} ficou sozinho tempo demais.`, (n) => `Fumaça demais, gente demais para ${n}.`],
  PISTOL: [(n) => `O pistol começa torto para ${n}.`, (n) => `Uma bala antes da hora, e ${n} fica pelo caminho.`],
  MATCH_POINT: [(n) => `O round pesou na mão de ${n}.`, (n) => `Era o round para ${n}. Não foi desta vez.`],
  PRORROGACAO: [(n) => `A prorrogação cobra de ${n} cada minuto de jogo.`, (n) => `${n} chega meio segundo atrasado. Na prorrogação, isso é tudo.`],
};

export interface ResolvedMoment {
  match: LiveMatchState;
  state: SoloCareerState;
  /** null quando o momento já passou ou a escolha não existe: nada mudou. */
  result: SoloMomentResult | null;
}

/**
 * Aplica a escolha: abates e quedas entram no killfeed e nas estatísticas (logo, no Rating 2.1), o time ganha ou
 * perde força no round, e tilt, confiança do coach, hype e XP mudam. Retoma a partida. A mesma escolha no mesmo
 * momento dá sempre o mesmo resultado. Com performance, a nota do mini-game sobe ou desce a chance mostrada.
 */
export function resolveSoloKeyMoment(
  match: LiveMatchState, soloState: SoloCareerState, momentId: string, choiceId: string,
  performance?: MinigameResult,
): ResolvedMoment {
  const moment = generateSoloKeyMoment(match, soloState.player);
  const shown = moment?.choices.find((c) => c.id === choiceId);
  const spec = moment && MOMENT_CHOICES[moment.kind](match).find((c) => c.id === choiceId);
  if (!moment || moment.id !== momentId || !shown || !spec || !match.solo) return { match, state: soloState, result: null };

  const { playerId } = match.solo;
  const rng = makeRng(hashSeed(`${momentId}-${choiceId}`));
  // Nota de outro mini-game não vale para esta escolha.
  const gesture = performance && performance.kind === minigameForChoice(match, moment, choiceId) ? performance : null;
  const successPct = gesture ? gestureChance(shown.successPct, gesture.quality) : shown.successPct;
  const roll = rng() * 100;
  const success = roll < successPct;
  const outcome = success ? spec.win : spec.lose;
  const nick = soloState.player.nick;

  let m: LiveMatchState = { ...match, paused: false };
  if (moment.kind === 'ECO_DEAGLE') m = withDeagle(m, playerId);
  if (outcome.call) m = applyLiveQuickCall(m, m.userSide, outcome.call);
  const enemies = enemiesOf(m);
  const victims = enemies.slice(0, outcome.kills ?? 0);
  const executioner = pick(rng, enemies.filter((e) => !victims.includes(e)));
  m = applyScriptedKills(m, victims.map((v) => ({ killerId: playerId, victimId: v.id, headshot: rng() < 0.5 })));
  if (outcome.dies && executioner) m = applyScriptedKills(m, [{ killerId: executioner.id, victimId: playerId, headshot: rng() < 0.4 }]);
  // Bomb limpo com a C4 no chão: o defuse é certo, mesmo com o relógio curto.
  const cleared = m.userSide === 'CT' && m.c4State === 'planted' && !enemiesOf(m).length;
  if (outcome.bomb === 'DEFUSE' || cleared) m = { ...m, c4State: 'defused' };
  if (outcome.bomb === 'EXPLODE') m = { ...m, c4TimerSec: 0 };
  if (success && gesture?.feat) m = recordFeat(m, playerId, gesture.feat);
  if (outcome.teamPct) m = { ...m, roundBonus: (m.roundBonus ?? 0) + outcome.teamPct };
  m = nudgeTilt(m, playerId, outcome.tilt);
  const callout = pick(rng, (success ? WIN_LINES : LOSE_LINES)[moment.kind])(nick);
  m = addLiveComm(m, 'CASTER', callout);

  const died = soloUnit(match, playerId)!.alive && !soloUnit(m, playerId)!.alive;
  const result: SoloMomentResult = {
    momentId, kind: moment.kind, round: moment.round, choiceId, choiceLabel: spec.label, success,
    kills: soloUnit(m, playerId)!.kills - soloUnit(match, playerId)!.kills, died, callout,
    tiltDelta: Math.round(soloUnit(m, playerId)!.tilt - soloUnit(match, playerId)!.tilt),
    coachTrustDelta: outcome.trust, hypeDelta: outcome.hype,
    xp: success ? { BAIXO: 25, MEDIO: 45, ALTO: 75 }[spec.risk] : 10,
    chance: successPct, roll, enemies: moment.enemiesAlive,
  };
  m = { ...m, solo: { ...match.solo, pending: null, resolved: [...match.solo.resolved, result] } };
  const { careerStats } = soloState;
  return {
    match: m,
    result,
    state: {
      ...soloState,
      coachTrust: clamp(soloState.coachTrust + result.coachTrustDelta, 0, 100),
      mediaHype: clamp(soloState.mediaHype + result.hypeDelta, 0, 100),
      xp: soloState.xp + result.xp,
      careerStats: {
        ...careerStats, momentsPlayed: careerStats.momentsPlayed + 1, momentsWon: careerStats.momentsWon + Number(success),
      },
    },
  };
}
