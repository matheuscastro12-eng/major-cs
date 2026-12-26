// Olheiros: quanto o clube sabe de cada jogador, o que a tela pode mostrar e as missões que revelam o resto.
import { ACADEMY_PROSPECTS_POOL, getAllRealPlayers, regionOfNation } from '../../../data/realTeams.ts';
import type { RealPlayer, RegionId } from '../../../data/realTeams.ts';
import { homeRegion } from '../../../data/tournaments.ts';
import { ATTR, clamp } from '../../career.ts';
import { STAFF_CATALOG } from '../market.ts';
import { absWeek, book, clubById, getUserClub, pushInbox, rngFor, staffLevel } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { getStaffAttributes } from './staff.ts';
import { findPlayer, getDepth, hash01, pct, withDepth } from './state.ts';
import type { KnowledgeLevel, PersonalityTraits, ScoutAssignment, ScoutCircuit, ScoutedLevels, ScoutedPlayerView, ScoutedRange, TraitKey } from './types.ts';

// ─── Personalidade ───────────────────────────────────────────────────────────

/** Potencial publicado no banco original: o teto oculto não muda enquanto o jogador evolui. */
let publishedPotential: Map<string, number> | null = null;
const originalPotential = (id: string) => {
  publishedPotential ??= new Map([...getAllRealPlayers(), ...ACADEMY_PROSPECTS_POOL].map((p) => [p.id, p.potential]));
  return publishedPotential.get(id) ?? 76 + Math.round(hash01(`${id}-teto`) * 14);
};

/** Média de dois sorteios: a maioria fica no meio, os extremos são raros. */
const bell = (id: string, topic: string) => Math.round(100 * ((hash01(`${id}-${topic}-1`) + hash01(`${id}-${topic}-2`)) / 2));

const people = new Map<string, PersonalityTraits>();
/** Os traços saem só do id: o mesmo jogador é a mesma pessoa em qualquer save, e a conta é feita uma vez. */
export function getPersonalityTraits(playerId: string): PersonalityTraits {
  let traits = people.get(playerId);
  if (!traits) people.set(playerId, (traits = {
    lanClutch: bell(playerId, 'lan'), tiltResilience: bell(playerId, 'tilt'), workEthic: bell(playerId, 'treino'),
    hiddenPotential: clamp(originalPotential(playerId) + Math.round(hash01(`${playerId}-oculto`) * 12) - 5, 0, 99),
  }));
  return traits;
}

/** Até onde ele chega de fato: o teto oculto só conta quando passa do potencial publicado. */
export const trueCeiling = (player: Pick<RealPlayer, 'id' | 'potential'>): number => Math.max(player.potential, getPersonalityTraits(player.id).hiddenPotential);

const TRAIT_LABEL: Record<Exclude<TraitKey, 'hiddenPotential'>, [low: string, mid: string, high: string]> = {
  lanClutch: ['Choka em LAN', 'Joga igual em LAN', 'Brilha em LAN'],
  tiltResilience: ['Tilta fácil', 'Humor estável', 'Frio sob pressão'],
  workEthic: ['Indisciplinado', 'Treina o combinado', 'Profissional exemplar'],
};
export const traitLabel = (key: Exclude<TraitKey, 'hiddenPotential'>, value: number) => TRAIT_LABEL[key][value < 38 ? 0 : value <= 62 ? 1 : 2];

// ─── Conhecimento ────────────────────────────────────────────────────────────

/** O que se sabe sem mandar olheiro: o próprio elenco por inteiro, a vizinhança bem, o resto pela TV. */
function baseKnowledge(state: FmCareerState, player: RealPlayer): number {
  const user = getUserClub(state);
  if (player.clubId === user.id || state.academy.some((p) => p.id === player.id)) return 100;
  const club = clubById(state, player.clubId);
  const near = (club?.region ?? regionOfNation(player.nationality)) === homeRegion(state);
  const sameTier = club ? club.tier === user.tier : user.tier === 3;
  const base = near && sameTier ? 78 : near ? 52 : sameTier ? 38 : 20;
  // Todo mundo já viu a estrela do Major jogar.
  const fame = Math.max(0, player.overall - 84) * 2;
  return Math.round(clamp(base + fame + (hash01(`${player.id}-visto`) - 0.5) * 12, 5, 90));
}

/** 0..100. */
export const getPlayerKnowledge = (state: FmCareerState, player: RealPlayer): number =>
  Math.max(baseKnowledge(state, player), getDepth(state).knowledge[player.id] ?? 0);

export const knowledgeLevel = (knowledge: number): KnowledgeLevel =>
  (knowledge >= 100 ? 'COMPLETO' : knowledge > 70 ? 'AVANCADO' : knowledge > 30 ? 'PARCIAL' : 'DESCONHECIDO');

/** Guarda a observação. Conhecimento nunca diminui. */
export function raiseKnowledge(state: FmCareerState, gains: Record<string, number>): FmCareerState {
  const knowledge = { ...getDepth(state).knowledge };
  for (const [id, gain] of Object.entries(gains)) {
    const found = findPlayer(state, id);
    if (found) knowledge[id] = Math.round(pct(getPlayerKnowledge(state, found.player) + gain));
  }
  return withDepth(state, { knowledge });
}

/** Largura da faixa: 20 pontos no escuro, 4 perto do fim, exata em 100. */
const rangeWidth = (knowledge: number) =>
  (knowledge >= 100 ? 0 : knowledge > 70 ? 8 - Math.floor((knowledge - 71) / 7) : 20 - Math.floor(Math.max(0, knowledge - 30) / 5));

/** O valor real cai num ponto fixo da faixa, que só encolhe: observar mais nunca contradiz o relatório anterior. */
function rangeOf(value: number, knowledge: number, topic: string): ScoutedRange {
  const width = rangeWidth(knowledge);
  const low = value - Math.round(width * hash01(topic));
  return [clamp(low, 1, 99), clamp(low + width, 1, 99)];
}

/** O atributo que qualquer vídeo de highlights já entrega. */
const SIGNATURE: Record<RealPlayer['role'], number> = {
  IGL: ATTR.LIDERANCA, AWP: ATTR.AIM, ENTRY: ATTR.AIM, LURKER: ATTR.CLUTCH, ANCHOR: ATTR.POSICIONAMENTO,
};
/** Conhecimento em que cada traço aparece. O teto oculto só com tudo revelado. */
export const TRAIT_AT: Record<TraitKey, number> = { workEthic: 71, tiltResilience: 80, lanClutch: 90, hiddenPotential: 100 };

/** O nível e o potencial em faixa: tudo o que uma lista de mil nomes mostra de cada um. */
export function getScoutedLevels(state: FmCareerState, player: RealPlayer, knowledge = getPlayerKnowledge(state, player)): ScoutedLevels {
  const level = knowledgeLevel(knowledge);
  return {
    knowledge, level,
    overall: rangeOf(player.overall, knowledge, `${player.id}-ovr`),
    potential: level === 'DESCONHECIDO' ? null : rangeOf(trueCeiling(player), knowledge, `${player.id}-pot`),
  };
}

/** O que a tela pode mostrar de um jogador com o que o clube sabe hoje. */
export function getScoutedPlayerView(state: FmCareerState, player: RealPlayer): ScoutedPlayerView {
  const levels = getScoutedLevels(state, player);
  const { knowledge } = levels;
  const dark = levels.level === 'DESCONHECIDO';
  const real = { ...getPersonalityTraits(player.id), hiddenPotential: trueCeiling(player) };
  const traits = Object.fromEntries(
    (Object.keys(TRAIT_AT) as TraitKey[]).map((k) => [k, knowledge >= TRAIT_AT[k] ? real[k] : null]),
  ) as ScoutedPlayerView['traits'];
  const traitLabels: ScoutedPlayerView['traitLabels'] = {};
  for (const k of ['lanClutch', 'tiltResilience', 'workEthic'] as const) if (traits[k] !== null) traitLabels[k] = traitLabel(k, real[k]);
  return {
    playerId: player.id, ...levels,
    attributes: player.attributes.map((v, i) => (dark && i !== SIGNATURE[player.role] ? null : rangeOf(v, knowledge, `${player.id}-a${i}`))),
    traits, traitLabels,
  };
}

/** "?", "72–88" ou "80". */
export const formatScoutedRange = (range: ScoutedRange): string =>
  (!range ? '?' : range[0] === range[1] ? `${range[0]}` : `${range[0]}–${range[1]}`);

// ─── Missões ─────────────────────────────────────────────────────────────────

export const SCOUT_CIRCUITS: Record<ScoutCircuit, { label: string; region: RegionId | null; weeks: number; costK: number }> = {
  FPL: { label: 'FPL', region: null, weeks: 4, costK: 14 },
  FACEIT: { label: 'FACEIT', region: null, weeks: 3, costK: 7 },
  REGIONAL_SA: { label: 'Circuito sul-americano', region: 'BR/SA', weeks: 4, costK: 8 },
  REGIONAL_EU: { label: 'Circuito europeu', region: 'EU', weeks: 4, costK: 12 },
  REGIONAL_NA: { label: 'Circuito norte-americano', region: 'NA', weeks: 4, costK: 10 },
  REGIONAL_CIS: { label: 'Circuito CIS', region: 'CIS', weeks: 4, costK: 10 },
  REGIONAL_ASIA: { label: 'Circuito asiático', region: 'ASIA', weeks: 4, costK: 12 },
};
export const PLAYER_SCOUT_COST_K = 5;

/** Um olheiro sem comissão; dois com chefe nível 2; três com nível 4. */
export const scoutCapacity = (state: FmCareerState) => 1 + Math.floor(staffLevel(state, 'OLHEIRO_CHEFE') / 2);

function addScout(state: FmCareerState, draft: Pick<ScoutAssignment, 'kind' | 'circuit' | 'playerId' | 'weeksLeft' | 'costK'>, label: string): FmCareerState {
  const { scouts } = getDepth(state);
  if (scouts.length >= scoutCapacity(state) || getUserClub(state).balanceK < draft.costK) return state;
  const scout: ScoutAssignment = { ...draft, id: `olheiro-${state.nextSerial}`, startedAbsWeek: absWeek(state), seenIds: draft.playerId ? [draft.playerId] : [] };
  const next = withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { scouts: [...scouts, scout] });
  return book(next, `Olheiro: ${label}`, -draft.costK, 'OLHEIRO');
}

/** Manda um olheiro seguir um jogador até saber tudo. Sem olheiro livre, sem caixa ou já conhecido, nada muda. */
export function assignScoutToPlayer(state: FmCareerState, playerId: string): FmCareerState {
  const found = findPlayer(state, playerId);
  if (!found || getPlayerKnowledge(state, found.player) >= 100 || getDepth(state).scouts.some((s) => s.playerId === playerId)) return state;
  return addScout(state, { kind: 'JOGADOR', playerId, weeksLeft: null, costK: PLAYER_SCOUT_COST_K }, found.player.nick);
}

/** Observa um circuito por algumas semanas. Uma missão por circuito. */
export function startCircuitScouting(state: FmCareerState, circuit: ScoutCircuit): FmCareerState {
  const spec = SCOUT_CIRCUITS[circuit];
  if (!spec || getDepth(state).scouts.some((s) => s.circuit === circuit)) return state;
  return addScout(state, { kind: 'CIRCUITO', circuit, weeksLeft: spec.weeks, costK: spec.costK }, spec.label);
}

/** Chama o olheiro de volta. O que ele viu fica; o custo não volta. */
export function cancelScout(state: FmCareerState, scoutId: string): FmCareerState {
  const { scouts } = getDepth(state);
  return scouts.some((s) => s.id === scoutId) ? withDepth(state, { scouts: scouts.filter((s) => s.id !== scoutId) }) : state;
}

/** Quem aparece em cada circuito: FPL reúne a elite, FACEIT os livres e os mais novos. */
export function circuitPlayers(state: FmCareerState, circuit: ScoutCircuit): RealPlayer[] {
  const rivals = state.clubs.filter((c) => c.id !== state.userClubId);
  const { region } = SCOUT_CIRCUITS[circuit];
  if (region) {
    return [...rivals.filter((c) => c.region === region).flatMap((c) => c.players), ...state.freeAgents.filter((p) => regionOfNation(p.nationality) === region)];
  }
  const everyone = [...rivals.flatMap((c) => c.players), ...state.freeAgents];
  return circuit === 'FPL' ? everyone.filter((p) => p.overall >= 82) : [...state.freeAgents, ...everyone.filter((p) => p.age <= 20 && p.clubId !== 'free-agent')];
}

/** Pontos de conhecimento por semana: nível do olheiro-chefe e atributo de scouting da comissão. */
export function weeklyScoutGain(state: FmCareerState, kind: ScoutAssignment['kind']): number {
  const level = staffLevel(state, 'OLHEIRO_CHEFE');
  const skill = getStaffAttributes(state).scouting / 20;
  return Math.round(kind === 'JOGADOR' ? 16 + level * 6 + skill : 9 + level * 3 + skill);
}

/** Semanas de olheiro num jogador até o relatório completo. */
export const weeksToKnow = (state: FmCareerState, player: RealPlayer): number =>
  Math.ceil((100 - getPlayerKnowledge(state, player)) / weeklyScoutGain(state, 'JOGADOR'));

/** Quantos jogadores uma missão de circuito vê por semana. */
export const circuitSeen = (state: FmCareerState): number => 4 + staffLevel(state, 'OLHEIRO_CHEFE');

/** Uma semana de observação. Relatório na caixa de entrada quando a missão termina. */
export function advanceScouts(state: FmCareerState): FmCareerState {
  let next = state;
  const running: ScoutAssignment[] = [];
  const report = (s: FmCareerState, subject: string, body: string, playerId?: string) => pushInbox(s, {
    from: 'OLHEIRO', senderName: s.staff.find((m) => m.role === 'OLHEIRO_CHEFE')?.name ?? STAFF_CATALOG.OLHEIRO_CHEFE.name,
    subject, body, choices: [], link: 'MERCADO', ...(playerId ? { playerId } : {}),
  });
  for (const scout of getDepth(state).scouts) {
    const gain = weeklyScoutGain(next, scout.kind);
    if (scout.playerId) {
      const found = findPlayer(next, scout.playerId);
      // Aposentou ou saiu do circuito: o olheiro volta sem relatório.
      if (!found) continue;
      next = raiseKnowledge(next, { [scout.playerId]: gain });
      if (getPlayerKnowledge(next, found.player) < 100) {
        running.push(scout);
        continue;
      }
      const t = getPersonalityTraits(scout.playerId);
      next = report(next, `Relatório completo: ${found.player.nick}`,
        `${traitLabel('lanClutch', t.lanClutch)}. ${traitLabel('tiltResilience', t.tiltResilience)}. ${traitLabel('workEthic', t.workEthic)}. Overall ${found.player.overall}, teto estimado em ${trueCeiling(found.player)}.`, scout.playerId);
      continue;
    }
    const rng = rngFor(next, `${scout.id}-semana`);
    const seen = circuitPlayers(next, scout.circuit!)
      .map((p) => ({ p, known: getPlayerKnowledge(next, p), order: rng() })).filter((x) => x.known < 100)
      // Metade sorteio, metade quem ainda é mistério.
      .sort((a, b) => a.known / 100 + a.order - b.known / 100 - b.order).slice(0, circuitSeen(next)).map((x) => x.p.id);
    next = raiseKnowledge(next, Object.fromEntries(seen.map((id) => [id, gain])));
    const updated = { ...scout, weeksLeft: scout.weeksLeft! - 1, seenIds: [...new Set([...scout.seenIds, ...seen])] };
    if (updated.weeksLeft > 0) {
      running.push(updated);
      continue;
    }
    // Só o que o relatório já permite dizer: o piso da faixa de potencial, nunca o número real.
    const best = updated.seenIds.flatMap((id) => findPlayer(next, id)?.player ?? [])
      .map((p) => ({ p, view: getScoutedPlayerView(next, p) })).filter((x) => x.view.potential && x.p.age <= 23)
      .sort((a, b) => b.view.potential![0] - a.view.potential![0])[0];
    next = report(next, `Fim da observação: ${SCOUT_CIRCUITS[scout.circuit!].label}`,
      `${updated.seenIds.length} jogadores observados.${best ? ` O nome é ${best.p.nick}, ${best.p.age} anos: potencial ${formatScoutedRange(best.view.potential)}.` : ' Ninguém saltou aos olhos.'}`, best?.p.id);
  }
  return withDepth(next, { scouts: running });
}
