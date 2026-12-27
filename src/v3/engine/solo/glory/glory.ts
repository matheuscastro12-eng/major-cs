// O que a carreira deixa escrito: páginas de temporada, passagens, feitos e prêmios. Puro.
import type { SoloAward, SoloCareerState, SoloMatchRecord } from '../types.ts';
import { tellGlory } from '../papers.ts';
import type { SoloFeat, SoloGlory, SoloNight, SoloRivalry, SoloSeasonPage, SoloSeasonView, SoloSpell } from './types.ts';

const nightOf = (r: SoloMatchRecord): SoloNight => ({
  matchId: r.id, season: r.season, week: r.week, opponentName: r.fixture.opponentName, event: r.fixture.tournamentName,
  score: `${r.scoreUser}–${r.scoreOpponent}`, rating: r.rating, kills: r.kills, deaths: r.deaths,
});

/** O maior clutch vencido no jogo: quantos estavam vivos. Guardar a arma não é vencer o clutch. */
export const clutchOf = ({ moments }: Pick<SoloMatchRecord, 'moments'>): number =>
  Math.max(0, ...moments.filter((m) => m.kind === 'CLUTCH' && m.success && m.choiceId !== 'guardar').map((m) => m.enemies ?? m.kills));

function addSpell(spells: SoloSpell[], r: SoloMatchRecord): SoloSpell[] {
  const last = spells[spells.length - 1];
  const now = { season: r.season, week: r.week };
  const spell = last?.clubId === r.clubId ? last : { clubId: r.clubId, from: now, to: now, maps: 0, wins: 0, ratingSum: 0, trophies: [] };
  return [...(spell === last ? spells.slice(0, -1) : spells), {
    ...spell, to: now, maps: spell.maps + 1, wins: spell.wins + Number(r.result === 'V'), ratingSum: spell.ratingSum + r.rating,
    trophies: r.trophy ? [...spell.trophies, r.fixture.tournamentName] : spell.trophies,
  }];
}

function addMatch(glory: SoloGlory, r: SoloMatchRecord): SoloGlory {
  const night = nightOf(r);
  const enemies = clutchOf(r);
  const streak = r.result === 'V' ? glory.streak + 1 : 0;
  return {
    ...glory, streak, spells: addSpell(glory.spells, r),
    ...(r.rating > (glory.best?.rating ?? 0) && { best: night }),
    ...(r.kills > (glory.frags?.kills ?? 0) && { frags: night }),
    ...(enemies > (glory.clutch?.enemies ?? 1) && { clutch: { ...night, enemies } }),
    ...(streak > (glory.bestStreak?.n ?? 1) && { bestStreak: { n: streak, season: r.season, week: r.week } }),
    ...(!glory.debut && !glory.partial && r.fixture.kind === 'OFICIAL' && { debut: night }),
  };
}

/** Save de antes destes campos: conta o que o histórico e as camisas ainda guardam. */
function rebuild({ history, careerStats, immersion, season }: SoloCareerState): SoloGlory {
  const partial = careerStats.maps > history.length;
  const seen = [...history].reverse().reduce(addMatch, { spells: [], streak: 0, ...(partial && { partial }) } as SoloGlory);
  if (!partial) return seen;
  const known = new Set(seen.spells.map((s) => s.clubId));
  const { jerseys } = immersion.hall;
  const lost = jerseys.filter((j) => !known.has(j.clubId)).map((j): SoloSpell => ({
    clubId: j.clubId, from: { season: j.fromSeason, week: 0 }, to: { season: Math.min(j.toSeason, season), week: 0 }, maps: j.maps, wins: j.wins, ratingSum: j.ratingSum,
    trophies: j.trophies.map((label) => label.replace(/ T\d+$/, '')),
  }));
  // A camisa lembra de todos os jogos; o histórico, só dos últimos.
  const spells = seen.spells.map((s) => {
    const jersey = jerseys.find((j) => j.clubId === s.clubId);
    if (!jersey || jersey.maps <= s.maps || seen.spells.filter((x) => x.clubId === s.clubId).length > 1) return s;
    return {
      ...s, from: jersey.fromSeason < s.from.season ? { season: jersey.fromSeason, week: 0 } : s.from, maps: jersey.maps, wins: jersey.wins, ratingSum: jersey.ratingSum,
      trophies: jersey.trophies.map((label) => label.replace(/ T\d+$/, '')),
    };
  });
  return { ...seen, spells: [...lost, ...spells] };
}

export const getSoloGlory = (state: SoloCareerState): SoloGlory => state.glory ?? rebuild(state);

/** Nenhum jogo oficial ainda. O degrau da escada lembra da estreia mesmo quando o histórico já esqueceu. */
export const isSoloDebut = (state: SoloCareerState): boolean =>
  !state.milestones.includes('estreia') && !state.history.some((r) => r.fixture.kind === 'OFICIAL') && !getSoloGlory(state).debut;

// ─── Temporadas ──────────────────────────────────────────────────────────────

const inSeason = (state: SoloCareerState, season: number) => ({
  games: state.history.filter((r) => r.season === season).reverse(), awards: state.awards.filter((a) => a.season === season).reverse(),
});
const isMvp = (a: SoloAward) => a.kind === 'MVP_EVENTO' || a.kind === 'MVP_MAJOR';

/** O que o histórico e a estante dizem de um ano. */
function pageFromHistory(state: SoloCareerState, season: number): SoloSeasonPage {
  const { games, awards } = inSeason(state, season);
  const top = games.reduce<SoloMatchRecord | null>((best, r) => (!best || r.rating > best.rating ? r : best), null);
  const sum = (of: (r: SoloMatchRecord) => number) => games.reduce((n, r) => n + of(r), 0);
  const top20 = awards.find((a) => a.kind === 'HLTV_TOP20')?.rank;
  return {
    season, clubIds: games.map((r) => r.clubId).filter((id, i, all) => id !== all[i - 1]),
    maps: games.length, wins: sum((r) => Number(r.result === 'V')), kills: sum((r) => r.kills), deaths: sum((r) => r.deaths), ratingSum: sum((r) => r.rating),
    best: top && { matchId: top.id, opponentName: top.fixture.opponentName, rating: top.rating, week: top.week },
    trophies: awards.filter((a) => a.kind === 'TROFEU').map((a) => a.label), mvps: awards.filter(isMvp).length, evps: awards.filter((a) => a.kind === 'EVP_EVENTO').length,
    ...(top20 !== undefined && { top20 }),
  };
}

/** A temporada em curso: os números são os do motor, e o resto sai dos jogos dela. */
function pageOfNow(state: SoloCareerState): SoloSeasonPage {
  const { maps, wins, kills, deaths, plainRatingSum } = state.seasonStats;
  const page = pageFromHistory(state, state.season);
  const clubId = state.contract?.clubId ?? null;
  return {
    ...page, maps, wins, kills, deaths, ratingSum: plainRatingSum, overall: state.player.overall,
    clubIds: page.clubIds.at(-1) === clubId && page.clubIds.length ? page.clubIds : [...page.clubIds, clubId],
  };
}

/** Anos já fechados, do primeiro ao último. O que falta vem do histórico. */
function pastPages(state: SoloCareerState): SoloSeasonPage[] {
  const saved = new Map(state.seasons?.map((p) => [p.season, p]));
  return Array.from({ length: state.season - 1 }, (_, i) => saved.get(i + 1) ?? pageFromHistory(state, i + 1));
}

/** Fecha a página da temporada. Roda antes de o motor zerar os números do ano. */
export const closeSeasonPage = (state: SoloCareerState): SoloCareerState => ({ ...state, seasons: [...pastPages(state), pageOfNow(state)] });

/** Todas as temporadas, a atual na frente. */
export function getSoloSeasons(state: SoloCareerState): SoloSeasonView[] {
  return [
    { ...pageOfNow(state), live: true, partial: false },
    ...pastPages(state).reverse().map((p) => ({ ...p, live: false, partial: p.overall === undefined })),
  ];
}

// ─── Passagens, feitos e rivais ──────────────────────────────────────────────

/** Passagens por clube, a mais recente na frente. Clube novo aparece antes do primeiro jogo. */
export function getSoloSpells(state: SoloCareerState): SoloSpell[] {
  const { spells } = getSoloGlory(state);
  const clubId = state.contract?.clubId ?? null;
  const now = { season: state.season, week: state.week };
  const list = spells.length && spells[spells.length - 1].clubId === clubId ? spells
    : [...spells, { clubId, from: now, to: now, maps: 0, wins: 0, ratingSum: 0, trophies: [] }];
  return [...list].reverse();
}

const at = (night: SoloNight) => ({ season: night.season, week: night.week, night });

/** Os feitos que já aconteceram. */
export function getSoloFeats(state: SoloCareerState): SoloFeat[] {
  const { best, frags, clutch, bestStreak, debut } = getSoloGlory(state);
  const { bestRating } = state.careerStats;
  const title = state.awards.filter((a) => a.kind === 'TROFEU').at(-1);
  return [
    // A noite pode ser mais velha que o histórico: aí fica só o número.
    ...(bestRating > 0 ? [{ id: 'RATING' as const, value: bestRating, ...(best && best.rating >= bestRating && at(best)) }] : []),
    ...(frags ? [{ id: 'ABATES' as const, value: frags.kills, ...at(frags) }] : []),
    ...(clutch ? [{ id: 'CLUTCH' as const, value: clutch.enemies, ...at(clutch) }] : []),
    ...(bestStreak ? [{ id: 'SEQUENCIA' as const, value: bestStreak.n, season: bestStreak.season, week: bestStreak.week }] : []),
    ...(debut ? [{ id: 'ESTREIA' as const, value: debut.rating, ...at(debut) }] : []),
    ...(title ? [{ id: 'TITULO' as const, name: title.label, season: title.season, week: title.week }] : []),
  ];
}

/** Os clubes mais enfrentados em jogo oficial. */
export function getSoloRivalries(state: SoloCareerState, limit = 6): SoloRivalry[] {
  return state.immersion.hall.rivalries.map(({ clubId, name, played, lost, worst }) => ({ clubId, name, played, won: played - lost, lost, worst }))
    .sort((a, b) => b.played - a.played || b.lost - a.lost || a.clubId.localeCompare(b.clubId)).slice(0, limit);
}

// ─── O jogo acabou ───────────────────────────────────────────────────────────

/** Feitos, recordes e a manchete que é só dele. `next` já tem o resultado em history[0]. */
export function gloryAfterMatch(before: SoloCareerState, next: SoloCareerState, record: SoloMatchRecord): SoloCareerState {
  const old = getSoloGlory(before);
  const debut = record.fixture.kind === 'OFICIAL' && isSoloDebut(before);
  const glory = { ...addMatch(old, record), ...(debut && { debut: nightOf(record) }) };
  return tellGlory({ ...next, glory }, record, {
    debut, clutch: clutchOf(record), streak: glory.streak,
    revenge: record.result === 'V' && record.fixture.kind === 'OFICIAL' && record.fixture.opponentId !== record.clubId && old.spells.some((s) => s.clubId === record.fixture.opponentId),
  });
}
