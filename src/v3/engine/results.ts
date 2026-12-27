import { createVetoState } from '../data/initialState.ts';
import type { CareerState, CircuitStage, ClubInfo, FormResult, LiveMatchState, MatchRecord } from '../types.ts';
import { clamp, formatMoneyK, mapDisplayName, postLedger, pushNews } from './career.ts';
import { getOpponentScore, getUserScore, STAGE_LABEL } from './liveMatch.ts';

interface StageRule {
  winsToAdvance: number;
  /** Infinity = não elimina. */
  lossesToDrop: number;
  winPrizeK: number;
  lossPrizeK: number;
  vrsWin: number;
  vrsLoss: number;
}

export const STAGE_RULES: Record<CircuitStage, StageRule> = {
  VRS: { winsToAdvance: 3, lossesToDrop: Infinity, winPrizeK: 40, lossPrizeK: 10, vrsWin: 45, vrsLoss: -25 },
  RMR: { winsToAdvance: 2, lossesToDrop: 2, winPrizeK: 125, lossPrizeK: 35, vrsWin: 82, vrsLoss: -35 },
  MAJOR: { winsToAdvance: 3, lossesToDrop: 2, winPrizeK: 300, lossPrizeK: 90, vrsWin: 140, vrsLoss: -45 },
};
const NEXT_STAGE: Record<CircuitStage, CircuitStage> = { VRS: 'RMR', RMR: 'MAJOR', MAJOR: 'VRS' };
const MAJOR_TITLE_PRIZE_K = 1250;

const pushForm = (form: FormResult[], result: FormResult) => [...form, result].slice(-5);

/** Reordena os 16 clubes por pontos. No empate, mantém quem já estava na frente. */
function rankClubs(userClub: ClubInfo, rivalClubs: ClubInfo[]) {
  const ranked = [userClub, ...rivalClubs]
    .sort((a, b) => b.vrsPoints - a.vrsPoints || a.vrsRank - b.vrsRank)
    .map((c, i) => ({ ...c, vrsRank: i + 1 }));
  return {
    userClub: ranked.find((c) => c.id === userClub.id)!,
    rivalClubs: ranked.filter((c) => c.id !== userClub.id),
  };
}

/** Rival de ranking próximo, com preferência por quem foi menos enfrentado. */
function chooseNextOpponent(state: CareerState, lastOpponentId: string): string {
  const cost = (c: ClubInfo) => Math.abs(c.vrsRank - state.userClub.vrsRank)
    + 4 * state.history.filter((h) => h.opponentId === c.id).length;
  return state.rivalClubs.filter((c) => c.id !== lastOpponentId).sort((a, b) => cost(a) - cost(b))[0].id;
}

function advanceStage(state: CareerState, won: boolean): CareerState {
  const rule = STAGE_RULES[state.stage];
  const stageWins = state.stageWins + (won ? 1 : 0);
  const stageLosses = state.stageLosses + (won ? 0 : 1);
  if (stageWins >= rule.winsToAdvance) {
    const stage = NEXT_STAGE[state.stage];
    const next = { ...state, stage, stageWins: 0, stageLosses: 0 };
    if (state.stage !== 'MAJOR') {
      return pushNews({ ...next, unopenedPacks: state.unopenedPacks + 1 }, {
        category: 'Circuito', title: `Vaga garantida: ${STAGE_LABEL[stage]}`,
        body: `${state.userClub.name} fechou ${STAGE_LABEL[state.stage]} e recebeu um pack.`, actionTag: 'ABRIR PACK',
      });
    }
    const economy = postLedger(state, 'Título do Major', MAJOR_TITLE_PRIZE_K, 'PREMIACAO');
    return pushNews(
      { ...next, economy: { ...economy, prizePoolWonK: economy.prizePoolWonK + MAJOR_TITLE_PRIZE_K } },
      { category: 'Circuito', title: `${state.userClub.name} é campeã do Major`, body: `O título vale ${formatMoneyK(MAJOR_TITLE_PRIZE_K)}. O próximo ciclo começa na seletiva VRS.` },
    );
  }
  if (stageLosses >= rule.lossesToDrop) {
    return pushNews({ ...state, stage: 'VRS', stageWins: 0, stageLosses: 0 }, {
      category: 'Circuito', title: `Eliminação: ${STAGE_LABEL[state.stage]}`,
      body: 'O caminho recomeça na seletiva VRS.',
    });
  }
  return { ...state, stageWins, stageLosses };
}

/**
 * Fecha a partida na carreira: prêmio, contas da semana, VRS, fase, forma e notícias.
 * Só age com match.finished e uma vez por partida.
 */
export function finishMatchAndApplyRewards(state: CareerState, match: LiveMatchState): CareerState {
  if (!match.finished || state.history.some((h) => h.id === match.id)) return state;
  const won = match.winner === 'USER';
  const result: FormResult = won ? 'V' : 'D';
  const rule = STAGE_RULES[state.stage];
  const prizeK = won ? rule.winPrizeK : rule.lossPrizeK;
  const record: MatchRecord = {
    id: match.id, week: state.week, stage: state.stage,
    opponentId: match.opponent.id, opponentName: match.opponent.name, mapId: match.mapId,
    scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match), result, prizeK,
  };

  let next: CareerState = { ...state, history: [record, ...state.history], liveMatch: null };
  const book = (label: string, amountK: number, category: 'PREMIACAO' | 'PATROCINIO' | 'FOLHA') => {
    next = { ...next, economy: postLedger(next, label, amountK, category) };
  };
  book(`${STAGE_LABEL[state.stage]}: ${won ? 'vitória' : 'participação'} contra ${match.opponent.name}`, prizeK, 'PREMIACAO');
  next.economy.prizePoolWonK += prizeK;
  book('Cota semanal de patrocínio', Math.round(state.economy.sponsorIncomeK / 4), 'PATROCINIO');
  book('Folha semanal do elenco', -Math.round(state.economy.monthlyPayrollK / 4), 'FOLHA');

  const points = won ? rule.vrsWin : rule.vrsLoss;
  const previousRank = state.userClub.vrsRank;
  Object.assign(next, rankClubs(
    { ...state.userClub, vrsPoints: Math.max(0, state.userClub.vrsPoints + points), form: pushForm(state.userClub.form, result) },
    state.rivalClubs.map((c) => (c.id === match.opponent.id
      ? { ...c, vrsPoints: Math.max(0, c.vrsPoints - Math.round(points / 2)), form: pushForm(c.form, won ? 'D' : 'V') }
      : c)),
  ));

  // Moral do timeout que sobrou da partida entra junto com o resultado.
  const averageMorale = state.roster.reduce((s, p) => s + p.morale, 0) / state.roster.length;
  const moraleDelta = (won ? 4 : -5) + Math.max(0, Math.round((match.userMorale - averageMorale) / 2));
  next.roster = next.roster.map((p) => ({
    ...p,
    fatigue: clamp(p.fatigue + 8, 0, 100),
    morale: clamp(p.morale + moraleDelta, 0, 100),
    form: pushForm(p.form, result),
  }));
  next.collection = next.collection.map((p) => ({ ...p, fatigue: clamp(p.fatigue - 10, 0, 100) }));

  const refused = next.market.filter((p) => p.offerSent);
  next.market = next.market.map((p) => (p.offerSent ? { ...p, offerSent: false, offeredAmountK: undefined } : p));

  const rank = next.userClub.vrsRank;
  next = pushNews(next, {
    category: 'Circuito',
    title: `${won ? 'Vitória' : 'Derrota'} por ${record.scoreUser}–${record.scoreOpponent} contra ${match.opponent.name}`,
    body: `${mapDisplayName(match.mapId)}: ${formatMoneyK(prizeK)} de premiação e ${points > 0 ? '+' : ''}${points} pontos. `
      + (rank === previousRank ? `Seguimos em #${rank} no VRS.` : `Fomos de #${previousRank} para #${rank} no VRS.`),
  });
  for (const p of refused) {
    next = pushNews(next, {
      category: 'Mercado', title: `${p.clubName} recusou a proposta por ${p.nick}`,
      body: `O clube pede a multa de ${formatMoneyK(p.buyoutK)}.`,
    });
  }
  next = advanceStage(next, won);
  next.week += 1;
  next.nextOpponentId = chooseNextOpponent(next, match.opponent.id);
  next.veto = createVetoState(next.veto.format);
  return next;
}
