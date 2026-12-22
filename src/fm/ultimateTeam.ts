/**
 * Road to Major v2 — Ultimate Team v2 Engine (Principal Motor de Retenção e Monetização Limpa)
 *
 * - Base real: 80 elencos CS2 2026 (bo3-2026.json) + 95 elencos históricos (teams.json → Era Icons)
 * - Recalibração HLTV Dezembro 2026 (FURIA #1, MOUZ #2, Spirit #3, Vitality #4, NaVi #5; donk/ZywOo/m0NESY/KSCERATO/molodoy)
 * - Química real de CS2 (5 funções com penalidade sem IGL + região/idioma + clube/era + links visuais)
 * - Packs com Walkout Cinematográfico, 6 SBCs reais, Weekend League (15 jogos com matchmaking por OVR),
 *   Mercado de Transferências, Season Pass (Free + Premium) e Loja de Cosméticos (Arenas 3D, Walkout VFX, Camisas, Stickers).
 */
import bo3TeamsRaw from '../data/bo3-2026.json';
import bo3PhotosRaw from '../data/bo3-photos.json';
import { backupPhotoForNick } from '../data/media';
import histTeamsRaw from '../data/teams.json';
import { logoForTeam } from '../data/media';
import { macroRegionOf } from '../data/regions';
import { createDemoHighlightRound, type ArenaTheme } from './arena3d/mapLayouts3d';
import { createRng, hashSeed } from './rng';
import type { MapId, Region, RoundLog } from './types';

export type UTRarity =
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'live_form'
  | 'hltv_top20'
  | 'major_mvp'
  | 'era_icon';

export type UTRole = 'IGL' | 'AWP' | 'Entry' | 'Lurker' | 'Anchor';

export const UT_SLOTS: UTRole[] = ['IGL', 'AWP', 'Entry', 'Lurker', 'Anchor'];

export interface UTCard {
  id: string;
  nick: string;
  realName: string;
  country: string;
  region: Region;
  teamName: string;
  teamTag: string;
  teamLogo: string;
  era: string;
  role: UTRole;
  rarity: UTRarity;
  ovr: number;
  liveBoost: number;
  photoUrl: string | null;
  stats: {
    aim: number;
    impact: number;
    clutch: number;
    utility: number;
    awp: number;
    igl: number;
  };
  marketPrice: number;
  quickSellValue: number;
  tagline: string;
}

export interface UTChemLink {
  fromSlot: UTRole;
  toSlot: UTRole;
  strength: 'dead' | 'weak' | 'strong' | 'perfect';
  reason: string;
}

export interface UTChemistryResult {
  score: number;
  teamOvr: number;
  effectiveRating: number;
  hasNaturalIgl: boolean;
  iglPenaltyApplied: boolean;
  rolePoints: number;
  regionPoints: number;
  clubEraPoints: number;
  warnings: string[];
  links: UTChemLink[];
}

export interface UTPackDef {
  id: 'standard' | 'major_legends' | 'hltv_top20' | 'era_icons';
  name: string;
  subtitle: string;
  costCoins: number;
  cardCount: number;
  odds: Record<UTRarity, number>;
  guaranteedMinRarity: UTRarity;
  accent: string;
}

export interface WalkoutStep {
  step: number;
  label: string;
  value: string;
}

export interface UTPackOpenResult {
  pack: UTPackDef;
  cards: UTCard[];
  walkoutCard: UTCard;
  walkoutSteps: WalkoutStep[];
  duplicatesCount: number;
  state: UTState;
}

export interface UTSBCDef {
  id: string;
  title: string;
  description: string;
  minCards: number;
  minAvgOvr: number;
  minChemistry: number;
  requiredRegion?: Region;
  minRegionCount?: number;
  requireIgl?: boolean;
  requireDistinctRoles?: boolean;
  maxRarity?: UTRarity;
  minIconsOrHighGold?: number;
  rewardCoins: number;
  rewardXp: number;
  rewardPackId?: UTPackDef['id'];
  rewardCardId?: string;
  rewardLabel: string;
}

export interface UTSBCEval {
  valid: boolean;
  avgOvr: number;
  chemistry: number;
  checks: { label: string; ok: boolean }[];
}

export interface UTMarketListing {
  id: string;
  cardId: string;
  seller: string;
  buyNow: number;
  currentBid: number;
  bids: number;
  expiresInMin: number;
  isUserListing?: boolean;
}

export interface UTWeekendMatch {
  matchNumber: number;
  opponentName: string;
  opponentTag: string;
  opponentOvr: number;
  mapId: MapId;
  userScore: number;
  oppScore: number;
  won: boolean;
  mvpNick: string;
  coinsEarned: number;
  xpEarned: number;
  highlightRound: RoundLog;
}

export interface UTWeekendLeague {
  season: number;
  played: number;
  maxMatches: number;
  wins: number;
  losses: number;
  rankLabel: string;
  matches: UTWeekendMatch[];
  rewardClaimed: boolean;
}

export interface UTCosmeticItem {
  id: string;
  name: string;
  category: 'arena_3d' | 'walkout_vfx' | 'jersey' | 'sticker';
  description: string;
  priceCoins: number;
  priceBrl?: string;
  arenaTheme?: ArenaTheme;
  accent: string;
}

export interface UTSeasonLevel {
  level: number;
  xpRequired: number;
  freeReward: { label: string; coins?: number; packId?: UTPackDef['id'] };
  premiumReward: { label: string; coins?: number; packId?: UTPackDef['id']; cosmeticId?: string };
}

export interface CheckoutIntent {
  id: string;
  sku: 'season_pass_s1' | 'founder_pro_pass' | 'cosmetic_bundle';
  title: string;
  amountBrl: number;
  methods: ('pix' | 'stripe_card')[];
  status: 'ready_for_gateway';
  createdAt: string;
}

export interface UTState {
  clubName: string;
  clubTag: string;
  coins: number;
  xp: number;
  seasonLevel: number;
  premiumPassUnlocked: boolean;
  founderPassUnlocked: boolean;
  claimedFreeLevels: number[];
  claimedPremiumLevels: number[];
  ownedCardIds: string[];
  duplicateCardIds: string[];
  lineup: Record<UTRole, string | null>;
  completedSbcs: string[];
  weekendLeague: UTWeekendLeague;
  marketListings: UTMarketListing[];
  ownedCosmetics: string[];
  equippedArenaTheme: ArenaTheme;
  equippedWalkoutVfx: string;
  equippedJersey: string;
  rngSeed: number;
}

const UT_STORAGE_KEY = 'rtm-ut-v2-state';

// ───────────────────────── HLTV Dezembro 2026 Recalibração ─────────────────────────

const HLTV_2026_OVR_OVERRIDES: Record<string, { ovr: number; rarity: UTRarity; liveBoost?: number; tagline?: string }> = {
  donk: { ovr: 96, rarity: 'major_mvp', liveBoost: 2, tagline: '#1 HLTV 2026 · Rating 1.38' },
  zywoo: { ovr: 95, rarity: 'major_mvp', liveBoost: 1, tagline: 'A Lenda Francesa · 1.35 Rating' },
  m0nesy: { ovr: 93, rarity: 'hltv_top20', liveBoost: 2, tagline: 'Reflexo Sobrenatural · AWP' },
  kscerato: { ovr: 92, rarity: 'hltv_top20', liveBoost: 2, tagline: 'Pilar da FURIA #1 do Mundo' },
  molodoy: { ovr: 91, rarity: 'live_form', liveBoost: 3, tagline: 'Sensação 2026 · FURIA #1' },
  sh1ro: { ovr: 91, rarity: 'hltv_top20', liveBoost: 1, tagline: 'Clutch Machine da Spirit' },
  niko: { ovr: 91, rarity: 'hltv_top20', tagline: 'Rifler de Elite Mundial' },
  ropz: { ovr: 90, rarity: 'hltv_top20', liveBoost: 1, tagline: 'Lurker Cirúrgico · Vitality' },
  flamez: { ovr: 89, rarity: 'hltv_top20', tagline: 'Entry Explosivo' },
  torzsi: { ovr: 89, rarity: 'hltv_top20', liveBoost: 1, tagline: 'AWP da MOUZ #2 Mundial' },
  xertion: { ovr: 89, rarity: 'hltv_top20', tagline: 'Impacto Constante · MOUZ' },
  spinx: { ovr: 89, rarity: 'hltv_top20', tagline: 'Âncora Letal · MOUZ' },
  b1t: { ovr: 89, rarity: 'hltv_top20', tagline: 'Headshot Machine · NaVi' },
  w0nderful: { ovr: 88, rarity: 'hltv_top20', tagline: 'AWP de Playoffs · NaVi' },
  xantares: { ovr: 89, rarity: 'live_form', liveBoost: 2, tagline: 'Peek Impossível · Aurora' },
  fallen: { ovr: 87, rarity: 'major_mvp', liveBoost: 2, tagline: 'O Professor · Capitão #1 2026' },
  yuurih: { ovr: 88, rarity: 'live_form', liveBoost: 2, tagline: 'Motor da FURIA #1' },
  yekindar: { ovr: 87, rarity: 'live_form', liveBoost: 2, tagline: 'Espaço e Caos · FURIA' },
  latto: { ovr: 86, rarity: 'live_form', liveBoost: 2, tagline: 'Top 12 Rating 2026 · Legacy' },
  apex: { ovr: 86, rarity: 'gold', tagline: 'IGL Campeão · Vitality' },
  aleksib: { ovr: 86, rarity: 'gold', tagline: 'Mestre Tático · NaVi' },
  insani: { ovr: 86, rarity: 'live_form', liveBoost: 2, tagline: 'Estrela Brasileira · MIBR' },
};

const HISTORIC_ERA_ICONS: { teamId: string; nicks: string[]; eraLabel: string; boost: number }[] = [
  { teamId: 'sk2016', nicks: ['coldzera', 'FalleN', 'fer', 'fnx', 'TACO'], eraLabel: 'SK 2016 Era', boost: 5 },
  { teamId: 'astralis2018', nicks: ['dev1ce', 'gla1ve', 'dupreeh', 'Xyp9x', 'Magisk'], eraLabel: 'Astralis 2018', boost: 5 },
  { teamId: 'navi2021', nicks: ['s1mple', 'electronic', 'b1t', 'Boombl4', 'Perfecto'], eraLabel: 'NaVi 2021', boost: 5 },
  { teamId: 'fnatic2015', nicks: ['olofmeister', 'flusha', 'KRIMZ', 'JW'], eraLabel: 'fnatic 2015', boost: 4 },
  { teamId: 'nip2013', nicks: ['GeT_RiGhT', 'f0rest'], eraLabel: 'NiP 87-0', boost: 4 },
  { teamId: 'faze2022', nicks: ['karrigan', 'Twistzz', 'broky', 'rain'], eraLabel: 'FaZe 2022', boost: 4 },
];

function mapRoleToUT(rawRole: string, igl: number, awp: number): UTRole {
  const r = rawRole.toLowerCase();
  if (r.includes('igl') || igl >= 82) return 'IGL';
  if (r.includes('awp') || awp >= 85) return 'AWP';
  if (r.includes('entry')) return 'Entry';
  if (r.includes('lurk')) return 'Lurker';
  if (r.includes('support') || r.includes('anchor')) return 'Anchor';
  return 'Entry';
}

const SA_CC = new Set(['br', 'ar', 'uy', 'cl', 'pe', 'co', 'py', 've', 'ec', 'bo']);
const CIS_CC = new Set(['ru', 'kz', 'by', 'uz', 'kg', 'am', 'az', 'ge']);
const NA_CC = new Set(['us', 'ca', 'mx', 'gt']);
const ASIA_CC = new Set(['mn', 'cn', 'jp', 'kr', 'id', 'ph', 'au', 'nz', 'vn', 'th', 'my', 'sg', 'tw', 'hk', 'in', 'sa']);

function mapRegion(country: string): Region {
  const cc = country.toLowerCase();
  if (SA_CC.has(cc)) return 'SA';
  if (CIS_CC.has(cc)) return 'CIS';
  if (NA_CC.has(cc)) return 'NA';
  if (ASIA_CC.has(cc)) return 'ASIA';
  const m = macroRegionOf(cc);
  // Países sul-americanos já saíram em SA_CC: o resto das Américas joga na região norte.
  if (m === 'americas') return 'NA';
  if (m === 'cis') return 'CIS';
  if (m === 'asia' || m === 'oceania') return 'ASIA';
  return 'EU';
}

function rarityPrice(rarity: UTRarity, ovr: number): number {
  const base: Record<UTRarity, number> = {
    bronze: 450,
    silver: 1200,
    gold: 3500,
    live_form: 8200,
    hltv_top20: 15500,
    major_mvp: 26000,
    era_icon: 38000,
  };
  return Math.round(base[rarity] + Math.max(0, ovr - 70) * 420);
}

interface RawTeam {
  id: string;
  team: string;
  tag: string;
  era: string;
  country: string;
  logoUrl?: string;
  players: {
    id: string;
    nick: string;
    name: string;
    country: string;
    role: string;
    aim: number;
    consistency: number;
    clutch: number;
    awp: number;
    igl: number;
  }[];
}

let cachedCatalog: UTCard[] | null = null;
let cachedMap: Map<string, UTCard> | null = null;

export function getUTCardCatalog(): UTCard[] {
  if (cachedCatalog) return cachedCatalog;
  const photos2026 = bo3PhotosRaw as Record<string, string>;
  const cards: UTCard[] = [];
  const seenIds = new Set<string>();

  // 1) 80 Real 2026 Teams
  for (const team of bo3TeamsRaw as RawTeam[]) {
    const logo = team.logoUrl || logoForTeam(team as unknown as Parameters<typeof logoForTeam>[0]) || '/brand/rtm-v2-logo.jpg';
    for (const p of team.players) {
      const key = p.nick.toLowerCase();
      const override = HLTV_2026_OVR_OVERRIDES[key];
      const baseOvr = Math.round(
        p.aim * 0.42 + p.consistency * 0.25 + p.clutch * 0.15 + Math.max(p.awp, p.igl) * 0.18
      );
      const ovr = Math.min(97, Math.max(62, override?.ovr ?? baseOvr));
      const rarity: UTRarity =
        override?.rarity ??
        (ovr >= 88 ? 'hltv_top20' : ovr >= 80 ? 'gold' : ovr >= 73 ? 'silver' : 'bronze');
      const role = mapRoleToUT(p.role, p.igl, p.awp);
      const id = `ut26_${p.id}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const price = rarityPrice(rarity, ovr);
      cards.push({
        id,
        nick: p.nick,
        realName: p.name,
        country: p.country.toLowerCase(),
        region: mapRegion(p.country),
        teamName: team.team,
        teamTag: team.tag,
        teamLogo: logo,
        era: '2026',
        role,
        rarity,
        ovr,
        liveBoost: override?.liveBoost ?? 0,
        photoUrl: photos2026[p.id] ?? photos2026[key] ?? backupPhotoForNick(p.nick, 240) ?? null,
        stats: {
          aim: Math.min(99, Math.max(55, p.aim + (override ? 2 : 0))),
          impact: Math.min(99, Math.max(55, Math.round((p.aim + p.consistency) / 2))),
          clutch: Math.min(99, Math.max(52, p.clutch)),
          utility: Math.min(99, Math.max(54, Math.round((p.consistency + p.igl) / 2))),
          awp: Math.min(99, Math.max(45, p.awp)),
          igl: Math.min(99, Math.max(45, p.igl)),
        },
        marketPrice: price,
        quickSellValue: Math.round(price * 0.45),
        tagline: override?.tagline ?? `${team.team} · Temporada 2026`,
      });
    }
  }

  // 2) Era Icons from 95 Historical Teams
  const histTeams = histTeamsRaw as RawTeam[];
  for (const spec of HISTORIC_ERA_ICONS) {
    const team = histTeams.find((t) => t.id === spec.teamId);
    if (!team) continue;
    const logo = team.logoUrl || logoForTeam(team as unknown as Parameters<typeof logoForTeam>[0]) || '/brand/rtm-v2-logo.jpg';
    for (const p of team.players) {
      if (!spec.nicks.some((n) => n.toLowerCase() === p.nick.toLowerCase())) continue;
      const id = `ut_icon_${team.id}_${p.nick.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const baseOvr = Math.round(p.aim * 0.42 + p.consistency * 0.25 + p.clutch * 0.18 + Math.max(p.awp, p.igl) * 0.15);
      const ovr = Math.min(97, Math.max(89, baseOvr + spec.boost));
      const role = mapRoleToUT(p.role, p.igl, p.awp);
      const price = rarityPrice('era_icon', ovr);
      cards.push({
        id,
        nick: p.nick,
        realName: p.name,
        country: p.country.toLowerCase(),
        region: mapRegion(p.country),
        teamName: team.team,
        teamTag: team.tag,
        teamLogo: logo,
        era: spec.eraLabel,
        role,
        rarity: 'era_icon',
        ovr,
        liveBoost: 0,
        photoUrl: backupPhotoForNick(p.nick, 240) ?? photos2026[p.nick.toLowerCase()] ?? null,
        stats: {
          aim: Math.min(99, p.aim + 3),
          impact: Math.min(99, Math.round((p.aim + p.consistency) / 2) + 4),
          clutch: Math.min(99, p.clutch + 3),
          utility: Math.min(99, Math.round((p.consistency + p.igl) / 2) + 2),
          awp: Math.min(99, p.awp),
          igl: Math.min(99, p.igl),
        },
        marketPrice: price,
        quickSellValue: Math.round(price * 0.5),
        tagline: `ERA ICON · ${spec.eraLabel}`,
      });
    }
  }

  cachedCatalog = cards.sort((a, b) => b.ovr - a.ovr);
  cachedMap = new Map(cachedCatalog.map((c) => [c.id, c]));
  return cachedCatalog;
}

export function getUTCardById(id: string): UTCard | undefined {
  if (!cachedMap) getUTCardCatalog();
  return cachedMap?.get(id);
}

// ───────────────────────── Química Real de CS2 ─────────────────────────

export function calculateUTChemistry(lineup: Record<UTRole, string | null>): UTChemistryResult {
  const filled: { slot: UTRole; card: UTCard }[] = [];
  for (const slot of UT_SLOTS) {
    const cid = lineup[slot];
    if (cid) {
      const card = getUTCardById(cid);
      if (card) filled.push({ slot, card });
    }
  }

  if (filled.length === 0) {
    return {
      score: 0,
      teamOvr: 0,
      effectiveRating: 0,
      hasNaturalIgl: false,
      iglPenaltyApplied: false,
      rolePoints: 0,
      regionPoints: 0,
      clubEraPoints: 0,
      warnings: ['Adicione 5 jogadores ao quinteto titular para competir.'],
      links: [],
    };
  }

  const warnings: string[] = [];
  const hasNaturalIgl = filled.some((f) => f.card.role === 'IGL');
  const iglPenaltyApplied = filled.length >= 3 && !hasNaturalIgl;
  if (iglPenaltyApplied) {
    warnings.push('Sem IGL natural no quinteto: -18 de Química e -6 de Força Tática!');
  }
  if (filled.length < 5) {
    warnings.push(`Faltam ${5 - filled.length} titular(es) para completar o time.`);
  }

  // 1) Role synergy (up to 35 pts)
  let rolePoints = 0;
  for (const f of filled) {
    rolePoints += f.card.role === f.slot ? 7 : 3;
  }

  // 2) Region/Language synergy (up to 35 pts)
  const regionCounts = new Map<Region, number>();
  const countryCounts = new Map<string, number>();
  for (const f of filled) {
    regionCounts.set(f.card.region, (regionCounts.get(f.card.region) ?? 0) + 1);
    countryCounts.set(f.card.country, (countryCounts.get(f.card.country) ?? 0) + 1);
  }
  const maxRegion = Math.max(0, ...regionCounts.values());
  const maxCountry = Math.max(0, ...countryCounts.values());
  const regionPoints = Math.min(35, maxRegion * 6 + (maxCountry >= 3 ? 5 : 0));

  // 3) Club / Era Icon synergy (up to 30 pts)
  const clubCounts = new Map<string, number>();
  let iconsCount = 0;
  for (const f of filled) {
    const k = `${f.card.teamName}__${f.card.era}`;
    clubCounts.set(k, (clubCounts.get(k) ?? 0) + 1);
    if (f.card.rarity === 'era_icon') iconsCount++;
  }
  const maxClub = Math.max(0, ...clubCounts.values());
  const clubEraPoints = Math.min(30, Math.max(0, maxClub - 1) * 10 + iconsCount * 7);

  let score = Math.min(100, rolePoints + regionPoints + clubEraPoints);
  if (iglPenaltyApplied) score = Math.max(0, score - 18);

  const teamOvr = Math.round(filled.reduce((s, f) => s + f.card.ovr + f.card.liveBoost, 0) / filled.length);
  const effectiveRating = Math.max(
    40,
    Math.round(teamOvr + (score - 60) * 0.14 - (iglPenaltyApplied ? 6 : 0))
  );

  // Links between adjacent slots (IGL-AWP, AWP-Entry, Entry-Lurker, Lurker-Anchor, Anchor-IGL)
  const pairs: [UTRole, UTRole][] = [
    ['IGL', 'AWP'],
    ['AWP', 'Entry'],
    ['Entry', 'Lurker'],
    ['Lurker', 'Anchor'],
    ['Anchor', 'IGL'],
  ];
  const links: UTChemLink[] = pairs.map(([a, b]) => {
    const ca = lineup[a] ? getUTCardById(lineup[a]!) : undefined;
    const cb = lineup[b] ? getUTCardById(lineup[b]!) : undefined;
    if (!ca || !cb) return { fromSlot: a, toSlot: b, strength: 'dead', reason: 'Slot vazio' };
    if (ca.teamName === cb.teamName && ca.era === cb.era) {
      return { fromSlot: a, toSlot: b, strength: 'perfect', reason: `Mesmo elenco (${ca.teamTag} ${ca.era})` };
    }
    if (ca.rarity === 'era_icon' || cb.rarity === 'era_icon') {
      return { fromSlot: a, toSlot: b, strength: 'strong', reason: 'Sinergia Era Icon' };
    }
    if (ca.country === cb.country) {
      return { fromSlot: a, toSlot: b, strength: 'strong', reason: 'Mesmo idioma/país' };
    }
    if (ca.region === cb.region) {
      return { fromSlot: a, toSlot: b, strength: 'weak', reason: `Mesma região (${ca.region})` };
    }
    return { fromSlot: a, toSlot: b, strength: 'dead', reason: 'Sem vínculo direto' };
  });

  return {
    score,
    teamOvr,
    effectiveRating,
    hasNaturalIgl,
    iglPenaltyApplied,
    rolePoints,
    regionPoints,
    clubEraPoints,
    warnings,
    links,
  };
}

// ───────────────────────── Packs & Walkout Cinematográfico ─────────────────────────

export const PACK_CATALOG: UTPackDef[] = [
  {
    id: 'standard',
    name: 'Pack Standard CS2',
    subtitle: '5 cartas · Chance de Ouro e Live Form',
    costCoins: 1500,
    cardCount: 5,
    odds: { bronze: 35, silver: 40, gold: 18, live_form: 5, hltv_top20: 1.5, major_mvp: 0.4, era_icon: 0.1 },
    guaranteedMinRarity: 'silver',
    accent: '#94A3B8',
  },
  {
    id: 'major_legends',
    name: 'Pack Major Legends',
    subtitle: '5 cartas · 1 Ouro 82+ ou Live Form garantido',
    costCoins: 6500,
    cardCount: 5,
    odds: { bronze: 0, silver: 25, gold: 44, live_form: 17, hltv_top20: 9, major_mvp: 3, era_icon: 2 },
    guaranteedMinRarity: 'gold',
    accent: '#F59E0B',
  },
  {
    id: 'hltv_top20',
    name: 'Pack HLTV Top 20 (2026)',
    subtitle: '5 cartas · Estrela HLTV Top 20 ou Live Form garantida',
    costCoins: 14000,
    cardCount: 5,
    odds: { bronze: 0, silver: 0, gold: 32, live_form: 24, hltv_top20: 28, major_mvp: 10, era_icon: 6 },
    guaranteedMinRarity: 'live_form',
    accent: '#38BDF8',
  },
  {
    id: 'era_icons',
    name: 'Pack Era Icons (2016–2026)',
    subtitle: '5 cartas · Alta chance de Lenda Histórica SK/Astralis/NaVi',
    costCoins: 22000,
    cardCount: 5,
    odds: { bronze: 0, silver: 0, gold: 18, live_form: 18, hltv_top20: 24, major_mvp: 14, era_icon: 26 },
    guaranteedMinRarity: 'hltv_top20',
    accent: '#C8FF2E',
  },
];

const RARITY_ORDER: UTRarity[] = ['bronze', 'silver', 'gold', 'live_form', 'hltv_top20', 'major_mvp', 'era_icon'];

export const RARITY_LABELS: Record<UTRarity, string> = {
  bronze: 'Bronze',
  silver: 'Prata',
  gold: 'Ouro',
  live_form: 'Live Form',
  hltv_top20: 'HLTV Top 20',
  major_mvp: 'Major MVP',
  era_icon: 'Era Icon',
};

function pickRarity(odds: Record<UTRarity, number>, roll: number): UTRarity {
  let acc = 0;
  for (const r of RARITY_ORDER) {
    acc += odds[r];
    if (roll <= acc) return r;
  }
  return 'gold';
}

export function openUTPack(state: UTState, packId: UTPackDef['id'], freeGrant = false): UTPackOpenResult | null {
  const pack = PACK_CATALOG.find((p) => p.id === packId);
  if (!pack) return null;
  if (!freeGrant && state.coins < pack.costCoins) return null;

  const catalog = getUTCardCatalog();
  const rng = createRng(state.rngSeed + state.ownedCardIds.length * 131 + pack.costCoins);
  const pulled: UTCard[] = [];

  for (let i = 0; i < pack.cardCount; i++) {
    let targetRarity = pickRarity(pack.odds, rng.next() * 100);
    if (i === 0 && RARITY_ORDER.indexOf(targetRarity) < RARITY_ORDER.indexOf(pack.guaranteedMinRarity)) {
      targetRarity = pack.guaranteedMinRarity;
    }
    let pool = catalog.filter((c) => c.rarity === targetRarity);
    if (pool.length === 0) pool = catalog;
    const chosen = pool[Math.floor(rng.next() * pool.length)]!;
    pulled.push(chosen);
  }

  const walkoutCard = [...pulled].sort((a, b) => {
    const rd = RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity);
    return rd !== 0 ? rd : b.ovr - a.ovr;
  })[0]!;

  const walkoutSteps: WalkoutStep[] = [
    { step: 1, label: 'RARIDADE', value: RARITY_LABELS[walkoutCard.rarity].toUpperCase() },
    { step: 2, label: 'REGIÃO / BANDEIRA', value: `${walkoutCard.country.toUpperCase()} · ${walkoutCard.region}` },
    { step: 3, label: 'FUNÇÃO TÁTICA', value: walkoutCard.role },
    { step: 4, label: 'OVERALL 2026', value: String(walkoutCard.ovr + walkoutCard.liveBoost) },
    { step: 5, label: 'ELENCO / ERA', value: `${walkoutCard.teamName} (${walkoutCard.era})` },
    { step: 6, label: 'WALKOUT', value: walkoutCard.nick },
  ];

  const owned = new Set(state.ownedCardIds);
  const nextOwned = [...state.ownedCardIds];
  const nextDupes = [...state.duplicateCardIds];
  let duplicatesCount = 0;
  for (const c of pulled) {
    if (owned.has(c.id)) {
      nextDupes.push(c.id);
      duplicatesCount++;
    } else {
      owned.add(c.id);
      nextOwned.push(c.id);
    }
  }

  const nextXp = state.xp + 120;
  const nextState: UTState = {
    ...state,
    coins: freeGrant ? state.coins : state.coins - pack.costCoins,
    xp: nextXp,
    seasonLevel: computeSeasonLevel(nextXp),
    ownedCardIds: nextOwned,
    duplicateCardIds: nextDupes,
    rngSeed: (state.rngSeed + 7919) >>> 0,
  };

  return { pack, cards: pulled, walkoutCard, walkoutSteps, duplicatesCount, state: nextState };
}

// ───────────────────────── SBCs (Squad Building Challenges) ─────────────────────────

export const SBC_CATALOG: UTSBCDef[] = [
  {
    id: 'sbc_sa_core',
    title: 'Core Sul-Americano',
    description: 'Monte um quinteto 100% Sul-Americano com química competitiva.',
    minCards: 5,
    minAvgOvr: 72,
    minChemistry: 75,
    requiredRegion: 'SA',
    minRegionCount: 5,
    rewardCoins: 4000,
    rewardXp: 300,
    rewardPackId: 'major_legends',
    rewardLabel: 'Pack Major Legends + 4.000 Coins',
  },
  {
    id: 'sbc_eu_tactical',
    title: 'Escola Tática Europeia',
    description: '5 jogadores europeus com IGL natural e OVR médio 78+.',
    minCards: 5,
    minAvgOvr: 78,
    minChemistry: 70,
    requiredRegion: 'EU',
    minRegionCount: 5,
    requireIgl: true,
    rewardCoins: 3000,
    rewardXp: 400,
    rewardPackId: 'hltv_top20',
    rewardLabel: 'Pack HLTV Top 20 + 3.000 Coins',
  },
  {
    id: 'sbc_cis_wall',
    title: 'Muralha CIS',
    description: 'Pelo menos 3 jogadores CIS com química 70+.',
    minCards: 5,
    minAvgOvr: 75,
    minChemistry: 70,
    requiredRegion: 'CIS',
    minRegionCount: 3,
    rewardCoins: 5500,
    rewardXp: 350,
    rewardPackId: 'major_legends',
    rewardLabel: '5.500 Coins + Pack Major Legends',
  },
  {
    id: 'sbc_coldzera_icon',
    title: 'Lendas de 2016–2021 (coldzera Icon)',
    description: 'Entregue um elenco OVR 82+ com pelo menos 2 cartas Ouro 84+ ou Era Icon.',
    minCards: 5,
    minAvgOvr: 82,
    minChemistry: 70,
    minIconsOrHighGold: 2,
    rewardCoins: 5000,
    rewardXp: 650,
    rewardCardId: 'ut_icon_sk2016_coldzera',
    rewardLabel: 'Era Icon coldzera 2016 (95 OVR) + 5.000 Coins',
  },
  {
    id: 'sbc_budget_scouts',
    title: 'Caça-Talentos Econômico',
    description: '5 cartas Bronze/Prata com química 60+ para transformar sobras em caixa.',
    minCards: 5,
    minAvgOvr: 64,
    minChemistry: 60,
    maxRarity: 'silver',
    rewardCoins: 3500,
    rewardXp: 200,
    rewardPackId: 'standard',
    rewardLabel: '3.500 Coins + Pack Standard',
  },
  {
    id: 'sbc_major_squad',
    title: 'Esquadrão de Major',
    description: '5 funções distintas (IGL/AWP/Entry/Lurker/Anchor), OVR 83+ e Química 80+.',
    minCards: 5,
    minAvgOvr: 83,
    minChemistry: 80,
    requireIgl: true,
    requireDistinctRoles: true,
    rewardCoins: 10000,
    rewardXp: 800,
    rewardPackId: 'era_icons',
    rewardLabel: 'Pack Era Icons + 10.000 Coins',
  },
];

export function evaluateSBC(sbc: UTSBCDef, cardIds: string[]): UTSBCEval {
  const cards = cardIds.map((id) => getUTCardById(id)).filter((c): c is UTCard => Boolean(c));
  const lineup: Record<UTRole, string | null> = { IGL: null, AWP: null, Entry: null, Lurker: null, Anchor: null };
  const remaining: UTCard[] = [];
  for (const c of cards.slice(0, 5)) {
    if (!lineup[c.role]) lineup[c.role] = c.id;
    else remaining.push(c);
  }
  for (const c of remaining) {
    const emptySlot = UT_SLOTS.find((s) => !lineup[s]);
    if (emptySlot) lineup[emptySlot] = c.id;
  }
  const chem = calculateUTChemistry(lineup);
  const avgOvr = cards.length ? Math.round(cards.reduce((s, c) => s + c.ovr, 0) / cards.length) : 0;

  const checks: { label: string; ok: boolean }[] = [
    { label: `${sbc.minCards} cartas selecionadas (${cards.length}/${sbc.minCards})`, ok: cards.length === sbc.minCards },
    { label: `OVR médio ≥ ${sbc.minAvgOvr} (atual: ${avgOvr})`, ok: avgOvr >= sbc.minAvgOvr },
    { label: `Química ≥ ${sbc.minChemistry} (atual: ${chem.score})`, ok: chem.score >= sbc.minChemistry },
  ];

  if (sbc.requiredRegion && sbc.minRegionCount) {
    const count = cards.filter((c) => c.region === sbc.requiredRegion).length;
    checks.push({
      label: `Mín. ${sbc.minRegionCount} jogadores ${sbc.requiredRegion} (${count}/${sbc.minRegionCount})`,
      ok: count >= sbc.minRegionCount,
    });
  }
  if (sbc.requireIgl) {
    checks.push({ label: 'Pelo menos 1 IGL natural', ok: cards.some((c) => c.role === 'IGL') });
  }
  if (sbc.requireDistinctRoles) {
    const roles = new Set(cards.map((c) => c.role));
    checks.push({ label: '5 funções distintas', ok: roles.size === 5 });
  }
  if (sbc.maxRarity) {
    const maxIdx = RARITY_ORDER.indexOf(sbc.maxRarity);
    checks.push({
      label: `Raridade máxima ${RARITY_LABELS[sbc.maxRarity]}`,
      ok: cards.every((c) => RARITY_ORDER.indexOf(c.rarity) <= maxIdx),
    });
  }
  if (sbc.minIconsOrHighGold) {
    const cnt = cards.filter((c) => c.rarity === 'era_icon' || c.ovr >= 84).length;
    checks.push({
      label: `Mín. ${sbc.minIconsOrHighGold} cartas 84+ ou Era Icon (${cnt}/${sbc.minIconsOrHighGold})`,
      ok: cnt >= sbc.minIconsOrHighGold,
    });
  }

  return { valid: checks.every((c) => c.ok), avgOvr, chemistry: chem.score, checks };
}

export function submitSBC(
  state: UTState,
  sbcId: string,
  cardIds: string[]
): { state: UTState; rewardCard?: UTCard; packResult?: UTPackOpenResult } | null {
  const sbc = SBC_CATALOG.find((s) => s.id === sbcId);
  if (!sbc || state.completedSbcs.includes(sbcId)) return null;
  const ev = evaluateSBC(sbc, cardIds);
  if (!ev.valid) return null;

  const removeSet = new Set(cardIds);
  const nextOwned = state.ownedCardIds.filter((id) => !removeSet.has(id));
  const nextLineup = { ...state.lineup };
  for (const slot of UT_SLOTS) {
    if (nextLineup[slot] && removeSet.has(nextLineup[slot]!)) nextLineup[slot] = null;
  }

  let rewardCard: UTCard | undefined;
  if (sbc.rewardCardId) {
    rewardCard = getUTCardById(sbc.rewardCardId);
    if (rewardCard && !nextOwned.includes(rewardCard.id)) nextOwned.push(rewardCard.id);
  }

  const nextXp = state.xp + sbc.rewardXp;
  let nextState: UTState = {
    ...state,
    coins: state.coins + sbc.rewardCoins,
    xp: nextXp,
    seasonLevel: computeSeasonLevel(nextXp),
    ownedCardIds: nextOwned,
    lineup: nextLineup,
    completedSbcs: [...state.completedSbcs, sbcId],
  };

  let packResult: UTPackOpenResult | undefined;
  if (sbc.rewardPackId) {
    const opened = openUTPack(nextState, sbc.rewardPackId, true);
    if (opened) {
      packResult = opened;
      nextState = opened.state;
    }
  }

  return { state: nextState, rewardCard, packResult };
}

// ───────────────────────── Weekend League / Major Champions (15 Jogos) ─────────────────────────

const WL_OPPONENTS = [
  { name: 'Imperial Esports', tag: 'IMP' },
  { name: 'paiN Gaming', tag: 'PAIN' },
  { name: 'Legacy CS2', tag: 'LGC' },
  { name: 'The MongolZ', tag: 'MGLZ' },
  { name: 'G2 Esports', tag: 'G2' },
  { name: 'Natus Vincere', tag: 'NAVI' },
  { name: 'Team Vitality', tag: 'VIT' },
  { name: 'Team Spirit', tag: 'SPR' },
  { name: 'MOUZ', tag: 'MOUZ' },
  { name: 'FURIA #1', tag: 'FUR' },
];

const WL_MAPS: MapId[] = ['mirage', 'dust2', 'inferno', 'nuke', 'ancient', 'anubis', 'train'];

export function weekendRankForWins(wins: number): { label: string; coins: number; packId?: UTPackDef['id'] } {
  if (wins >= 13) return { label: 'Rank I · Major Champion', coins: 24000, packId: 'era_icons' };
  if (wins >= 10) return { label: 'Rank II · Legends', coins: 15000, packId: 'hltv_top20' };
  if (wins >= 7) return { label: 'Rank III · Contenders', coins: 9000, packId: 'major_legends' };
  if (wins >= 4) return { label: 'Rank IV · Challengers', coins: 5000, packId: 'major_legends' };
  return { label: 'Rank V · Open Qualifier', coins: 2500, packId: 'standard' };
}

export function playWeekendLeagueMatch(state: UTState): { state: UTState; match: UTWeekendMatch } | null {
  const wl = state.weekendLeague;
  if (wl.played >= wl.maxMatches) return null;
  const chem = calculateUTChemistry(state.lineup);
  if (chem.teamOvr === 0) return null;

  const rng = createRng(state.rngSeed + wl.played * 997 + 17);
  // Fair OVR-band matchmaking (anti-P2W: opponents scale tightly around user OVR)
  const opp = WL_OPPONENTS[Math.floor(rng.next() * WL_OPPONENTS.length)]!;
  const oppOvr = Math.max(66, Math.min(95, chem.teamOvr + Math.floor(rng.next() * 7) - 3));
  const mapId = WL_MAPS[Math.floor(rng.next() * WL_MAPS.length)]!;

  const winProb = Math.max(0.18, Math.min(0.84, 0.5 + (chem.effectiveRating - oppOvr) * 0.032));
  const won = rng.next() < winProb;
  const loserRounds = Math.min(11, Math.max(4, Math.floor(rng.next() * 11) + 2));
  const userScore = won ? 13 : loserRounds;
  const oppScore = won ? loserRounds : 13;

  const starters = UT_SLOTS.map((s) => (state.lineup[s] ? getUTCardById(state.lineup[s]!) : null)).filter(
    (c): c is UTCard => Boolean(c)
  );
  const mvp = [...starters].sort((a, b) => b.ovr - a.ovr)[0]?.nick ?? 'Capitão';
  const coinsEarned = won ? 1650 : 650;
  const xpEarned = won ? 220 : 100;
  const highlightRound = createDemoHighlightRound(mapId, rng.next() < 0.5 ? 'A' : 'B');

  const match: UTWeekendMatch = {
    matchNumber: wl.played + 1,
    opponentName: opp.name,
    opponentTag: opp.tag,
    opponentOvr: oppOvr,
    mapId,
    userScore,
    oppScore,
    won,
    mvpNick: mvp,
    coinsEarned,
    xpEarned,
    highlightRound,
  };

  const nextWins = wl.wins + (won ? 1 : 0);
  const nextPlayed = wl.played + 1;
  const nextXp = state.xp + xpEarned;

  const nextState: UTState = {
    ...state,
    coins: state.coins + coinsEarned,
    xp: nextXp,
    seasonLevel: computeSeasonLevel(nextXp),
    rngSeed: (state.rngSeed + 4129) >>> 0,
    weekendLeague: {
      ...wl,
      played: nextPlayed,
      wins: nextWins,
      losses: wl.losses + (won ? 0 : 1),
      rankLabel: weekendRankForWins(nextWins).label,
      matches: [match, ...wl.matches],
    },
  };

  return { state: nextState, match };
}

export function claimWeekendLeagueReward(state: UTState): { state: UTState; packResult?: UTPackOpenResult } | null {
  const wl = state.weekendLeague;
  if (wl.played < wl.maxMatches || wl.rewardClaimed) return null;
  const reward = weekendRankForWins(wl.wins);
  let nextState: UTState = {
    ...state,
    coins: state.coins + reward.coins,
    weekendLeague: { ...wl, rewardClaimed: true },
  };
  let packResult: UTPackOpenResult | undefined;
  if (reward.packId) {
    const opened = openUTPack(nextState, reward.packId, true);
    if (opened) {
      packResult = opened;
      nextState = opened.state;
    }
  }
  return { state: nextState, packResult };
}

export function resetWeekendLeague(state: UTState): UTState {
  return {
    ...state,
    weekendLeague: {
      season: state.weekendLeague.season + 1,
      played: 0,
      maxMatches: 15,
      wins: 0,
      losses: 0,
      rankLabel: 'Rank V · Open Qualifier',
      matches: [],
      rewardClaimed: false,
    },
  };
}

// ───────────────────────── Mercado de Transferências ─────────────────────────

const MARKET_SELLERS = ['HLTV_Trader', 'MajorFlip_BR', 'KatowiceVault', 'Dust2Broker', 'VRS_Scouts', 'AstralisFan99'];

export function refreshMarketListings(seed: number, count = 24): UTMarketListing[] {
  const catalog = getUTCardCatalog();
  const rng = createRng(seed);
  const picked = new Set<string>();
  const out: UTMarketListing[] = [];
  let guard = 0;
  while (out.length < count && guard < 200) {
    guard++;
    const card = catalog[Math.floor(rng.next() * Math.min(catalog.length, 220))]!;
    if (picked.has(card.id)) continue;
    picked.add(card.id);
    const variance = 0.88 + rng.next() * 0.24;
    const buyNow = Math.round((card.marketPrice * variance) / 50) * 50;
    const currentBid = Math.round((buyNow * 0.78) / 50) * 50;
    out.push({
      id: `mkt_${card.id}_${out.length}`,
      cardId: card.id,
      seller: MARKET_SELLERS[Math.floor(rng.next() * MARKET_SELLERS.length)]!,
      buyNow,
      currentBid,
      bids: Math.floor(rng.next() * 5),
      expiresInMin: 5 + Math.floor(rng.next() * 55),
    });
  }
  return out;
}

export function buyMarketListing(state: UTState, listingId: string): UTState | null {
  const listing = state.marketListings.find((l) => l.id === listingId);
  if (!listing || state.coins < listing.buyNow) return null;
  const alreadyOwned = state.ownedCardIds.includes(listing.cardId);
  return {
    ...state,
    coins: state.coins - listing.buyNow,
    ownedCardIds: alreadyOwned ? state.ownedCardIds : [...state.ownedCardIds, listing.cardId],
    duplicateCardIds: alreadyOwned ? [...state.duplicateCardIds, listing.cardId] : state.duplicateCardIds,
    marketListings: state.marketListings.filter((l) => l.id !== listingId),
  };
}

export function placeBid(state: UTState, listingId: string): UTState | null {
  const listing = state.marketListings.find((l) => l.id === listingId);
  if (!listing) return null;
  const nextBid = Math.min(listing.buyNow, listing.currentBid + Math.max(200, Math.round(listing.buyNow * 0.08)));
  if (state.coins < nextBid) return null;
  if (nextBid >= listing.buyNow) return buyMarketListing(state, listingId);
  return {
    ...state,
    marketListings: state.marketListings.map((l) =>
      l.id === listingId ? { ...l, currentBid: nextBid, bids: l.bids + 1 } : l
    ),
  };
}

export function quickSellCard(state: UTState, cardId: string, fromDuplicatesOnly = false): UTState | null {
  const card = getUTCardById(cardId);
  if (!card) return null;
  const dupIdx = state.duplicateCardIds.indexOf(cardId);
  if (dupIdx !== -1) {
    const nextDupes = [...state.duplicateCardIds];
    nextDupes.splice(dupIdx, 1);
    return { ...state, coins: state.coins + card.quickSellValue, duplicateCardIds: nextDupes };
  }
  if (fromDuplicatesOnly) return null;
  if (!state.ownedCardIds.includes(cardId)) return null;
  const nextLineup = { ...state.lineup };
  for (const s of UT_SLOTS) if (nextLineup[s] === cardId) nextLineup[s] = null;
  return {
    ...state,
    coins: state.coins + card.quickSellValue,
    ownedCardIds: state.ownedCardIds.filter((id) => id !== cardId),
    lineup: nextLineup,
  };
}

export function listCardOnMarket(state: UTState, cardId: string, askPrice: number): UTState | null {
  const card = getUTCardById(cardId);
  if (!card || askPrice < 200) return null;
  const next = quickSellCard(state, cardId, false);
  if (!next) return null;
  // Immediate simulated market buyer at 85% of ask if fair, otherwise listed
  const instantSale = askPrice <= card.marketPrice * 1.15;
  if (instantSale) {
    const fee = Math.round(askPrice * 0.05);
    return { ...next, coins: next.coins - card.quickSellValue + (askPrice - fee) };
  }
  return {
    ...next,
    coins: next.coins - card.quickSellValue,
    marketListings: [
      {
        id: `user_${cardId}_${Date.now()}`,
        cardId,
        seller: state.clubName,
        buyNow: askPrice,
        currentBid: Math.round(askPrice * 0.8),
        bids: 0,
        expiresInMin: 60,
        isUserListing: true,
      },
      ...next.marketListings,
    ],
  };
}

// ───────────────────────── Monetização Limpa: Season Pass + Cosméticos ─────────────────────────

export const COSMETIC_SHOP: UTCosmeticItem[] = [
  {
    id: 'arena_rio_gold',
    name: 'Arena 3D · Rio Gold Major',
    category: 'arena_3d',
    description: 'Iluminação dourada de arena lotada para todos os replays 3D.',
    priceCoins: 4500,
    priceBrl: 'R$ 9,90',
    arenaTheme: 'rio_gold',
    accent: '#FBBF24',
  },
  {
    id: 'arena_katowice_ice',
    name: 'Arena 3D · Katowice Ice',
    category: 'arena_3d',
    description: 'Palco glacial de playoffs na Spodek Arena no Viewer 3D.',
    priceCoins: 4500,
    priceBrl: 'R$ 9,90',
    arenaTheme: 'katowice_ice',
    accent: '#38BDF8',
  },
  {
    id: 'arena_obsidian',
    name: 'Arena 3D · Obsidian Tactical',
    category: 'arena_3d',
    description: 'Estética neon verde-lima oficial do Road to Major v2.',
    priceCoins: 6000,
    priceBrl: 'R$ 12,90',
    arenaTheme: 'major_obsidian',
    accent: '#C8FF2E',
  },
  {
    id: 'vfx_gold_flare',
    name: 'Walkout VFX · Gold Flare',
    category: 'walkout_vfx',
    description: 'Explosão de partículas douradas na revelação de cartas 86+.',
    priceCoins: 3500,
    accent: '#F59E0B',
  },
  {
    id: 'jersey_stealth',
    name: 'Uniforme · Carbon Stealth 2026',
    category: 'jersey',
    description: 'Camisa oficial da organização em carbono com acabamento dourado.',
    priceCoins: 2500,
    accent: '#E2E8F0',
  },
  {
    id: 'sticker_founder',
    name: 'Sticker Holo · Major Founder',
    category: 'sticker',
    description: 'Selo holográfico exibido nos seus cards virais HLTV.',
    priceCoins: 2000,
    accent: '#C8FF2E',
  },
];

export const SEASON_PASS_LEVELS: UTSeasonLevel[] = [
  { level: 1, xpRequired: 0, freeReward: { label: '2.000 Coins', coins: 2000 }, premiumReward: { label: 'Pack Standard', packId: 'standard' } },
  { level: 2, xpRequired: 250, freeReward: { label: 'Pack Standard', packId: 'standard' }, premiumReward: { label: '3.500 Coins', coins: 3500 } },
  { level: 3, xpRequired: 550, freeReward: { label: '2.500 Coins', coins: 2500 }, premiumReward: { label: 'Arena 3D · Katowice Ice', cosmeticId: 'arena_katowice_ice' } },
  { level: 4, xpRequired: 900, freeReward: { label: '3.000 Coins', coins: 3000 }, premiumReward: { label: 'Pack Major Legends', packId: 'major_legends' } },
  { level: 5, xpRequired: 1300, freeReward: { label: 'Pack Major Legends', packId: 'major_legends' }, premiumReward: { label: 'Walkout VFX · Gold Flare', cosmeticId: 'vfx_gold_flare' } },
  { level: 6, xpRequired: 1750, freeReward: { label: '4.000 Coins', coins: 4000 }, premiumReward: { label: '6.000 Coins', coins: 6000 } },
  { level: 7, xpRequired: 2250, freeReward: { label: '5.000 Coins', coins: 5000 }, premiumReward: { label: 'Arena 3D · Rio Gold', cosmeticId: 'arena_rio_gold' } },
  { level: 8, xpRequired: 2800, freeReward: { label: 'Pack Major Legends', packId: 'major_legends' }, premiumReward: { label: 'Pack HLTV Top 20', packId: 'hltv_top20' } },
  { level: 9, xpRequired: 3400, freeReward: { label: '7.500 Coins', coins: 7500 }, premiumReward: { label: 'Arena 3D · Obsidian Tactical', cosmeticId: 'arena_obsidian' } },
  { level: 10, xpRequired: 4100, freeReward: { label: 'Pack HLTV Top 20', packId: 'hltv_top20' }, premiumReward: { label: 'Pack Era Icons (2016–2026)', packId: 'era_icons' } },
];

export function computeSeasonLevel(xp: number): number {
  let lvl = 1;
  for (const s of SEASON_PASS_LEVELS) {
    if (xp >= s.xpRequired) lvl = s.level;
  }
  return lvl;
}

export function claimSeasonReward(
  state: UTState,
  level: number,
  track: 'free' | 'premium'
): { state: UTState; packResult?: UTPackOpenResult } | null {
  const def = SEASON_PASS_LEVELS.find((l) => l.level === level);
  if (!def || state.seasonLevel < level) return null;
  if (track === 'premium' && !state.premiumPassUnlocked) return null;
  if (track === 'free' && state.claimedFreeLevels.includes(level)) return null;
  if (track === 'premium' && state.claimedPremiumLevels.includes(level)) return null;

  const reward = track === 'free' ? def.freeReward : def.premiumReward;
  const cosmeticId = track === 'premium' ? def.premiumReward.cosmeticId : undefined;
  let nextState: UTState = {
    ...state,
    coins: state.coins + (reward.coins ?? 0),
    claimedFreeLevels: track === 'free' ? [...state.claimedFreeLevels, level] : state.claimedFreeLevels,
    claimedPremiumLevels: track === 'premium' ? [...state.claimedPremiumLevels, level] : state.claimedPremiumLevels,
    ownedCosmetics:
      cosmeticId && !state.ownedCosmetics.includes(cosmeticId)
        ? [...state.ownedCosmetics, cosmeticId]
        : state.ownedCosmetics,
  };

  let packResult: UTPackOpenResult | undefined;
  if (reward.packId) {
    const opened = openUTPack(nextState, reward.packId, true);
    if (opened) {
      packResult = opened;
      nextState = opened.state;
    }
  }
  return { state: nextState, packResult };
}

export function buyCosmetic(state: UTState, cosmeticId: string): UTState | null {
  const item = COSMETIC_SHOP.find((c) => c.id === cosmeticId);
  if (!item || state.ownedCosmetics.includes(cosmeticId) || state.coins < item.priceCoins) return null;
  return {
    ...state,
    coins: state.coins - item.priceCoins,
    ownedCosmetics: [...state.ownedCosmetics, cosmeticId],
    equippedArenaTheme: item.arenaTheme ?? state.equippedArenaTheme,
  };
}

export function equipCosmetic(state: UTState, cosmeticId: string): UTState {
  const item = COSMETIC_SHOP.find((c) => c.id === cosmeticId);
  if (!item || !state.ownedCosmetics.includes(cosmeticId)) return state;
  if (item.arenaTheme) return { ...state, equippedArenaTheme: item.arenaTheme };
  if (item.category === 'walkout_vfx') return { ...state, equippedWalkoutVfx: item.id };
  if (item.category === 'jersey') return { ...state, equippedJersey: item.id };
  return state;
}

export function createCheckoutIntent(sku: CheckoutIntent['sku']): CheckoutIntent {
  const map: Record<CheckoutIntent['sku'], { title: string; amountBrl: number }> = {
    season_pass_s1: { title: 'Season Pass T1 · Road to Major 2026', amountBrl: 19.9 },
    founder_pro_pass: { title: 'Founder / Pro Pass Vitalício', amountBrl: 79.9 },
    cosmetic_bundle: { title: 'Pacote Cosmético Arenas 3D', amountBrl: 24.9 },
  };
  return {
    id: `chk_${sku}_${Date.now()}`,
    sku,
    title: map[sku].title,
    amountBrl: map[sku].amountBrl,
    methods: ['pix', 'stripe_card'],
    status: 'ready_for_gateway',
    createdAt: new Date().toISOString(),
  };
}

export function assignCardToSlot(state: UTState, slot: UTRole, cardId: string | null): UTState {
  const nextLineup = { ...state.lineup };
  if (cardId) {
    for (const s of UT_SLOTS) {
      if (nextLineup[s] === cardId) nextLineup[s] = null;
    }
  }
  nextLineup[slot] = cardId;
  return { ...state, lineup: nextLineup };
}

// ───────────────────────── Estado Inicial & Persistência ─────────────────────────

export function createInitialUTState(clubName = 'PRECEPTOR Five', clubTag = 'PRC', seed = 20261221): UTState {
  const catalog = getUTCardCatalog();
  const pickByRole = (role: UTRole, minOvr: number, maxOvr: number) =>
    catalog.find((c) => c.role === role && c.ovr >= minOvr && c.ovr <= maxOvr) ??
    catalog.find((c) => c.role === role) ??
    catalog[0]!;

  const starterIgl = catalog.find((c) => c.nick.toLowerCase() === 'fallen') ?? pickByRole('IGL', 76, 86);
  const starterAwp = catalog.find((c) => c.nick.toLowerCase() === 'molodoy') ?? pickByRole('AWP', 78, 91);
  const starterEntry = catalog.find((c) => c.nick.toLowerCase() === 'yuurih') ?? pickByRole('Entry', 78, 88);
  const starterLurker = catalog.find((c) => c.nick.toLowerCase() === 'kscerato') ?? pickByRole('Lurker', 78, 92);
  const starterAnchor = pickByRole('Anchor', 74, 83);

  const bench = catalog.filter((c) => c.ovr >= 70 && c.ovr <= 81).slice(0, 7);
  const ownedSet = new Set<string>([
    starterIgl.id,
    starterAwp.id,
    starterEntry.id,
    starterLurker.id,
    starterAnchor.id,
    ...bench.map((b) => b.id),
  ]);

  const hSeed = hashSeed(`${clubName}-${seed}`);

  return {
    clubName,
    clubTag,
    coins: 12500,
    xp: 300,
    seasonLevel: computeSeasonLevel(300),
    premiumPassUnlocked: false,
    founderPassUnlocked: false,
    claimedFreeLevels: [],
    claimedPremiumLevels: [],
    ownedCardIds: [...ownedSet],
    duplicateCardIds: [],
    lineup: {
      IGL: starterIgl.id,
      AWP: starterAwp.id,
      Entry: starterEntry.id,
      Lurker: starterLurker.id,
      Anchor: starterAnchor.id,
    },
    completedSbcs: [],
    weekendLeague: {
      season: 1,
      played: 0,
      maxMatches: 15,
      wins: 0,
      losses: 0,
      rankLabel: 'Rank V · Open Qualifier',
      matches: [],
      rewardClaimed: false,
    },
    marketListings: refreshMarketListings(hSeed, 24),
    ownedCosmetics: ['arena_obsidian'],
    equippedArenaTheme: 'default',
    equippedWalkoutVfx: 'default',
    equippedJersey: 'default',
    rngSeed: hSeed,
  };
}

export function saveUTState(state: UTState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UT_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadUTState(): UTState {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(UT_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as UTState;
    }
  } catch {
    // fallback to initial state
  }
  return createInitialUTState();
}
