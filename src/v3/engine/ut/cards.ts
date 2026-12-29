// Catálogo de cartas e química. Usado pelo jogo e pelo servidor PvP: nada aqui depende do navegador.
import { ALL_CLUBS, CIRCUIT, FORMER_PLAYERS, FREE_AGENTS, PLAYER_RATINGS, PLAYER_ROLES, REAL_CLUBS, STAND_INS } from '../../data/realTeams.ts';
import type { RealPlayer } from '../../data/realTeams.ts';
import type { PlayerAttributes, PlayerRole, PlayStyleId } from '../../types.ts';
import { clamp } from '../career.ts';
import { ICON_ROWS } from './icons.ts';
import type { UtCard, UtCardTemplate, UtChemistry, UtRarity } from './types.ts';

/** Da mais comum para a mais rara. */
export const UT_RARITIES: UtRarity[] = ['BASE', 'DESTAQUE', 'MVP EVENTO', 'MAJOR FOIL', 'LENDA'];
export const rarityRank = (rarity: UtRarity) => UT_RARITIES.indexOf(rarity);

/** O nome da função nas frases do motor. ANCHOR é só o código: no jogo inteiro ela se chama Support. */
export const ROLE_LABEL: Record<PlayerRole, string> = { IGL: 'IGL', AWP: 'AWP', ENTRY: 'Entry', LURKER: 'Lurker', ANCHOR: 'Support' };

const PREFIX: Record<Exclude<UtRarity, 'LENDA'>, string> = { BASE: 'base', DESTAQUE: 'destaque', 'MVP EVENTO': 'mvp', 'MAJOR FOIL': 'foil' };
const RARITY_BONUS: Record<UtRarity, number> = { BASE: 0, DESTAQUE: 2, 'MVP EVENTO': 4, 'MAJOR FOIL': 6, LENDA: 0 };
/** Tamanho da tiragem, o número depois da barra no serial. */
export const PRINT_RUN: Record<UtRarity, number> = { BASE: 5000, DESTAQUE: 1000, 'MVP EVENTO': 500, 'MAJOR FOIL': 250, LENDA: 100 };

const round2 = (v: number) => Math.round(v * 100) / 100;

// ─── Lendas ──────────────────────────────────────────────────────────────────

type LegendRow = [nick: string, nationality: string, role: PlayerRole, overall: number, age: number];

/** Formações históricas. O clube da carta é o time daquele ano, então lendas do mesmo time têm vínculo. */
const LEGEND_TEAMS: [clubId: string, clubName: string, players: LegendRow[]][] = [
  ['sk-2016', 'SK 2016', [['FalleN', 'BR', 'IGL', 95, 25], ['coldzera', 'BR', 'LURKER', 97, 21], ['fer', 'BR', 'ENTRY', 94, 24], ['TACO', 'BR', 'ANCHOR', 91, 21]]],
  ['mibr-2006', 'mibr 2006', [['cogu', 'BR', 'AWP', 93, 23]]],
  ['navi-2021', 'NAVI 2021', [['s1mple', 'UA', 'AWP', 98, 24], ['electroNic', 'RU', 'ENTRY', 93, 23]]],
  ['astralis-2019', 'Astralis 2019', [['gla1ve', 'DK', 'IGL', 94, 24], ['dev1ce', 'DK', 'AWP', 96, 24], ['dupreeh', 'DK', 'ENTRY', 93, 26], ['Magisk', 'DK', 'LURKER', 93, 21], ['Xyp9x', 'DK', 'ANCHOR', 93, 24]]],
  ['fnatic-2015', 'fnatic 2015', [['olofmeister', 'SE', 'ENTRY', 95, 23], ['flusha', 'SE', 'LURKER', 93, 22], ['pronax', 'SE', 'IGL', 91, 24]]],
  ['nip-2013', 'NiP 2013', [['GeT_RiGhT', 'SE', 'LURKER', 95, 23], ['f0rest', 'SE', 'ENTRY', 94, 25]]],
  ['envyus-2015', 'EnVyUs 2015', [['kennyS', 'FR', 'AWP', 94, 20]]],
  // Fez 17 em 2024; o catálogo só tem maiores de idade.
  ['spirit-2024', 'Spirit 2024', [['donk', 'RU', 'ENTRY', 98, 18]]],
];

const LEGEND_DELTAS: Record<PlayerRole, PlayerAttributes> = {
  IGL: [-4, -4, 3, 4, 2, 5, 5, 1, 4], AWP: [3, 3, 2, -6, 3, -5, -12, 1, 1], ENTRY: [3, 4, -3, -5, 0, 0, -9, -1, 0],
  LURKER: [2, 0, 4, -3, 4, -3, -10, 1, 3], ANCHOR: [0, -1, 4, 4, 3, 3, -4, 4, 2],
};

function legendNumbers(role: PlayerRole, overall: number): Pick<UtCardTemplate, 'attributes' | 'stats'> {
  return {
    attributes: LEGEND_DELTAS[role].map((d) => clamp(overall + d, 40, 99)) as PlayerAttributes,
    stats: {
      rating: round2(1.05 + (overall - 90) * 0.03), adr: round2(74 + (overall - 90) * 1.6),
      kast: 72 + Math.round((overall - 90) * 0.5), impact: round2(1.08 + (overall - 90) * 0.035),
    },
  };
}

const legends: UtCardTemplate[] = LEGEND_TEAMS.flatMap(([clubId, clubName, players]) => players.map(([nick, nationality, role, overall, age]) => {
  const templateId = `lenda-${nick.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  return {
    templateId, playerId: templateId, nick, nationality, realClubId: clubId, realClubName: clubName, role, age, overall, rarity: 'LENDA',
    ...legendNumbers(role, overall),
  };
}));

/** Ícones e lendas com era e bio. Dão link de idioma e nacionalidade com qualquer um. */
export const UT_ICON_CATALOG: UtCardTemplate[] = ICON_ROWS.map((r) => ({
  templateId: r.id, playerId: r.playerId ?? r.id, nick: r.nick, nationality: r.nationality, realClubId: r.clubId, realClubName: r.clubName,
  role: r.role, age: r.age, overall: r.overall, rarity: 'LENDA', ...legendNumbers(r.role, r.overall),
  edition: r.edition, editionTitle: r.title, era: r.era, bio: r.bio, playStyles: r.playStyles,
}));
export const isIcon = (card: Pick<UtCardTemplate, 'edition'>): boolean => card.edition === 'ICON' || card.edition === 'LEGEND';

// ─── Cartas dos jogadores atuais ─────────────────────────────────────────────

const clubNames = new Map(ALL_CLUBS.map((c) => [c.id, c.name]));

/** Nível mínimo para ganhar cada edição especial. O brasileiro entra um pouco antes: é a casa do jogo. */
const SPECIAL_FROM: Record<Exclude<UtRarity, 'BASE' | 'LENDA'>, [world: number, brazil: number]> = {
  DESTAQUE: [79, 76], 'MVP EVENTO': [83, 79], 'MAJOR FOIL': [87, 83],
};

const SPECIALS = ['DESTAQUE', 'MVP EVENTO', 'MAJOR FOIL'] as const;
const earns = (p: RealPlayer, rarity: (typeof SPECIALS)[number], overall: number) => overall >= SPECIAL_FROM[rarity][p.nationality === 'BR' ? 1 : 0];

function editionsOf(p: RealPlayer): UtRarity[] {
  return ['BASE', ...SPECIALS.filter((r) => earns(p, r, p.overall))];
}

function edition(p: RealPlayer, rarity: Exclude<UtRarity, 'LENDA'>): UtCardTemplate {
  const bonus = RARITY_BONUS[rarity];
  return {
    templateId: `${PREFIX[rarity]}-${p.id}`, playerId: p.id, nick: p.nick, nationality: p.nationality, realClubId: p.clubId,
    realClubName: clubNames.get(p.clubId) ?? 'Agente livre', role: p.role, age: p.age, rarity,
    overall: Math.min(99, p.overall + bonus),
    attributes: p.attributes.map((v) => Math.min(99, v + bonus)) as PlayerAttributes,
    stats: { ...p.stats, rating: round2(p.stats.rating + bonus * 0.015), impact: round2(p.stats.impact + bonus * 0.015) },
  };
}

/** Titulares reais e agentes livres. Os jovens da base são fictícios e ficam de fora. */
const REAL_PLAYERS = [...REAL_CLUBS.flatMap((c) => c.players.filter((p) => p.isStarter && !p.academy)), ...FREE_AGENTS];

export const UT_CARD_CATALOG: UtCardTemplate[] = [
  ...REAL_PLAYERS.flatMap((p) => editionsOf(p).map((r) => edition(p, r as Exclude<UtRarity, 'LENDA'>))), ...legends,
];
const byTemplate = new Map(UT_CARD_CATALOG.map((t) => [t.templateId, t]));

/** Quanto cada ponto de overall encarece a carta no sorteio de packs e cápsulas. */
export const PULL = 1.4;
/** Dentro da raridade, quanto maior o overall, mais difícil. */
export const pullWeight = (pull = PULL) => (t: Pick<UtCardTemplate, 'overall'>): number => pull ** (80 - t.overall);
/** O máximo que um sorteio dá de carta de clube fora dos 50 principais. Elas são dois terços das BASE: sem limite, mais clube no jogo seria pack pior. */
const CIRCUIT_SHARE = 0.15;

/** Peso de cada carta da lista. Packs, cápsulas, mercado e a chance mostrada na tela fazem esta mesma conta. */
export function drawWeights(pool: UtCardTemplate[], weight: (t: UtCardTemplate) => number = pullWeight()): number[] {
  const weights = pool.map(weight), small = pool.map((t) => t.realClubId in CIRCUIT);
  const total = (circuit: boolean) => weights.reduce((sum, w, i) => sum + (small[i] === circuit ? w : 0), 0);
  const cut = Math.min(1, (total(false) * CIRCUIT_SHARE) / (1 - CIRCUIT_SHARE) / (total(true) || 1));
  return cut ? weights.map((w, i) => (small[i] ? w * cut : w)) : weights;
}

const onceEarned = (p: RealPlayer) => SPECIALS.filter((r) => earns(p, r, Math.max(p.overall, PLAYER_RATINGS[p.id]?.w[0] ?? 0)));
/**
 * Fora dos packs, mas quem já tem continua com ela: a edição que o jogador ganhou com a nota antiga e tudo de quem saiu do
 * jogo (clube que acabou, jogador que virou técnico).
 */
const RETIRED = new Map([
  ...REAL_PLAYERS.flatMap((p) => onceEarned(p).filter((r) => !earns(p, r, p.overall)).map((r) => edition(p, r))),
  ...FORMER_PLAYERS.flatMap((p) => (['BASE', ...onceEarned(p)] as const).map((r) => edition(p, r))),
].map((t) => [t.templateId, t]));
const baseOf = (playerId: string) => byTemplate.get(`base-${playerId}`) ?? RETIRED.get(`base-${playerId}`);

// ─── Cria da Base ────────────────────────────────────────────────────────────

const TIER_3_CLUBS = new Set(ALL_CLUBS.filter((c) => c.tier === 3).map((c) => c.id));
const EVOLVED_ID = /^cria([234])-(.+)$/;
const EVOLVED: Record<number, [overall: number, rarity: UtRarity]> = { 2: [78, 'DESTAQUE'], 3: [84, 'MVP EVENTO'], 4: [90, 'MAJOR FOIL'] };

/** Carta BASE de 70 a 75, de brasileiro ou de clube Tier 3. */
export const isEvolvable = (t: UtCardTemplate) =>
  t.rarity === 'BASE' && t.overall >= 70 && t.overall <= 75 && (t.nationality === 'BR' || TIER_3_CLUBS.has(t.realClubId));

/** Jogador e nível de um modelo evoluído ("cria3-<jogador>"), ou null. */
export function parseEvolved(templateId: string): { playerId: string; level: number } | null {
  const match = EVOLVED_ID.exec(templateId);
  return match && { playerId: match[2], level: Number(match[1]) };
}

export const evolvedTemplateId = (playerId: string, level: number) => (level > 1 ? `cria${level}-${playerId}` : `base-${playerId}`);

/** As versões evoluídas ficam fora do catálogo: não saem em pack, cápsula nem leilão. */
function evolvedTemplate(templateId: string): UtCardTemplate | undefined {
  const evolved = parseEvolved(templateId);
  const base = evolved && baseOf(evolved.playerId);
  if (!base || !isEvolvable(base)) return undefined;
  const [floor, rarity] = EVOLVED[evolved.level];
  const overall = floor + Math.floor((base.overall - 70) / 2);
  const gain = overall - base.overall;
  return {
    ...base, templateId, rarity, overall, attributes: base.attributes.map((v) => clamp(v + gain, 1, 99)) as PlayerAttributes,
    stats: { ...base.stats, rating: round2(base.stats.rating + gain * 0.015), impact: round2(base.stats.impact + gain * 0.015) },
  };
}

// ─── Seleção da Semana e Major MVP ───────────────────────────────────────────

const iconsById = new Map(UT_ICON_CATALOG.map((t) => [t.templateId, t]));
const SPECIAL_ID = /^(totw|majormvp)-(.+)$/;
const MAJOR_MVPS = ['spirit-donk', 'falcons-m0nesy', 'vitality-ropz', 'furia-kscerato', 'furia-yuurih', 'spirit-magixx'];
const ROLE_STYLE: Record<PlayerRole, PlayStyleId> = {
  IGL: 'IGL_MASTERMIND', AWP: 'ICE_VEINS', ENTRY: 'ONE_TAPPER', LURKER: 'CLUTCH_MINISTER', ANCHOR: 'FLASH_ARCHITECT',
};

/** "totw-<jogador>" existe para todo jogador real; "majormvp-<jogador>", só para os seis da lista. */
function specialTemplate(templateId: string): UtCardTemplate | undefined {
  const [, kind, playerId] = SPECIAL_ID.exec(templateId) ?? [];
  const base = playerId ? baseOf(playerId) : undefined;
  const mvp = kind === 'majormvp';
  if (!base || (mvp && !MAJOR_MVPS.includes(playerId))) return undefined;
  const bonus = mvp ? 8 : 5;
  return {
    ...base, templateId, rarity: mvp ? 'MAJOR FOIL' : 'MVP EVENTO', overall: Math.min(99, base.overall + bonus),
    attributes: base.attributes.map((v) => Math.min(99, v + bonus)) as PlayerAttributes,
    stats: { ...base.stats, rating: round2(base.stats.rating + bonus * 0.015), impact: round2(base.stats.impact + bonus * 0.015) },
    edition: mvp ? 'MAJOR_MVP' : 'TOTW', editionTitle: mvp ? 'Major MVP' : 'Seleção da Semana', ...(mvp ? { playStyles: [ROLE_STYLE[base.role]] } : {}),
  };
}

export const UT_MAJOR_MVP_CATALOG: UtCardTemplate[] = MAJOR_MVPS.map((id) => specialTemplate(`majormvp-${id}`)!);

const lookUp = (templateId: string) =>
  byTemplate.get(templateId) ?? iconsById.get(templateId) ?? evolvedTemplate(templateId) ?? specialTemplate(templateId) ?? RETIRED.get(templateId);

/** Carta antiga de quem deu lugar a um jovem fictício: a mesma chave, com os dados dele. */
function standInTemplate(templateId: string): UtCardTemplate | undefined {
  const at = templateId.indexOf('-') + 1, id = STAND_INS[templateId.slice(at)];
  const now = id ? lookUp(templateId.slice(0, at) + id) ?? lookUp(`base-${id}`) : undefined;
  return now && { ...now, templateId };
}

/** Única porta para um modelo: jogo e servidor reconstroem por aqui também as cartas que não saem em pack. */
export const getUtTemplate = (templateId: string) => lookUp(templateId) ?? standInTemplate(templateId);

// ─── Valor ───────────────────────────────────────────────────────────────────

const RARITY_VALUE: Record<UtRarity, number> = { BASE: 1, DESTAQUE: 1.5, 'MVP EVENTO': 2.3, 'MAJOR FOIL': 3.6, LENDA: 4.6 };
const roundCoins = (v: number) => Math.round(v / 50) * 50;

/** Daqui para cima cada ponto de overall encarece mais: é o que mantém o quinteto de elite como meta de semanas, e não do primeiro dia. */
const STAR_OVERALL = 82;

/** Preço de referência no leilão. */
export const utMarketValue = (card: Pick<UtCardTemplate, 'overall' | 'rarity'>) =>
  Math.max(200, roundCoins(600 * 1.13 ** (Math.min(card.overall, STAR_OVERALL) - 70) * 1.21 ** Math.max(0, card.overall - STAR_OVERALL) * RARITY_VALUE[card.rarity]));

const ID_SEPARATOR = '~';

/** Cópia numerada de um modelo. serialNo é a tiragem; copy torna o id único dentro do clube. */
export function createUtCard(template: UtCardTemplate, serialNo: number, copy: number | string, untradeable = false): UtCard {
  const run = PRINT_RUN[template.rarity];
  return {
    ...template, id: `${template.templateId}${ID_SEPARATOR}${copy}`,
    serial: `#${String(((serialNo - 1) % run) + 1).padStart(3, '0')}/${run}`,
    // Carta presa ao clube não vira moeda.
    quickSellCoins: untradeable ? 0 : roundCoins(utMarketValue(template) * 0.35),
    ...(untradeable ? { untradeable } : {}),
  };
}

/** Reconstrói a carta pelo catálogo. É assim que o servidor ignora overall e atributos vindos do cliente. */
export function cardFromId(id: string): UtCard | null {
  const [templateId, copy, ...rest] = id.split(ID_SEPARATOR);
  const template = getUtTemplate(templateId);
  return template && copy && !rest.length ? createUtCard(template, 1, copy) : null;
}

// ─── Química ─────────────────────────────────────────────────────────────────

export const MAX_CHEMISTRY = 33;
const linkPoints = (count: number, max: number) => Math.min(max, Math.max(0, count - 1));

/**
 * Química do quinteto, 0..33. Cada carta vale até 6: até 3 por compatriotas (2, 3, 4+), até 2 por colegas de clube
 * (2, 3+) e 1 por cobrir a própria função. Função repetida é improviso: a carta mais fraca perde esse ponto e mais
 * um. As cinco funções cobertas somam 3 ao time. Ícone conta como compatriota de todos.
 */
export function computeUtChemistry(squad: UtCard[]): UtChemistry {
  const count = (same: (c: UtCard) => boolean) => squad.filter(same).length;
  const perPlayer: Record<string, number> = {};
  const attributeBoost: Record<string, number> = {};
  const breakdown = { nationalityLinks: 0, clubLinks: 0, positionPoints: 0, roleBonus: 0 };
  for (const card of squad) {
    const nation = linkPoints(count((c) => c.nationality === card.nationality || isIcon(c) || isIcon(card)), 3);
    // Agente livre não é clube.
    const club = card.realClubId === 'free-agent' ? 0 : linkPoints(count((c) => c.realClubId === card.realClubId), 2);
    const [owner] = squad.filter((c) => c.role === card.role).sort((a, b) => b.overall - a.overall || a.id.localeCompare(b.id));
    const points = clamp(nation + club + (owner === card ? 1 : -1), 0, 6);
    perPlayer[card.id] = points;
    breakdown.nationalityLinks += nation;
    breakdown.clubLinks += club;
    breakdown.positionPoints += points - nation - club;
  }
  if (squad.length === 5 && PLAYER_ROLES.every((r) => squad.some((c) => c.role === r))) breakdown.roleBonus = 3;
  const total = clamp(Object.values(perPlayer).reduce((s, v) => s + v, 0) + breakdown.roleBonus, 0, MAX_CHEMISTRY);
  for (const card of squad) {
    attributeBoost[card.id] = Math.round((perPlayer[card.id] * 0.5 + (total / MAX_CHEMISTRY) * 2) * 10) / 10;
  }
  return { total, perPlayer, breakdown, attributeBoost };
}

export const averageOverall = (cards: Pick<UtCard, 'overall'>[]) =>
  (cards.length ? Math.round((cards.reduce((s, c) => s + c.overall, 0) / cards.length) * 10) / 10 : 0);

/** Cinco cartas de jogadores diferentes. Devolve o problema, ou null. */
export function squadProblem(squad: UtCard[]): string | null {
  if (squad.length !== 5) return 'O elenco precisa de cinco cartas.';
  if (new Set(squad.map((c) => c.playerId)).size !== 5) return 'O mesmo jogador não pode entrar duas vezes.';
  return null;
}
