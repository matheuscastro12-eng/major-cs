// Quem assiste a partida no navegador, para os testes: quadros de tamanho irregular, chamadas, orientações, pausas, ordens,
// mini-games, a página recarregada e o mundo 3D que falta num round. No fim devolve o que o navegador mandaria.
import { makeRng, pick } from '../src/engine/rng.ts';
import { MAP_TACTICAL_PLANS } from '../src/v3/data/maps.ts';
import { COACH_CHOICES } from '../src/v3/engine/coach.ts';
import { answerCoachDecision, applyCoachOrder, applyGuide, applyLiveQuickCall, applyTacticalTimeout, getOpponentScore, getUserScore, tickLiveMatch } from '../src/v3/engine/liveMatch.ts';
import { applyMinigameResult, closeClutchOffer, clutchOffer, createClutchChallenge, flickMarks, holdMarks, scorePlay, sprayMarks } from '../src/v3/engine/minigames/matchMinigames.ts';
import type { MinigameResult, PointerKind } from '../src/v3/engine/minigames/matchMinigames.ts';
import { reopened } from '../src/v3/engine/proof.ts';
import { answerMoment, askOpen, openMoment } from '../src/v3/engine/roundDecision.ts';
import type { CoachChoice, LiveMatchState, MapId, MapMeta } from '../src/v3/types.ts';
import { MAP_METAS } from './ut-maps.ts';

/** O gesto de uma pessoa neste clutch, com a mão que treme, e a nota que a tela mostra. */
export function humanPlay(m: LiveMatchState, rng: () => number, pointer: PointerKind = rng() < 0.5 ? 'touch' : 'mouse'): MinigameResult {
  const game = createClutchChallenge(m, clutchOffer(m)!, pointer)!, shake = (size: number) => (rng() - 0.5) * size;
  const marks = game.kind === 'FLICK' ? flickMarks({ x: game.target.x + shake(0.15), y: game.target.y + shake(0.15), atMs: game.ringMs + shake(400) })
    : game.kind === 'SPRAY' ? sprayMarks(game, game.guide.map((p) => ({ x: p.x + shake(0.12), y: p.y + shake(0.12), atMs: p.atMs })))
      : holdMarks(80 + rng() * 300, 380 + game.holdMs + shake(700));
  return scorePlay(game, { pointer, aspect: 0.46 + rng(), marks })!;
}

/** Joga até o fim. Sem `busy`, só assiste. Sem `staged`, na simulação sem o mundo 3D, que custa dez vezes menos. */
export function playWatched(start: LiveMatchState, { busy = false, seed = 1, staged }: { busy?: boolean; seed?: number; staged?: MapMeta } = {}): LiveMatchState {
  const rng = makeRng(seed), flat = MAP_METAS.get(start.mapId as MapId)!, chance = (p: number) => busy && rng() < p;
  let m = start;
  while (!m.finished) {
    m = tickLiveMatch(m, busy ? 0.03 + rng() * 0.3 : 1, staged && !(busy && m.round === 3) ? staged : flat);
    if (busy) m = openMoment(m);
    if (askOpen(m) && chance(0.2)) m = answerMoment(m, rng() < 0.5 ? 0 : 1);
    if (m.coach?.pending) m = answerCoachDecision(m, pick<CoachChoice>(rng, COACH_CHOICES[m.coach.pending.kind].options.map(([choice]) => choice)));
    const offer = clutchOffer(m);
    if (offer) m = chance(0.6) ? applyMinigameResult(m, offer.unitId, humanPlay(m, rng)) : closeClutchOffer(m);
    if (chance(0.01)) m = applyLiveQuickCall(m, m.userSide, pick(rng, ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', 'CONTATO', 'EXECUTAR', 'CRUZADO'] as const), pick(rng, ['A', 'B'] as const));
    if (chance(0.01)) m = applyGuide(m, pick(rng, m.units).id, pick(rng, ['AVANCA', 'SEGURA', 'APOIA'] as const));
    if (chance(0.002)) m = applyTacticalTimeout(m, pick(rng, MAP_TACTICAL_PLANS[m.mapId]).id);
    if (chance(0.002)) m = applyCoachOrder(m, pick(rng, [{ style: 'AGRESSIVO' }, { economy: 'CONSERVADORA' }, { buy: 'FORCE' }] as const));
    if (chance(0.003)) m = reopened(JSON.parse(JSON.stringify(m)) as LiveMatchState);
  }
  return m;
}

/** O que o navegador manda no fim da partida. */
export const claimOf = (m: LiveMatchState) => ({
  scoreUser: getUserScore(m), scoreOpponent: getOpponentScore(m), sessionToken: m.proof!.token, proof: JSON.parse(JSON.stringify({ steps: m.proof!.steps, moves: m.proof!.moves })) as { steps: number; moves: unknown[][] },
});

/** Repete o pedido enquanto o servidor confere, como o navegador faz. */
export async function checked<T extends { ok: boolean; checking?: boolean }>(ask: () => Promise<T>): Promise<T> {
  for (;;) {
    const res = await ask();
    if (!res.checking) return res;
  }
}
