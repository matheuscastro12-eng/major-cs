// Confere os campos novos de um save. Quebrado some e volta ao padrão no primeiro uso; o resto do clube não é tocado.
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { PLAY_STYLE_IDS } from '../playStyles.ts';
import { getEvoTrack } from './cardEvo.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { FEATURED_SQUADS } from './featuredBattles.ts';
import type { UtCard, UtState } from './types.ts';

type Shape = Record<string, unknown>;
const isShape = (v: unknown): v is Shape => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isList = <T>(v: unknown, item: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(item);
const isAnyShape = isShape as (v: unknown) => v is Shape;
const isCounts = (v: unknown) => isShape(v) && Object.values(v).every(isNumber);
const numbers = (v: Shape, ...keys: string[]) => keys.every((k) => isNumber(v[k]));

/** Só entram campos opcionais: apagar qualquer um deles é seguro. */
type OptionalKey = 'rivalsWeek' | 'weekendMajor' | 'weekendMajorTrophies' | 'draft' | 'featuredBattles' | 'seasonPass' | 'unlockedCosmetics' | 'equippedCosmetics' | 'unlockedCoaches';

const VALID: Record<OptionalKey, (v: unknown) => boolean> = {
  rivalsWeek: (v) => isShape(v) && isText(v.week) && numbers(v, 'wins', 'losses') && isList(v.claimed, isNumber) && (UT_DIVISIONS as unknown[]).includes(v.division),
  weekendMajor: (v) => isShape(v) && isText(v.week) && numbers(v, 'closesAt', 'wins', 'losses') && isList(v.results, isAnyShape) && typeof v.claimed === 'boolean',
  weekendMajorTrophies: (v) => isList(v, isAnyShape),
  draft: (v) => isShape(v) && numbers(v, 'number', 'wins') && isText(v.status) && isShape(v.offers) && isShape(v.picks) && isList(v.results, isAnyShape)
    && isList(v.coachOffers, isText) && isList(v.mapOffers, isText) && PLAYER_ROLES.every((r) => isList((v.offers as Shape)[r], isAnyShape)),
  featuredBattles: (v) => isShape(v) && isText(v.week) && isText(v.day) && Number.isFinite(Date.parse(v.day)) && numbers(v, 'points', 'wins', 'losses', 'rotation')
    && isShape(v.played) && isList(v.squadIds, isText) && v.squadIds.every((id) => FEATURED_SQUADS.some((s) => s.id === id)),
  seasonPass: (v) => isShape(v) && isText(v.seasonId) && isText(v.day) && isText(v.week) && isNumber(v.xp) && isList(v.claimed, isNumber) && isCounts(v.missions),
  unlockedCosmetics: (v) => isList(v, isText),
  equippedCosmetics: isShape,
  unlockedCoaches: (v) => isList(v, isText),
};

/** EVO de trilha que não existe mais, ou com registro torto, sai da carta. O overall ganho fica. */
function cleanCard(card: UtCard): UtCard {
  const { evo } = card;
  const track = isShape(evo) && isText(evo.trackId) ? getEvoTrack(evo.trackId) : undefined;
  const goodEvo = evo === undefined || (!!track && isList(evo.progress, isNumber) && Number.isInteger(evo.stage) && evo.stage >= 0
    && (evo.completed === true || evo.stage < track.stages.length));
  const goodStyles = card.playStyles === undefined || (Array.isArray(card.playStyles) && card.playStyles.every((p) => PLAY_STYLE_IDS.includes(p)));
  if (goodEvo && goodStyles) return card;
  const clean = { ...card };
  if (!goodEvo) delete clean.evo;
  if (!goodStyles) delete clean.playStyles;
  return clean;
}

/** Mexe no próprio objeto: quem chama já fez a cópia. */
export function dropBrokenFields(s: UtState): void {
  for (const key of Object.keys(VALID) as OptionalKey[]) if (key in s && !VALID[key](s[key])) delete s[key];
  const cards = s.clubCards.map(cleanCard);
  if (cards.some((c, i) => c !== s.clubCards[i])) s.clubCards = cards;
  const { sales, syncedAt } = s.market;
  const badSales = sales !== undefined && !(isShape(sales) && Object.values(sales).every((list) => isList(list, isAnyShape)));
  const badClock = syncedAt !== undefined && !isNumber(syncedAt);
  if (badSales || badClock) {
    s.market = { ...s.market };
    if (badSales) delete s.market.sales;
    if (badClock) delete s.market.syncedAt;
  }
}
