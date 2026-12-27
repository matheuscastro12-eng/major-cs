// Profundidade da carreira: vícios ocultos na sala de demo, meta vivo, comms vazadas e comissão de ex-jogadores.
import { makeRng, pick, shuffle } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { buildPlayer, createYouthPlayer, REAL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { MapId, PlayerRole } from '../../types.ts';
import { ATTR, clamp, formatMoneyK, hashSeed, mapDisplayName } from '../career.ts';
import { inTalks } from './depth/state.ts';
import { stampPrep } from './diary.ts';
import {
  absWeek, book, drawPrefix, ensureFiveStarters, getUserClub, lowerFirst, mean, pushNews, rngFor, shiftBoard, shiftChemistry, staffLevel, startersOf, syncFinances, updateClub, updateUserPlayers,
} from './shared.ts';
import type {
  DemoRoomState, FmCareerState, HiddenVice, LeakedComms, LegacyRole, LegacyStaffMember, LegacyStaffState, MetaPatch, MetaState, MetaWeapon, ViceKind,
} from './types.ts';

// ─── Sala de demo: vícios ocultos ────────────────────────────────────────────

interface ViceSpec {
  kind: ViceKind;
  /** Vício de um mapa só. Os outros valem em qualquer mapa. */
  mapBound: boolean;
  title: (map: string, nick: Record<PlayerRole, string>) => string;
  tell: string;
  counter: string;
  plan: string;
  /** Pontos por round na média do mapa. */
  bonus: number;
}

const VICES: ViceSpec[] = [
  { kind: 'ROTACIONA_CEDO', mapBound: true, title: (m) => `Rotaciona cedo na ${m}`, tell: 'Um barulho num bomb e o outro fica com um homem só.', counter: 'Fake num bomb, C4 no outro', plan: 'Barulho com duas utilitárias e três jogadores já no caminho do outro bomb.', bonus: 1.1 },
  { kind: 'FORCA_ECO', mapBound: false, title: () => 'Força eco no round 2', tell: 'Perdeu o pistol, comprou. Quase sempre.', counter: 'Anti-force à distância', plan: 'Ninguém entrega arma de perto no segundo round.', bonus: 0.9 },
  { kind: 'AWP_REPETE', mapBound: true, title: (m, n) => `AWP de ${n.AWP} repete janela na ${m}`, tell: 'Mesmo ângulo, mesmo tempo, três rounds seguidos.', counter: 'Flash e troca na janela', plan: 'Uma flash por cima e dois abrindo juntos no segundo 12.', bonus: 1.1 },
  { kind: 'EXECUCAO_REPETIDA', mapBound: true, title: (m) => `Repete a execução na ${m}`, tell: 'As mesmas três smokes toda vez que precisa do round.', counter: 'Stack na execução marcada', plan: 'Viu as smokes, chegam quatro no bomb.', bonus: 1.05 },
  { kind: 'ENTRADA_SEM_FLASH', mapBound: false, title: (_, n) => `${n.ENTRY} entra sem flash`, tell: 'A pressa de abrir o round chega antes da utilitária.', counter: 'Ângulo fora do padrão', plan: 'Segurar aberto e deixar o primeiro passar para o crossfire.', bonus: 0.9 },
  { kind: 'PAUSA_PREVISIVEL', mapBound: false, title: (_, n) => `${n.IGL} volta da pausa com rush`, tell: 'Depois de qualquer pausa, nossa ou deles, vem velocidade.', counter: 'Molotov pronta pós-pausa', plan: 'Pedir a pausa e esperar com fogo nos dois bombs: eles voltam correndo.', bonus: 0.85 },
  { kind: 'LURK_TARDIO', mapBound: false, title: (_, n) => `${n.LURKER} chega tarde no lurk`, tell: 'O time já entrou e ele ainda está do outro lado do mapa.', counter: 'Caçar o lurk', plan: 'Dupla fechando a rota longa quando a execução começa.', bonus: 0.85 },
  { kind: 'RETAKE_EM_FILA', mapBound: true, title: (m) => `Retake em fila na ${m}`, tell: 'Entram um por vez, pelo mesmo corredor.', counter: 'Pós-plant no corredor', plan: 'Plantar para o corredor e jogar o tempo.', bonus: 1 },
  { kind: 'MEIO_ABANDONADO', mapBound: true, title: (m) => `Abandona o meio na ${m}`, tell: 'Depois de vinte segundos ninguém olha mais o meio.', counter: 'Split pelo meio', plan: 'Default curto e dois pelo meio no relógio de 1:10.', bonus: 1.05 },
];
const VICES_PER_CLUB = 4;

/** Os quatro vícios que um clube carrega na temporada. Mesma carreira, clube e temporada, mesmos vícios. */
export function getHiddenVices(club: RealClub, season: number, career: Pick<FmCareerState, 'seed'> = {}): HiddenVice[] {
  if (!club.players.length) return [];
  const rng = makeRng(hashSeed(`${drawPrefix(career)}${club.id}-vicios-${season}`));
  const nickOf = (role: PlayerRole) => (startersOf(club).find((p) => p.role === role) ?? club.players[0]).nick;
  const nicks: Record<PlayerRole, string> = {
    IGL: nickOf('IGL'), AWP: nickOf('AWP'), ENTRY: nickOf('ENTRY'), LURKER: nickOf('LURKER'), ANCHOR: nickOf('ANCHOR'),
  };
  // Vício de mapa aparece onde o time sempre jogou. O domínio muda toda semana, e o vício não pode mudar de mapa com ele.
  const past = REAL_CLUBS.find((c) => c.id === club.id)?.mapWinrates;
  // Clube criado não tem passado: o sorteio da temporada escolhe.
  const maps = (past ? [...MAP_IDS].sort((a, b) => past[b] - past[a]) : shuffle(makeRng(hashSeed(`${drawPrefix(career)}${club.id}-mapas-${season}`)), [...MAP_IDS])).slice(0, 4);
  const bound = shuffle(rng, VICES.filter((v) => v.mapBound)).slice(0, 2);
  const free = shuffle(rng, VICES.filter((v) => !v.mapBound)).slice(0, VICES_PER_CLUB - bound.length);
  return [...bound, ...free].map((spec): HiddenVice => {
    const mapId = spec.mapBound ? pick(rng, maps) : null;
    return {
      id: `${club.id}-s${season}-${spec.kind}`, clubId: club.id, kind: spec.kind, mapId, title: spec.title(mapId ? mapDisplayName(mapId) : '', nicks),
      tell: spec.tell, counterLabel: spec.counter, counterPlan: spec.plan, bonusPct: spec.bonus,
    };
  });
}

export const createDemoRoom = (): DemoRoomState => ({ revealed: [], corrected: [], activeCounterId: null, sessionsAbsWeek: 0, sessionsUsed: 0 });

/** Uma sessão por semana; duas a partir do analista nível 3. */
export function demoSessionsLeft(state: FmCareerState): number {
  const used = state.demoRoom.sessionsAbsWeek === absWeek(state) ? state.demoRoom.sessionsUsed : 0;
  return 1 + Number(staffLevel(state, 'ANALISTA_DEMO') >= 3) - used;
}

const viceTarget = (state: FmCareerState, target: 'ADVERSARIO' | 'PROPRIO') =>
  state.clubs.find((c) => c.id === (target === 'PROPRIO' ? state.userClubId : state.nextOpponentId));

/** Vícios já descobertos do adversário da semana ou do próprio time. */
export function getRevealedVices(state: FmCareerState, target: 'ADVERSARIO' | 'PROPRIO'): HiddenVice[] {
  const club = viceTarget(state, target);
  return club ? getHiddenVices(club, state.season, state).filter((v) => state.demoRoom.revealed.includes(v.id)) : [];
}

/** Desconta uma sessão da semana. */
export const spendDemoSession = (state: FmCareerState): DemoRoomState => ({
  ...state.demoRoom, sessionsAbsWeek: absWeek(state),
  sessionsUsed: (state.demoRoom.sessionsAbsWeek === absWeek(state) ? state.demoRoom.sessionsUsed : 0) + 1,
});

/** Gasta uma sessão e revela um vício, ou dois com analista nível 4. O que serve ao mapa selecionado vem primeiro. */
export function analyzeDemo(state: FmCareerState, target: 'ADVERSARIO' | 'PROPRIO' = 'ADVERSARIO'): FmCareerState {
  const club = viceTarget(state, target);
  if (!club || demoSessionsLeft(state) <= 0) return state;
  const useful = (v: HiddenVice) => Number(v.mapId === null || v.mapId === state.selectedMapId);
  const found = getHiddenVices(club, state.season, state).filter((v) => !state.demoRoom.revealed.includes(v.id))
    .sort((a, b) => useful(b) - useful(a) || b.bonusPct - a.bonusPct).slice(0, staffLevel(state, 'ANALISTA_DEMO') >= 4 ? 2 : 1);
  if (!found.length) return state;
  return pushNews({ ...state, demoRoom: { ...spendDemoSession(state), revealed: [...found.map((v) => v.id), ...state.demoRoom.revealed].slice(0, 160) } }, {
    category: 'Equipe', title: `Sala de demo: ${found[0].title}`,
    body: target === 'PROPRIO' ? `${found[0].tell} É nosso, e os outros também assistem demo.` : `${found[0].tell} Contra-tática: ${found[0].counterLabel}.`,
  });
}

/** Ensaia a resposta a um vício revelado do adversário da semana, no lugar da que estava ensaiada. null desfaz. */
export function prepareCounter(state: FmCareerState, viceId: string | null): FmCareerState {
  if (viceId === state.demoRoom.activeCounterId) return state;
  if (viceId !== null && !getRevealedVices(state, 'ADVERSARIO').some((v) => v.id === viceId)) return state;
  return stampPrep({
    ...state, demoRoom: { ...state.demoRoom, activeCounterId: viceId },
    ...(viceId && state.demoReview?.selectedAntiStratId ? { demoReview: { ...state.demoReview, selectedAntiStratId: null } } : {}),
  }, 'answer');
}

/** Contra-tática que vale nesta partida: contra este adversário e, se o vício é de um mapa, só nele. */
export function getActiveCounter(state: FmCareerState, opponentId: string, mapId: MapId): HiddenVice | null {
  const vice = opponentId === state.nextOpponentId
    ? getRevealedVices(state, 'ADVERSARIO').find((v) => v.id === state.demoRoom.activeCounterId) : undefined;
  return vice && (vice.mapId === null || vice.mapId === mapId) ? vice : null;
}

/** O que corrigir um vício rende, no mapa dele ou nos três fundamentos, e o que cansa. */
export const FIX_GAIN = 4, FIX_FATIGUE = 4;
/** Domínio de mapa que uma tarde de demo alcança. Dali para cima, só jogando. */
const FIX_CAP = 88;
/** O que corrigir este vício rende hoje: num mapa que já passou do teto, nada. */
export const fixGain = (state: FmCareerState, { mapId }: Pick<HiddenVice, 'mapId'>): number =>
  (mapId ? Math.max(0, Math.min(FIX_GAIN, FIX_CAP - getUserClub(state).mapWinrates[mapId])) : FIX_GAIN);
/** Corrige um vício do próprio time. Custa a sessão da semana e perna; rende no mapa ou nos fundamentos. */
export function correctOwnVice(state: FmCareerState, viceId: string): FmCareerState {
  const vice = getRevealedVices(state, 'PROPRIO').find((v) => v.id === viceId);
  if (!vice || state.demoRoom.corrected.includes(viceId) || demoSessionsLeft(state) <= 0) return state;
  const gain = fixGain(state, vice);
  if (!gain) return state;
  const { mapId } = vice;
  let next: FmCareerState = { ...state, demoRoom: { ...spendDemoSession(state), corrected: [viceId, ...state.demoRoom.corrected].slice(0, 40) } };
  next = updateUserPlayers(next, (p) => ({ ...p, fatigue: clamp(p.fatigue + FIX_FATIGUE, 0, 100) }));
  if (mapId) {
    next = updateClub(next, next.userClubId, (c) => ({ ...c, mapWinrates: { ...c.mapWinrates, [mapId]: c.mapWinrates[mapId] + gain } }));
  } else {
    const p = next.weeklyPlan.proficiency;
    const up = (v: number) => Math.min(100, v + gain);
    next = { ...next, weeklyPlan: { ...next.weeklyPlan, proficiency: { utility: up(p.utility), retake: up(p.retake), antiEco: up(p.antiEco) } } };
  }
  return pushNews(next, { category: 'Equipe', title: `Vício corrigido: ${vice.title}`, body: 'Uma tarde de demo, uma discussão boa e um buraco a menos.' });
}

// ─── Meta vivo ───────────────────────────────────────────────────────────────

const BASE_WEAPONS: Record<MetaWeapon, number> = {
  'AK-47': 92, 'M4A1-S': 88, M4A4: 84, AWP: 95, 'Desert Eagle': 74, Galil: 66, FAMAS: 64, MP9: 70, 'SSG 08': 62,
};

type PatchSpec = Pick<MetaPatch, 'title' | 'notes' | 'roles' | 'tactics'> & { weapons: Partial<Record<MetaWeapon, number>>; focus: MetaPatch['focus'] };

const PATCHES: PatchSpec[] = [
  { title: 'AWP mais lenta', notes: ['AWP: mira demora mais para firmar.', 'SSG 08: preço menor.'], weapons: { AWP: -9, 'SSG 08': 6 }, roles: { AWP: -1.4, ENTRY: 0.7, LURKER: 0.4 }, tactics: { utility: 0.5, retake: 0.5, antiEco: 0 }, focus: ATTR.REFLEXO },
  { title: 'A era da AWP', notes: ['AWP: recuo entre tiros reduzido.', 'Flash: duração menor à distância.'], weapons: { AWP: 5, 'Desert Eagle': -4 }, roles: { AWP: 1.4, ENTRY: -0.7 }, tactics: { utility: -0.5, retake: 0, antiEco: 0.5 }, focus: ATTR.AIM },
  { title: 'Smokes mais curtas', notes: ['Smoke: dois segundos a menos.', 'Molotov: alcance maior.'], weapons: { 'M4A1-S': 2 }, roles: { ANCHOR: 1.1, IGL: -0.6 }, tactics: { utility: 1.5, retake: 0.5, antiEco: 0 }, focus: ATTR.UTILITARIO },
  { title: 'Economia aberta', notes: ['Bônus de derrota maior.', 'Galil e FAMAS: mais precisas no primeiro tiro.'], weapons: { Galil: 8, FAMAS: 8, MP9: -3 }, roles: { ENTRY: 0.8, ANCHOR: -0.4 }, tactics: { utility: 0, retake: 0, antiEco: 1.5 }, focus: ATTR.CONSISTENCIA },
  { title: 'M4 em alta', notes: ['M4A4: recuo mais estável.', 'AK-47: spray mais aberto depois da décima bala.'], weapons: { M4A4: 7, 'M4A1-S': 3, 'AK-47': -5 }, roles: { ANCHOR: 1.2, ENTRY: -0.8 }, tactics: { utility: 0, retake: 1.5, antiEco: 0 }, focus: ATTR.POSICIONAMENTO },
  { title: 'Passos mais baixos', notes: ['Som de passo: alcance menor.', 'MP9: menos precisa no pulo.'], weapons: { MP9: -8, 'AK-47': 2 }, roles: { LURKER: 1.5, ANCHOR: -0.7 }, tactics: { utility: 0.5, retake: 0, antiEco: -0.5 }, focus: ATTR.POSICIONAMENTO },
  { title: 'Tempo de coach reduzido', notes: ['Um timeout tático a menos por lado.', 'C4: aviso sonoro mais cedo.'], weapons: {}, roles: { IGL: 1.5, LURKER: -0.4 }, tactics: { utility: 0, retake: 1, antiEco: 0.5 }, focus: ATTR.LIDERANCA },
  { title: 'Deagle domada', notes: ['Desert Eagle: precisão correndo reduzida.', 'Colete: preço menor.'], weapons: { 'Desert Eagle': -10, 'AK-47': 3 }, roles: { ENTRY: 0.5, AWP: -0.3 }, tactics: { utility: 0, retake: 0, antiEco: 1 }, focus: ATTR.AIM },
];

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];

/** O patch em vigor quando a carreira começa: neutro, ninguém ganha nem perde. */
export function createMeta(season: number, week: number): MetaState {
  return {
    current: {
      id: 'patch-base', version: '2.0', season, week, title: 'Temporada de referência',
      notes: ['Sem mudança de balanceamento. A próxima vem no fim deste terço da temporada.'],
      weapons: { ...BASE_WEAPONS }, weaponDeltas: {}, roles: {}, tactics: { utility: 0, retake: 0, antiEco: 0 }, focus: null,
    },
    history: [],
  };
}

/** Patch de começo de split. Não repete nenhum dos três últimos. */
export function rollMetaPatch(meta: MetaState, seed: string, season: number, week: number): MetaState {
  const rng = makeRng(hashSeed(`${seed}-patch-${season}-${week}`));
  const recent = [meta.current, ...meta.history.slice(0, 2)].map((p) => p.title);
  const spec = pick(rng, PATCHES.filter((p) => !recent.includes(p.title)));
  const [major, minor] = meta.current.version.split('.').map(Number);
  const weapons = { ...meta.current.weapons };
  for (const id of Object.keys(BASE_WEAPONS) as MetaWeapon[]) {
    // Metade do que um patch mexeu volta no seguinte: nada fica quebrado para sempre.
    weapons[id] = clamp(Math.round((meta.current.weapons[id] + BASE_WEAPONS[id]) / 2 + (spec.weapons[id] ?? 0)), 40, 99);
  }
  return {
    current: {
      id: `patch-${season}-${week}`, version: season > meta.current.season ? `${major + 1}.0` : `${major}.${minor + 1}`, season, week,
      title: spec.title, notes: spec.notes, weapons, weaponDeltas: spec.weapons, roles: spec.roles, tactics: spec.tactics, focus: spec.focus,
    },
    history: [meta.current, ...meta.history].slice(0, 8),
  };
}

/** Pontos de força que o patch dá ou tira de um jogador: a função dele e o atributo que o patch pede. */
export function playerMetaDelta(player: Pick<RealPlayer, 'role' | 'attributes' | 'overall'>, patch: MetaPatch): number {
  const focus = patch.focus === null ? 0 : clamp((player.attributes[patch.focus] - player.overall) * 0.08, -0.8, 0.8);
  return Math.round(((patch.roles[player.role] ?? 0) + focus) * 100) / 100;
}

/** Quanto o elenco titular ganha com o patch, em pontos de força. */
export const clubMetaEdge = (club: RealClub, patch: MetaPatch): number => mean(startersOf(club).map((p) => playerMetaDelta(p, patch)));

/** Fundamento treinado vale mais ou menos conforme o patch. */
export function tacticalMetaEdge(state: FmCareerState): number {
  const { proficiency } = state.weeklyPlan;
  const { tactics } = state.meta.current;
  return (['utility', 'retake', 'antiEco'] as const).reduce((s, k) => s + (proficiency[k] - 50) * 0.02 * tactics[k], 0);
}

/** Funções da que mais ganha à que mais perde, para a tela do patch. */
export const rankMetaRoles = (patch: MetaPatch): { role: PlayerRole; delta: number }[] =>
  ROLES.map((role) => ({ role, delta: patch.roles[role] ?? 0 })).sort((a, b) => b.delta - a.delta);

// ─── Comms vazadas ───────────────────────────────────────────────────────────

const COMMS_LIMIT = 10;
const COMMS_WEEKS = 2;

type Speaker = 'IGL' | 'STAR' | 'YOUNG';
interface CommsSpec {
  tone: LeakedComms['tone'];
  title: string;
  lines: [Speaker, string][];
  choices: [id: string, label: string, morale: number, chemistry: number, board: number, outcome: string][];
}

const COMMS: CommsSpec[] = [
  {
    tone: 'LIDERANCA', title: 'Áudio do 11–11',
    lines: [['IGL', 'Respira. Cinco segundos sem ninguém falar.'], ['YOUNG', 'Eu travei ali, foi mal.'], ['STAR', 'Relaxa. Entra atrás de mim, eu abro.'], ['IGL', 'É isso. Mesmo plano, com calma.']],
    choices: [['publicar', 'Deixar o trecho rodar', 3, 2, 1, 'O áudio virou vídeo de torcedor. O vestiário gostou de se ouvir.'], ['guardar', 'Guardar para o grupo', 1, 5, 0, 'O trecho abriu a reunião de segunda. Ninguém piscou.'], ['capitao', 'Dar mais voz ao capitão', 2, 3, 2, 'O capitão abriu a reunião de segunda, e o grupo escutou.']],
  },
  {
    tone: 'LIDERANCA', title: 'O novato mandou no round',
    lines: [['YOUNG', 'Posso chamar uma?'], ['IGL', 'Chama.'], ['YOUNG', 'Finge o meio e vai todo mundo comigo.'], ['STAR', 'Ok, fechou. Gostei desse aí.']],
    choices: [['apoiar', 'Elogiar o novato na frente de todos', 4, 1, 0, 'O garoto treinou até as três da manhã.'], ['protocolo', 'Transformar a jogada em protocolo', 1, 4, 2, 'A chamada ganhou nome no quadro.'], ['conter', 'Pedir que a chamada fique com o IGL', -2, 2, 1, 'Ordem mantida, brilho guardado.']],
  },
  {
    tone: 'TENSAO', title: 'Discussão vazou no rádio',
    lines: [['STAR', 'De novo sozinho no bomb? Cadê a troca?'], ['YOUNG', 'Você não esperou a flash.'], ['STAR', 'Então aprende a jogar a flash.'], ['IGL', 'Chega. Depois a gente fala.']],
    choices: [['mediar', 'Sentar os dois na mesma sala', 1, 6, 0, 'Quarenta minutos de porta fechada. Saíram rindo.'], ['estrela', 'Ficar do lado da estrela', -3, -4, 3, 'A estrela agradeceu. O resto anotou.'], ['multa', 'Multar quem vazou o áudio', -2, 2, 2, 'O vazamento parou. O clima, nem tanto.']],
  },
  {
    tone: 'TENSAO', title: '“Ninguém segue a chamada”',
    lines: [['IGL', 'Eu chamei B. Por que tem três no A?'], ['STAR', 'Porque a leitura era A.'], ['IGL', 'Se cada um tem uma leitura, para que eu falo?'], ['YOUNG', 'Gente, tem câmera ligada.']],
    choices: [['igl', 'Reforçar a autoridade do IGL', -1, 5, 1, 'Uma voz só no meio do round. Funcionou.'], ['livre', 'Liberar a leitura da estrela', 3, -3, 0, 'Mais improviso, mais discussão.'], ['reset', 'Folga e churrasco na sexta', 5, 3, -2, 'A diretoria torceu o nariz para a conta. O elenco, não.']],
  },
];

/** Trecho de rádio do próprio time. O clima do vestiário decide se é liderança ou tensão. */
export function leakComms(state: FmCareerState, topic: string, forced?: LeakedComms['tone']): FmCareerState {
  const rng = rngFor(state, `comms-${topic}`);
  const starters = startersOf(getUserClub(state));
  // Rádio pede time inteiro.
  if (starters.length < 3) return state;
  const last = state.matchHistory.slice(0, 2);
  const tense = mean(starters.map((p) => p.morale)) < 62 || state.chemistry < 50 || (last.length === 2 && last.every((m) => m.result === 'D'));
  const tone = forced ?? (tense ? 'TENSAO' : 'LIDERANCA');
  const previous = state.comms[0]?.title;
  const spec = pick(rng, COMMS.filter((c) => c.tone === tone && c.title !== previous));
  const igl = starters.find((p) => p.role === 'IGL') ?? starters[0];
  const others = starters.filter((p) => p.id !== igl.id);
  const star = [...others].sort((a, b) => b.overall - a.overall)[0];
  const young = [...others].filter((p) => p.id !== star.id).sort((a, b) => a.age - b.age)[0];
  const nick = { IGL: igl.nick, STAR: star.nick, YOUNG: young.nick };
  const item: LeakedComms = {
    id: `comms-${state.nextSerial}`, season: state.season, week: state.week, tone, title: spec.title,
    lines: spec.lines.map(([who, text]) => ({ speaker: nick[who], text })),
    choices: spec.choices.map(([id, label, morale, chemistry, board, outcome]) => ({ id, label, morale, chemistry, board, outcome })),
    status: 'ABERTA', answeredId: null, expiresAbsWeek: absWeek(state) + COMMS_WEEKS,
  };
  return { ...state, nextSerial: state.nextSerial + 1, comms: [item, ...state.comms].slice(0, COMMS_LIMIT) };
}

export const LEAK_CHANCE = 0.3;

/** Depois da partida, às vezes o rádio vaza. Uma conversa aberta por vez. */
export function maybeLeakComms(state: FmCareerState): FmCareerState {
  if (state.comms.some((c) => c.status === 'ABERTA') || rngFor(state, 'vazamento')() >= LEAK_CHANCE) return state;
  return leakComms(state, 'partida');
}

export function answerLeakedComms(state: FmCareerState, commsId: string, choiceId: string): FmCareerState {
  const item = state.comms.find((c) => c.id === commsId);
  const choice = item?.choices.find((c) => c.id === choiceId);
  if (!item || item.status !== 'ABERTA' || !choice) return state;
  const next = updateUserPlayers(state, (p) => ({ ...p, morale: clamp(p.morale + choice.morale, 0, 100) }));
  return {
    ...shiftBoard(shiftChemistry(next, choice.chemistry), choice.board),
    comms: state.comms.map((c) => (c.id === commsId ? { ...c, status: 'RESPONDIDA', answeredId: choiceId } : c)),
  };
}

/** Entrosamento que uma briga ignorada custa. */
export const IGNORED_COMMS = -3;
/** Briga ignorada por duas semanas cobra no entrosamento. */
export function expireComms(state: FmCareerState): FmCareerState {
  const stale = state.comms.filter((c) => c.status === 'ABERTA' && c.expiresAbsWeek < absWeek(state));
  if (!stale.length) return state;
  const next: FmCareerState = { ...state, comms: state.comms.map((c) => (stale.includes(c) ? { ...c, status: 'EXPIRADA' } : c)) };
  return stale.some((c) => c.tone === 'TENSAO')
    ? pushNews(shiftChemistry(next, IGNORED_COMMS), { category: 'Equipe', title: 'Ninguém falou sobre o áudio', body: 'O assunto morreu no grupo e ficou no servidor. O entrosamento sentiu.' })
    : next;
}

// ─── Herança: ex-jogadores na comissão ───────────────────────────────────────

export const LEGACY_CATALOG: Record<LegacyRole, { label: string; boosts: 'ASSISTENTE_TATICO' | 'ANALISTA_DEMO' | 'OLHEIRO_CHEFE'; effect: string }> = {
  TECNICO: { label: 'Técnico', boosts: 'ASSISTENTE_TATICO', effect: 'Força extra em toda partida, treino e entrosamento mais rápidos.' },
  ANALISTA: { label: 'Analista', boosts: 'ANALISTA_DEMO', effect: 'Demo mais precisa, vícios mais cedo e contra-tática mais forte.' },
  OLHEIRO: { label: 'Olheiro', boosts: 'OLHEIRO_CHEFE', effect: 'Missões de base mais curtas e com mais nomes.' },
};

const levelFromPeak = (overall: number) => clamp(Math.round((overall - 70) / 5), 1, 5);

function legacyMember(id: string, nick: string, nationality: string, role: LegacyRole, peak: number, formerClub: string, season: number, alumni = false): LegacyStaffMember {
  // Quem já vestiu a camisa rende mais e cobra menos.
  const level = clamp(levelFromPeak(peak) + Number(alumni), 1, 5);
  return { id, nick, nationality, role, level, salaryK: Math.max(1, Math.round((2 + level * 2) * (alumni ? 0.75 : 1))), formerClub, retiredSeason: season, alumni };
}

/** Nomes que já estavam fora do servidor antes do save. Nenhum deles joga no banco de clubes. */
export const createLegacyStaff = (): LegacyStaffState => ({
  pool: [
    legacyMember('lenda-fnx', 'fnx', 'BR', 'TECNICO', 82, 'Cena brasileira', 0),
    legacyMember('lenda-get-right', 'GeT_RiGhT', 'SE', 'ANALISTA', 88, 'Cena sueca', 0),
    legacyMember('lenda-pashabiceps', 'pashaBiceps', 'PL', 'OLHEIRO', 80, 'Cena polonesa', 0),
    legacyMember('lenda-seangares', 'seangares', 'US', 'TECNICO', 78, 'Cena norte-americana', 0),
  ],
  hired: [], alumniIds: [],
});

const roleAfterRetirement = (role: PlayerRole): LegacyRole => (role === 'IGL' ? 'TECNICO' : role === 'AWP' || role === 'LURKER' ? 'ANALISTA' : 'OLHEIRO');

/** Força que o técnico ex-jogador soma em cada partida. */
export const legacyCoachSkill = (state: FmCareerState) => (state.legacy.hired.find((m) => m.role === 'TECNICO')?.level ?? 0) * 0.3;

export const legacyHireCostK = (member: LegacyStaffMember) => member.salaryK * 2;

/** Um ex-jogador por função. Sem caixa ou com a vaga ocupada, nada muda. */
export function hireLegacyStaff(state: FmCareerState, memberId: string): FmCareerState {
  const member = state.legacy.pool.find((m) => m.id === memberId);
  if (!member || state.legacy.hired.some((m) => m.role === member.role) || getUserClub(state).balanceK < legacyHireCostK(member)) return state;
  let next: FmCareerState = {
    ...state, legacy: { ...state.legacy, pool: state.legacy.pool.filter((m) => m.id !== memberId), hired: [...state.legacy.hired, member] },
  };
  const { label, effect } = LEGACY_CATALOG[member.role];
  next = book(next, `${label}: ${member.nick}`, -legacyHireCostK(member), 'COMISSAO');
  if (member.alumni) next = updateUserPlayers(next, (p) => ({ ...p, morale: clamp(p.morale + 4, 0, 100) }));
  return pushNews(next, {
    category: 'Equipe', title: member.alumni ? `${member.nick} volta para casa como ${lowerFirst(label)}` : `${member.nick} entra na comissão: ${lowerFirst(label)}`,
    body: `${effect} Custa ${formatMoneyK(member.salaryK)} por mês.`,
  });
}

export function dismissLegacyStaff(state: FmCareerState, memberId: string): FmCareerState {
  const member = state.legacy.hired.find((m) => m.id === memberId);
  if (!member) return state;
  return syncFinances({ ...state, legacy: { ...state.legacy, hired: state.legacy.hired.filter((m) => m.id !== memberId), pool: [member, ...state.legacy.pool].slice(0, 14) } });
}

/** Guarda quem já jogou no clube, para reconhecer a prata da casa quando ela se aposentar. */
export function trackAlumni(state: FmCareerState): FmCareerState {
  const missing = getUserClub(state).players.map((p) => p.id).filter((id) => !state.legacy.alumniIds.includes(id));
  return missing.length ? { ...state, legacy: { ...state.legacy, alumniIds: [...missing, ...state.legacy.alumniIds].slice(0, 80) } } : state;
}

/**
 * O jogador do clube que combinou parar: sai do elenco e vira ex-jogador da casa. Com `staff`, já entra na comissão se a
 * vaga da função estiver aberta; senão, fica no mercado de comissão.
 */
export function retirePlayer(state: FmCareerState, playerId: string, staff: boolean): FmCareerState {
  const club = getUserClub(state);
  const player = club.players.find((p) => p.id === playerId);
  if (!player) return state;
  const member = legacyMember(`lenda-${player.id}`, player.nick, player.nationality, roleAfterRetirement(player.role), player.overall + 4, club.name, state.season, true);
  const hired = staff && !state.legacy.hired.some((m) => m.role === member.role);
  return syncFinances({
    ...updateClub(state, club.id, (c) => ensureFiveStarters({ ...c, players: c.players.filter((p) => p.id !== playerId) }, `fim-${absWeek(state)}`)),
    legacy: { ...state.legacy, hired: hired ? [...state.legacy.hired, member] : state.legacy.hired, pool: hired ? state.legacy.pool : [member, ...state.legacy.pool].slice(0, 14) },
  });
}

const retirementChance = (age: number) => (age < 33 ? 0 : age < 35 ? 0.25 : age < 37 ? 0.5 : 0.85);

/**
 * Fim de temporada: veteranos dos rivais e do mercado livre se aposentam e viram comissão. O elenco do usuário não
 * perde ninguém com contrato: a decisão ali é dele.
 */
export function retireVeterans(state: FmCareerState): FmCareerState {
  const rng = rngFor(state, 'aposentadoria');
  const retired: { player: RealPlayer; club: string }[] = [];
  const busy = inTalks(state);
  const leaves = (p: RealPlayer, club: string) => {
    // Quem está na mesa ou em teste com você joga mais uma temporada.
    if (p.loan || rng() >= retirementChance(p.age) || busy.has(p.id)) return false;
    retired.push({ player: p, club });
    return true;
  };
  const clubs = state.clubs.map((c) => {
    if (c.id === state.userClubId) return c;
    const players = c.players.map((p) => {
      if (!leaves(p, c.name)) return p;
      // O substituto é um jovem um pouco abaixo de quem saiu, para o clube não desabar.
      const youth = createYouthPlayer(c.id, c.region, p.role, `apos-${state.season}-${p.id}`, p.isStarter);
      return buildPlayer({
        id: youth.id, nick: youth.nick, nationality: youth.nationality, age: 20, role: p.role, overall: Math.max(66, p.overall - 3),
        clubId: c.id, isStarter: p.isStarter, contractMonths: 24,
      });
    });
    return { ...c, players };
  });
  const freeAgents = state.freeAgents.filter((p) => !leaves(p, 'Mercado livre'));
  if (!retired.length) return state;
  const fresh = retired.map(({ player, club }) => legacyMember(
    `lenda-${player.id}`, player.nick, player.nationality, roleAfterRetirement(player.role), player.overall + 4, club, state.season,
    state.legacy.alumniIds.includes(player.id),
  ));
  let next: FmCareerState = { ...state, clubs, freeAgents, legacy: { ...state.legacy, pool: [...fresh, ...state.legacy.pool].slice(0, 14) } };
  for (const m of fresh.slice(0, 3)) {
    next = pushNews(next, {
      category: 'Mercado', title: `${m.nick} se aposenta`, body: `Última camisa: ${m.formerClub}. Já aceita conversar para ser ${lowerFirst(LEGACY_CATALOG[m.role].label)}.`,
    });
  }
  return next;
}

