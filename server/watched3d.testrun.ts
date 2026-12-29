// A conferência na engine 3D, fora do vitest: a transformação dele deixa a engine umas dez vezes mais lenta. O teste em
// ut-battles.test.ts roda este arquivo no Node e lê o JSON que sai daqui. Argumento: os mapas, separados por vírgula.
//
// O navegador daqui é outro: as contas de Math que cada um arredonda do seu jeito saem com o último bit trocado. Se a engine
// voltar a usar uma delas, o servidor chega a outra partida e o teste cai.
import type { MapId } from '../src/v3/types.ts';
import { ENGINE_REV } from '../src/v3/engine/proof.ts';
import { getOpponentScore, getUserScore } from '../src/v3/engine/liveMatch.ts';
import { createSquadBattleMatch, createUtState } from '../src/v3/engine/ut/utEngine.ts';
import { recordWatchedBattle, startBattleSession } from './ut-battles.ts';
import type { SbLedger } from './ut-battles.ts';
import { stagedMeta } from './ut-stage.ts';
import { claimOf, playWatched } from './watched.testkit.ts';

const LOOSE = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'log2', 'log10', 'pow', 'hypot', 'cbrt'] as const;
/** Roda `job` com o Math de outro navegador. */
function abroad<T>(job: () => T): T {
  const own = LOOSE.map((name) => Math[name] as (...x: number[]) => number);
  LOOSE.forEach((name, i) => { (Math[name] as unknown) = (...x: number[]) => own[i](...x) * (1 + Number.EPSILON * 2); });
  try {
    return job();
  } finally {
    LOOSE.forEach((name, i) => { (Math[name] as unknown) = own[i]; });
  }
}

const NOW = Date.UTC(2026, 11, 25, 18), out: object[] = [];
for (const [i, mapId] of (process.argv[2].split(',') as MapId[]).entries()) {
  const state = createUtState({ clubName: 'Clube', clubTag: 'CLB', seed: i + 1 }), battleId = state.squadBattles[i % 4].id;
  const opened = startBattleSession(state, {}, { battleId, mapId, engine: ENGINE_REV }, NOW);
  if (!opened.ok) throw new Error(opened.message);
  const base = stagedMeta(mapId);
  // O navegador guarda os quadros para desenhar; o servidor não.
  const m = abroad(() => playWatched(JSON.parse(JSON.stringify(opened.match)), { busy: true, seed: i + 11, staged: { ...base, stage: { ...base.stage, record: true } } })), claim = claimOf(m);
  let ledger: SbLedger = opened.ledger, worst = 0, total = 0;
  for (let parts = 1; ; parts++) {
    const from = process.cpuUsage(), res = await recordWatchedBattle(state, ledger, { battleId, ...claim }, NOW + 60_000), { user, system } = process.cpuUsage(from), ms = (user + system) / 1000;
    worst = Math.max(worst, ms);
    total += ms;
    if (!res.ok) throw new Error(res.message);
    // A sessão vai e volta do Postgres como JSON.
    ledger = JSON.parse(JSON.stringify({ ...ledger, ...res.ledger })) as SbLedger;
    if ('checking' in res) continue;
    out.push({ mapId, client: [claim.scoreUser, claim.scoreOpponent], server: [res.result.record.scoreUser, res.result.record.scoreOpponent], drift: ledger.sbDrift?.count ?? 0,
      kinds: [...new Set(claim.proof.moves.map((x) => x[1]))], moves: claim.proof.moves.length, parts, worstMs: Math.round(worst), totalMs: Math.round(total), rssMb: Math.round(process.memoryUsage().rss / 1e6) });
    break;
  }
}
// A partida de referência: mesma semente, mesmo mapa, só assistindo.
const first = createUtState({ clubName: 'Clube', clubTag: 'CLB', seed: 1 }), reference = createSquadBattleMatch(first, first.squadBattles[0].id, 'de_nuke', NOW, 'referencia');
if (!reference) throw new Error('sem partida de referência');
const played = playWatched({ ...reference, proof: { token: '', steps: 0, moves: [] } }, { staged: stagedMeta('de_nuke') });
console.log(JSON.stringify({ games: out, reference: [getUserScore(played), getOpponentScore(played), played.proof!.steps, played.rngState] }));
