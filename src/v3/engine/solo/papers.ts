// O que a carreira do atleta vira na imprensa: a base, a assinatura, o duelo da geração, o patrocínio, o prêmio.
// Só sai o que aconteceu no save e gente de fora veria. Treino, dilema e conversa de família ficam com ele.
import type { RealClub } from '../../data/realTeams.ts';
import { publishArticle } from '../hltv/hltvEngine.ts';
import type { HltvArticleKind, HltvFact } from '../hltv/hltvEngine.ts';
import { plainTitle, says } from '../hltv/tale.ts';
import type { HltvTrust, TaleCode, TaleWords } from '../hltv/tale.ts';
import type { SoloCareerState, SoloMatchRecord } from './types.ts';

type Named = Pick<RealClub, 'id' | 'name'>;
interface Paper {
  code: TaleCode;
  say: string[];
  w?: TaleWords;
  clubIds?: readonly (string | null | undefined)[];
  kind?: HltvArticleKind;
  weight?: 1 | 2;
  mood?: 'BOM' | 'RUIM';
  trust?: HltvTrust;
  fact?: HltvFact;
  matchId?: string;
}

/** A foto e o nome são sempre dele. */
function tell(state: SoloCareerState, { code, say, w, clubIds = [], kind = 'EDITORIAL', weight = 1, mood, trust, fact, matchId }: Paper): SoloCareerState {
  const { nick } = state.player;
  const hltv = publishArticle(state.hltv, { season: state.season, week: state.week }, {
    kind, weight, clubIds: clubIds.flatMap((id) => id ?? []), star: { nick, clubId: state.contract?.clubId ?? null },
    ...(trust && { trust }), ...(fact && { fact }), ...(matchId && { matchId }), tale: { code, say: says(say), w: { nick, ...w } },
  }, mood);
  // O portal ainda mostra a mesma manchete, em todas as versões: repetir não é notícia.
  return state.hltv.articles.map(plainTitle).includes(plainTitle(hltv.articles[0])) ? state : { ...state, hltv };
}

/** Proposta, resposta e assinatura são capítulos da mesma história: a lista mostra o mais novo. */
const move = ({ player, contract }: SoloCareerState, to: string, rumor = false): HltvFact =>
  ({ kind: 'NEGOCIO', playerId: player.id, from: contract?.clubId ?? null, to, priceK: 0, ...(rumor && { rumor: true as const }) });
const rankOf = (state: SoloCareerState, id: string) => state.clubs.find((c) => c.id === id)!.vrsRank;

export const tellAcademy = (state: SoloCareerState, club: Named): SoloCareerState =>
  tell(state, { code: 'S_BASE', say: ['sBase'], w: { club: club.name, age: state.player.age, months: state.contract!.monthsLeft }, clubIds: [club.id], mood: 'BOM' });

export const tellPromotion = (state: SoloCareerState, club: Named): SoloCareerState =>
  tell(state, { code: 'S_SOBE', say: ['sSobe'], w: { club: club.name }, clubIds: [club.id], weight: 2, mood: 'BOM' });

export const tellOffer = (state: SoloCareerState, club: Named, renewal: boolean): SoloCareerState => (renewal
  ? tell(state, { code: 'S_FICAR', say: ['sFicar'], w: { club: club.name }, clubIds: [club.id], kind: 'MERCADO', trust: 'APURACAO' })
  : tell(state, { code: 'S_QUER', say: ['sQuer'], w: { to: club.name, rank: rankOf(state, club.id) }, clubIds: [club.id], kind: 'MERCADO', trust: 'APURACAO', fact: move(state, club.id, true) }));

/** `before`: o save de antes da assinatura, que ainda sabe de onde ele sai. */
export const tellSigning = (before: SoloCareerState, state: SoloCareerState, club: Named, renewal: boolean): SoloCareerState => {
  const w = { club: club.name, to: club.name, rank: rankOf(state, club.id), months: state.contract!.monthsLeft };
  const about = { w, clubIds: [club.id], kind: 'MERCADO', weight: 2, mood: 'BOM', trust: 'OFICIAL' } as const;
  return renewal ? tell(state, { ...about, code: 'S_RENOVA', say: ['sRenova'] })
    : tell(state, { ...about, code: 'S_ASSINA', say: ['sAssina'], fact: move(before, club.id) });
};

/** A conversa acabou: ele disse não ou o clube desistiu. De fora, é a mesma notícia. */
export const tellNoDeal = (state: SoloCareerState, to: Named, from: Named | null): SoloCareerState => {
  const about = { clubIds: [to.id], kind: 'MERCADO', trust: 'OFICIAL' } as const;
  return to.id === from?.id ? tell(state, { ...about, code: 'S_NAO_RENOVA', say: ['sNaoRenova'], w: { club: to.name } })
    : tell(state, { ...about, code: 'SEM_ACORDO', say: [from ? 'segueEm' : 'segueLivre'], w: { to: to.name, ...(from && { from: from.name }) }, fact: move(state, to.id, true) });
};

export const tellFree = (state: SoloCareerState, from: Named): SoloCareerState =>
  tell(state, { code: 'S_LIVRE', say: ['sLivre'], w: { from: from.name }, clubIds: [from.id], kind: 'MERCADO', weight: 2, mood: 'RUIM', trust: 'OFICIAL' });

export const tellSponsor = (state: SoloCareerState, sponsor: string): SoloCareerState =>
  tell(state, { code: 'S_PATROCINIO', say: ['sPatrocinio'], w: { sponsor, followers: state.followers }, clubIds: [state.contract?.clubId], mood: 'BOM' });

export const tellRival = (state: SoloCareerState, club: Named): SoloCareerState =>
  tell(state, { code: 'S_RIVAL', say: ['sRival'], w: { nick2: state.nemesis.nick, to: club.name }, clubIds: [club.id] });

export const tellMvp = (state: SoloCareerState, event: string): SoloCareerState =>
  tell(state, { code: 'S_MVP', say: ['sMvp'], w: { event }, clubIds: [state.contract?.clubId], weight: 2, mood: 'BOM' });

export const tellEvp = (state: SoloCareerState, r: SoloMatchRecord): SoloCareerState =>
  tell(state, { code: 'S_EVP', say: ['sEvp'], w: { event: r.fixture.tournamentName, rating: r.rating }, clubIds: [r.clubId], mood: 'BOM' });

export const tellTop20 = (state: SoloCareerState, place: number, rating: number): SoloCareerState =>
  tell(state, { code: 'TOP20', say: ['sTop20'], w: { place, rating }, clubIds: [state.contract?.clubId], weight: 2, mood: 'BOM' });

export const tellMajorSpot = (state: SoloCareerState, club: Named): SoloCareerState =>
  tell(state, { code: 'S_VAGA', say: ['sVaga'], w: { club: club.name, rank: rankOf(state, club.id) }, clubIds: [club.id], weight: 2, mood: 'BOM' });

/** A partir deste rating, um jogo de fila ou de base chama a imprensa. */
export const NOTICED_AT = 1.3;
/** Jogo sem cobertura oficial: só é notícia o duelo da geração, ou quando ele joga muito. */
export function tellAmateurMatch(state: SoloCareerState, r: SoloMatchRecord): SoloCareerState {
  const about = { clubIds: [r.clubId], matchId: r.id };
  const w = { rating: r.rating, score: `${r.scoreUser}–${r.scoreOpponent}`, event: r.fixture.tournamentName, kills: r.kills };
  if (r.duel) return tell(state, { ...about, code: r.duel.won ? 'S_DUELO_V' : 'S_DUELO_D', say: ['sDuelo'], w: { ...w, nick2: r.duel.nick, rating2: r.duel.rating }, mood: r.duel.won ? 'BOM' : 'RUIM' });
  return r.rating >= NOTICED_AT ? tell(state, { ...about, code: 'S_NOME', say: ['sNome'], w, mood: 'BOM' }) : state;
}

/** Fora destas faixas, o jogo é notícia pelo rating. */
export const HISTORIC_AT = 1.8;
export const BLANK_AT = 0.65;
const STREAKS = [5, 8, 12, 16, 20];
const mapMark = (maps: number) => maps === 50 || (maps > 0 && maps % 100 === 0);
export interface MatchFeats {
  debut: boolean;
  /** Adversários do maior clutch vencido. */
  clutch: number;
  streak: number;
  /** Venceu um clube em que já jogou. */
  revenge: boolean;
}
/** A matéria que é só dele, além da do jogo: uma por partida, a que mais pesa. */
export function tellGlory(state: SoloCareerState, r: SoloMatchRecord, { debut, clutch, streak, revenge }: MatchFeats): SoloCareerState {
  const official = r.fixture.kind === 'OFICIAL';
  // Jogo de fila ou de base que já virou notícia não ganha outra.
  if (!official && (r.duel || r.rating >= NOTICED_AT)) return state;
  const margin = r.scoreUser - r.scoreOpponent;
  const { maps } = state.careerStats;
  const about = { clubIds: [r.clubId, official ? r.fixture.opponentId : null], matchId: r.id };
  const w = { rating: r.rating, kills: r.kills, score: `${r.scoreUser}–${r.scoreOpponent}`, rival: r.fixture.opponentName, event: r.fixture.tournamentName };
  const story = (code: TaleCode, line: string, mood: 'BOM' | 'RUIM', extra: TaleWords = {}, weight: 1 | 2 = 1) =>
    tell(state, { ...about, code, say: [line, 'sNome'], w: { ...w, ...extra }, mood, weight });
  if (debut) return story('S_ESTREIA', 'sEstreia', margin > 0 ? 'BOM' : 'RUIM', {}, 2);
  if (official && r.rating >= HISTORIC_AT) return story('S_HISTORICA', 'sHistorica', 'BOM', {}, 2);
  if (clutch >= 3 || (clutch === 2 && margin > 0 && margin <= 3)) return story('S_CLUTCH', margin > 0 ? 'sClutchV' : 'sClutchD', 'BOM', { n: clutch });
  if (revenge) return story('S_VINGANCA', 'sVinganca', 'BOM');
  if (mapMark(maps)) return story('S_MAPAS', 'sMapas', 'BOM', { n: maps, wins: state.careerStats.wins });
  if (margin > 0 && STREAKS.includes(streak)) return story('S_SEQUENCIA', 'sSequencia', 'BOM', { n: streak });
  return official && r.rating <= BLANK_AT && margin < 0 ? story('S_APAGADO', 'sApagado', 'RUIM', { deaths: r.deaths }) : state;
}
