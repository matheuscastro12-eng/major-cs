// EVO: trilhas para cartas comuns. Objetivos de partida sobem overall e liberam PlayStyles.
// O ganho fica na cópia do clube e, no online, o servidor reconstrói a carta pelo catálogo aplicando as etapas gravadas na conta.
import { PLAY_STYLES } from '../playStyles.ts';
import type { MapId, PlayerAttributes, PlayerRole, PlayStyleId } from '../../types.ts';
import { parseEvolved, ROLE_LABEL } from './cards.ts';
import type { UtMatchLine, UtMatchReport } from './performance.ts';
import type { UtCard, UtResult, UtState } from './types.ts';

export type EvoMetric = 'KILLS' | 'ENTRY_KILLS' | 'CLUTCHES' | 'FLASH_ASSISTS' | 'HEADSHOTS' | 'AWP_KILLS' | 'WINS' | 'MATCHES';

export interface EvoObjective {
  label: string;
  metric: EvoMetric;
  target: number;
  /** Só conta neste mapa. */
  mapId?: MapId;
}

export interface EvoStage {
  objectives: EvoObjective[];
  /** Somado ao overall e a todos os atributos. */
  overall: number;
  /** A mais, por posição de PlayerAttributes. */
  attributes?: Partial<Record<number, number>>;
  playStyle?: PlayStyleId;
}

export interface EvoTrack {
  id: string;
  name: string;
  description: string;
  roles?: PlayerRole[];
  minOverall: number;
  maxOverall: number;
  /** Só promessas. */
  maxAge?: number;
  stages: EvoStage[];
  /** Moedas para entrar. Um Ticket EVO cobre qualquer trilha, menos as de `coinsOnly`. */
  cost: number;
  coinsOnly?: boolean;
}

export interface UtCardEvo {
  trackId: string;
  /** Etapas já vencidas. */
  stage: number;
  /** Uma contagem por objetivo da etapa atual. */
  progress: number[];
  completed: boolean;
  baseOverall: number;
}

export const EVO_MAX_OVERALL = 93;
/** Cartas evoluindo ao mesmo tempo. */
export const MAX_ACTIVE_EVOS = 3;

export const EVO_TRACKS: EvoTrack[] = [
  {
    id: 'abre-alas', cost: 3_000, name: 'Abre-alas da Mirage', description: 'Quem entra primeiro aprende a não pedir licença.', roles: ['ENTRY', 'LURKER'], minOverall: 70, maxOverall: 84,
    stages: [
      { objectives: [{ label: '5 kills de entry em qualquer mapa', metric: 'ENTRY_KILLS', target: 5 }], overall: 3 },
      { objectives: [{ label: '15 kills de entry na Mirage', metric: 'ENTRY_KILLS', target: 15, mapId: 'de_mirage' }], overall: 4, attributes: { 0: 2, 1: 2 }, playStyle: 'ONE_TAPPER' },
    ],
  },
  {
    id: 'ministerio-do-clutch', cost: 3_500, name: 'Ministério do Clutch', description: 'Sobrou um, e era quem tinha que sobrar.', minOverall: 70, maxOverall: 84,
    stages: [
      { objectives: [{ label: '1 clutch vencido', metric: 'CLUTCHES', target: 1 }], overall: 3, playStyle: 'ICE_VEINS' },
      { objectives: [{ label: '5 clutches vencidos', metric: 'CLUTCHES', target: 5 }], overall: 4, attributes: { 4: 4, 8: 2 }, playStyle: 'CLUTCH_MINISTER' },
    ],
  },
  {
    id: 'arquitetura-da-flash', cost: 3_000, name: 'Arquitetura da Flash', description: 'Trilha de quem cega o rival para o companheiro brilhar.', roles: ['IGL', 'ANCHOR'], minOverall: 70, maxOverall: 84,
    stages: [
      { objectives: [{ label: '4 flash assists', metric: 'FLASH_ASSISTS', target: 4 }], overall: 3, attributes: { 3: 2 } },
      {
        objectives: [{ label: '10 flash assists', metric: 'FLASH_ASSISTS', target: 10 }, { label: '3 vitórias', metric: 'WINS', target: 3 }],
        overall: 4, attributes: { 3: 3, 5: 2 }, playStyle: 'FLASH_ARCHITECT',
      },
    ],
  },
  {
    id: 'prancheta', cost: 3_000, name: 'Dono da Prancheta', description: 'O capitão que faz os outros quatro jogarem melhor.', roles: ['IGL'], minOverall: 68, maxOverall: 84,
    stages: [
      { objectives: [{ label: '4 partidas', metric: 'MATCHES', target: 4 }], overall: 3, attributes: { 6: 2 } },
      { objectives: [{ label: '6 vitórias', metric: 'WINS', target: 6 }], overall: 4, attributes: { 5: 3, 6: 3 }, playStyle: 'IGL_MASTERMIND' },
    ],
  },
  {
    id: 'fumaca-na-inferno', cost: 3_500, name: 'Fumaça na Inferno', description: 'Abates de quem conhece cada fresta da smoke.', roles: ['AWP', 'LURKER', 'ANCHOR'], minOverall: 70, maxOverall: 84,
    stages: [
      { objectives: [{ label: '50 abates', metric: 'KILLS', target: 50 }], overall: 3 },
      { objectives: [{ label: '60 abates na Inferno', metric: 'KILLS', target: 60, mapId: 'de_inferno' }], overall: 4, attributes: { 2: 3 }, playStyle: 'SMOKE_CRIMINAL' },
    ],
  },
  {
    id: 'joia-da-base', cost: 5_000, name: 'Joia da Base', description: 'Para promessas de até 21 anos: caminho longo, teto alto.', minOverall: 66, maxOverall: 86, maxAge: 21,
    stages: [
      { objectives: [{ label: '3 partidas', metric: 'MATCHES', target: 3 }, { label: '30 abates', metric: 'KILLS', target: 30 }], overall: 3 },
      { objectives: [{ label: '40 headshots', metric: 'HEADSHOTS', target: 40 }], overall: 3, playStyle: 'ONE_TAPPER' },
      { objectives: [{ label: '8 vitórias', metric: 'WINS', target: 8 }, { label: '2 clutches vencidos', metric: 'CLUTCHES', target: 2 }], overall: 4, playStyle: 'ICE_VEINS' },
    ],
  },
  {
    id: 'segundo-auge', cost: 20_000, coinsOnly: true, name: 'Segundo Auge', description: 'Para a carta que já é de elite: subida curta, trabalho longo.', minOverall: 85, maxOverall: 91,
    stages: [
      { objectives: [{ label: '10 partidas', metric: 'MATCHES', target: 10 }, { label: '120 abates', metric: 'KILLS', target: 120 }], overall: 1 },
      { objectives: [{ label: '15 vitórias', metric: 'WINS', target: 15 }, { label: '10 clutches vencidos', metric: 'CLUTCHES', target: 10 }], overall: 1, playStyle: 'ICE_VEINS' },
    ],
  },
];

/** Moedas que a entrada custa hoje: um Ticket EVO na mão paga as trilhas comuns. */
export const evoEntry = (state: Pick<UtState, 'evoTickets'>, track: EvoTrack): { ticket: boolean; coins: number } => {
  const ticket = !track.coinsOnly && (state.evoTickets ?? 0) > 0;
  return { ticket, coins: ticket ? 0 : track.cost };
};

export const getEvoTrack = (id: string | undefined) => EVO_TRACKS.find((t) => t.id === id);

/** Por que a carta não entra na trilha, ou null. */
export function evoProblem(card: UtCard, track: EvoTrack): string | null {
  if (card.evo && !card.evo.completed) return `${card.nick} já está numa trilha EVO.`;
  if (card.evo) return `${card.nick} já completou uma trilha EVO.`;
  if (parseEvolved(card.templateId)) return 'Carta da Cria da Base não entra em EVO.';
  if (card.edition || (card.rarity !== 'BASE' && card.rarity !== 'DESTAQUE')) return 'A EVO aceita cartas BASE e DESTAQUE.';
  if (card.overall < track.minOverall || card.overall > track.maxOverall) return `Overall de ${track.minOverall} a ${track.maxOverall}.`;
  if (track.roles && !track.roles.includes(card.role)) return `Só para ${track.roles.map((r) => ROLE_LABEL[r]).join(' ou ')}.`;
  if (track.maxAge && card.age > track.maxAge) return `Só para quem tem até ${track.maxAge} anos.`;
  return null;
}

export const eligibleEvoTracks = (card: UtCard): EvoTrack[] => EVO_TRACKS.filter((t) => !evoProblem(card, t));

/** Objetivos da etapa atual, prontos para a tela. Vazio com a trilha completa. */
export function evoObjectives(card: UtCard): (EvoObjective & { current: number })[] {
  const stage = card.evo && !card.evo.completed ? getEvoTrack(card.evo.trackId)?.stages[card.evo.stage] : undefined;
  return stage ? stage.objectives.map((o, i) => ({ ...o, current: Math.min(o.target, card.evo!.progress[i] ?? 0) })) : [];
}

/** Coloca a carta na trilha. Ela fica presa ao clube: carta melhorada não vai a leilão. */
export function startCardEvolution(state: UtState, cardId: string, trackId: string): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  if (state.liveMatch) return refuse('Termine a partida antes de mexer na evolução.');
  const track = getEvoTrack(trackId);
  const card = state.clubCards.find((c) => c.id === cardId);
  if (!track) return refuse('Trilha EVO desconhecida.');
  if (!card) return refuse('Esta carta não é do seu clube.');
  if (Object.values(state.evolutions?.cardIds ?? {}).includes(cardId)) return refuse(`${card.nick} já está na Cria da Base.`);
  const problem = evoProblem(card, track);
  if (problem) return refuse(problem);
  if (state.clubCards.filter((c) => c.evo && !c.evo.completed).length >= MAX_ACTIVE_EVOS) return refuse(`Limite de ${MAX_ACTIVE_EVOS} cartas evoluindo.`);
  const { ticket } = evoEntry(state, track);
  if (!ticket && state.utCoins < track.cost) return refuse(`Faltam ${(track.cost - state.utCoins).toLocaleString('pt-BR')} moedas${track.coinsOnly ? '' : ' ou um Ticket EVO'}.`);
  const paid: UtState = ticket ? { ...state, evoTickets: state.evoTickets! - 1 } : { ...state, utCoins: state.utCoins - track.cost };
  const evo: UtCardEvo = { trackId, stage: 0, progress: track.stages[0].objectives.map(() => 0), completed: false, baseOverall: card.overall };
  return {
    state: { ...paid, clubCards: state.clubCards.map((c) => (c === card ? { ...c, evo, untradeable: true, quickSellCoins: 0 } : c)) }, ok: true,
    message: `${card.nick} entrou na trilha ${track.name}.`,
  };
}

const COUNT: Record<EvoMetric, (line: UtMatchLine, won: boolean) => number> = {
  KILLS: (l) => l.kills, ENTRY_KILLS: (l) => l.entryKills, CLUTCHES: (l) => l.clutches, FLASH_ASSISTS: (l) => l.flashAssists,
  HEADSHOTS: (l) => l.headshots, AWP_KILLS: (l) => l.awpKills, WINS: (_, won) => Number(won), MATCHES: () => 1,
};

/** Reconstrói os ganhos de uma trilha EVO a partir da carta base do catálogo. Usado no servidor para validar EVOs no online. */
export function applyEvoToCard(baseCard: UtCard, evo: Pick<UtCardEvo, 'trackId' | 'stage'> | null | undefined): UtCard {
  if (!evo) return baseCard;
  const track = getEvoTrack(evo.trackId);
  if (!track || evoProblem(baseCard, track)) return baseCard;
  const stagesDone = Math.max(0, Math.min(track.stages.length, Math.floor(Number(evo.stage) || 0)));
  let current = baseCard;
  for (let i = 0; i < stagesDone; i++) current = applyStage(current, track.stages[i]);
  return {
    ...current,
    untradeable: true,
    quickSellCoins: 0,
    evo: {
      trackId: track.id,
      stage: stagesDone,
      progress: stagesDone >= track.stages.length ? [] : track.stages[stagesDone].objectives.map(() => 0),
      completed: stagesDone >= track.stages.length,
      baseOverall: baseCard.overall,
    },
  };
}

function applyStage(card: UtCard, stage: EvoStage): UtCard {
  const overall = Math.min(EVO_MAX_OVERALL, card.overall + stage.overall);
  const gain = overall - card.overall;
  const styles = new Set([...(card.playStyles ?? []), ...(stage.playStyle ? [stage.playStyle] : [])]);
  return {
    ...card, overall, attributes: card.attributes.map((v, i) => Math.min(99, v + gain + (stage.attributes?.[i] ?? 0))) as PlayerAttributes,
    ...(styles.size ? { playStyles: [...styles] } : {}),
  };
}

export interface EvoPreview {
  before: UtCard;
  /** A carta depois de cada etapa que falta, na ordem. */
  stages: UtCard[];
  after: UtCard;
  /** Por posição de PlayerAttributes. */
  gains: number[];
  overallGain: number;
  newStyles: PlayStyleId[];
}

/** Como a carta fica no fim da trilha, pelas mesmas contas da evolução. Carta já na trilha parte da etapa atual. */
export function previewCardEvolution(card: UtCard, track: EvoTrack): EvoPreview {
  const stages: UtCard[] = [];
  for (const stage of track.stages.slice(card.evo?.trackId === track.id ? card.evo.stage : 0)) stages.push(applyStage(stages.at(-1) ?? card, stage));
  const last = stages.at(-1) ?? card;
  const after: UtCard = { ...last, evo: { trackId: track.id, stage: track.stages.length, progress: [], completed: true, baseOverall: card.evo?.baseOverall ?? card.overall } };
  return {
    before: card, stages, after, gains: after.attributes.map((v, i) => v - card.attributes[i]), overallGain: after.overall - card.overall,
    newStyles: (after.playStyles ?? []).filter((p) => !card.playStyles?.includes(p)),
  };
}

export interface EvoUpgrade {
  cardId: string;
  nick: string;
  overallBefore: number;
  overall: number;
  playStyle: PlayStyleId | null;
  completed: boolean;
}

/** Soma uma partida às cartas que jogaram. Cada carta vence no máximo uma etapa por partida, e a sobra não passa para a seguinte. */
export function recordEvoMatchProgress(state: UtState, report: UtMatchReport): { state: UtState; upgrades: EvoUpgrade[] } {
  const upgrades: EvoUpgrade[] = [];
  const clubCards = state.clubCards.map((card) => {
    const track = card.evo && !card.evo.completed ? getEvoTrack(card.evo.trackId) : undefined;
    const line = track && report.lines.find((l) => l.cardId === card.id);
    if (!card.evo || !track || !line) return card;
    const stage = track.stages[card.evo.stage];
    const progress = stage.objectives.map((o, i) =>
      Math.min(o.target, (card.evo!.progress[i] ?? 0) + (o.mapId && o.mapId !== report.mapId ? 0 : COUNT[o.metric](line, report.won))));
    if (stage.objectives.some((o, i) => progress[i] < o.target)) return { ...card, evo: { ...card.evo, progress } };
    const next = card.evo.stage + 1;
    const completed = next >= track.stages.length;
    const upgraded: UtCard = {
      ...applyStage(card, stage), evo: { ...card.evo, stage: next, completed, progress: completed ? [] : track.stages[next].objectives.map(() => 0) },
    };
    upgrades.push({ cardId: card.id, nick: card.nick, overallBefore: card.overall, overall: upgraded.overall, playStyle: stage.playStyle ?? null, completed });
    return upgraded;
  });
  return clubCards.some((c, i) => c !== state.clubCards[i]) ? { state: { ...state, clubCards }, upgrades } : { state, upgrades };
}

export const evoUpgradeMessage = (u: EvoUpgrade): string =>
  `${u.nick} evoluiu: ${u.overallBefore} → ${u.overall}${u.playStyle ? `, com ${PLAY_STYLES[u.playStyle].name}` : ''}.`;
