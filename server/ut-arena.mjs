// Arena Assíncrona e Major de Fim de Semana. O cliente escolhe um adversário e manda ids de cartas; a partida, o ELO, a
// evolução e a defesa de quem estava fora nascem aqui.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import {
  ARENA_MIN_ELO, ARENA_START_ELO, arenaElo, buildAttackResult, createArenaMatch, defenseCoins, faceitLevel, nearestCommunity, performancesOf, playerLines,
  sampleNear, stepArenaMatch, toArenaOpponent,
} from '../src/v3/engine/ut/arena.ts';
import { cardFromId } from '../src/v3/engine/ut/cards.ts';
import { addPairGames, computeCsChemistry, pairGamesOf } from '../src/v3/engine/ut/chemistry.ts';
import { activateEvolution, advanceEvolutions, createEvolutions } from '../src/v3/engine/ut/evolution.ts';
import { verifyOnlineClub } from '../src/v3/engine/ut/pvp.ts';
import {
  createSwissRun, pickSwissOpponent, recordSwissRound, SWISS_FRAME, swissTargetElo, swissWindow,
} from '../src/v3/engine/ut/swiss.ts';
import { weekOf } from '../src/v3/engine/ut/totw.ts';
import { judgeForfeit, LOOKBACK_MS, markReview } from './ut-fairplay.ts';
import { TokenBuckets } from './ut-limits.mjs';
import { MAP_METAS } from './ut-maps.ts';
import { AccountStore } from './ut-store.mjs';

export const ARENA_DEFAULTS = {
  /** Pasta das contas. null: só memória. */
  dataDir: null,
  saveDelayMs: 2_000,
  maxAccounts: 5_000,
  /** Ataques seguidos, e o tempo para recuperar cada um. */
  attackEnergy: 5,
  attackRefillMs: 4 * 60_000,
  /** O mesmo adversário só pode ser atacado de novo depois disto. */
  opponentCooldownMs: 30 * 60_000,
  /** A mesma dupla só disputa ELO ao vivo de novo depois disto. */
  livePairCooldownMs: 10 * 60_000,
  /** Partidas simuladas na espera, somando todo mundo. */
  maxPendingSims: 40,
};
/** A simulação devolve a vez ao servidor depois disto, para não atrasar as partidas ao vivo. */
const SIM_SLICE_MS = 6;
const DAY_MS = 86_400_000;
const INACTIVE_MS = 90 * DAY_MS;
/** Conta criada e nunca usada. */
const UNUSED_MS = 7 * DAY_MS;
const DEFENSE_LOG = 30;
/** Desistências guardadas por conta, para reconhecer o par que repete. */
const FORFEITS_KEPT = 200;
const RANKING_ROWS = 50;
const OFFER_SIZE = 6;
const REAL_IN_OFFER = 4;
const RECENT_MS = 10 * 60_000;

export class ArenaError extends Error {
  constructor(code, message, status = 400, retryAfterSec = undefined) {
    super(message);
    Object.assign(this, { code, status, retryAfterSec });
  }
}

const hashOf = (secret) => createHash('sha256').update(secret).digest();
const score = () => ({ wins: 0, losses: 0 });
const count = (record, won) => { record[won ? 'wins' : 'losses']++; };
const isScore = (v) => Number.isFinite(v?.wins) && Number.isFinite(v?.losses);
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Conta lida do disco. Uma linha estragada fica de fora sem levar as outras. */
const isAccount = (a) => isObject(a) && /^[0-9a-f]{16}$/.test(a.id) && /^[0-9a-f]{64}$/.test(a.hash) && Number.isFinite(a.elo) && Array.isArray(a.squad)
  && [a.attacks, a.defenses, a.rivals].every(isScore) && isObject(a.evolutions?.tracks) && isObject(a.pairGames) && Array.isArray(a.defenseLog)
  && (a.swiss === null || Array.isArray(a.swiss?.rounds)) && Number.isFinite(a.defenseSeq) && Number.isFinite(a.seenAt)
  // O catálogo pode ter mudado desde a última subida.
  && !!verifyOnlineClub(a, a.evolutions);

export class Arena {
  constructor(options, now) {
    Object.assign(this, { options, now });
    this.store = new AccountStore({ dir: options.dataDir, saveDelayMs: options.saveDelayMs, isValid: isAccount });
    this.energy = new TokenBuckets(options.attackEnergy, options.attackRefillMs, now);
    /** Adversários que cada conta recebeu na última lista: só eles podem ser atacados. */
    this.offers = new Map();
    /** "quem>contra quem" → até quando. */
    this.cooldowns = new Map();
    /** Última partida pedida por conta. Repetir o pedido devolve o mesmo resultado. */
    this.recent = new Map();
    this.pendingSims = 0;
    this.simTail = Promise.resolve();
    this.closed = false;
  }

  // ─── Conta ─────────────────────────────────────────────────────────────────

  authenticate(credentials) {
    const { playerId, secret } = credentials ?? {};
    if (typeof playerId !== 'string' || typeof secret !== 'string' || secret.length > 100) return null;
    const account = this.store.get(playerId);
    if (!account || !timingSafeEqual(Buffer.from(account.hash, 'hex'), hashOf(secret))) return null;
    // Só regrava por isto uma vez por hora.
    if (this.now() - account.seenAt > 3_600_000) this.save(account);
    return account;
  }

  save(account) {
    account.seenAt = this.now();
    this.store.save(account);
  }

  verify(club, evolutions) {
    const verified = verifyOnlineClub(club, evolutions);
    if (!verified) throw new ArenaError('BAD_SQUAD', 'Quinteto inválido: são cinco cartas de jogadores diferentes.');
    return verified;
  }

  register({ club }) {
    if (this.store.size >= this.options.maxAccounts) throw new ArenaError('SERVER_FULL', 'A Arena está cheia. Tente mais tarde.', 503);
    const secret = randomBytes(24).toString('base64url');
    const account = {
      id: randomBytes(8).toString('hex'), hash: hashOf(secret).toString('hex'), elo: ARENA_START_ELO, attacks: score(), defenses: score(), rivals: score(),
      frame: null, evolutions: createEvolutions(), pairGames: {}, defenseLog: [], defenseSeq: 0, swiss: null, seenAt: this.now(),
      ...this.snapshot(this.verify(club)),
    };
    this.save(account);
    return { credentials: { playerId: account.id, secret }, profile: this.profile(account) };
  }

  /** O que fica guardado do quinteto que defende. */
  snapshot({ profile, squad, coachId }) {
    return { clubName: profile.clubName, clubTag: profile.clubTag, squad: squad.map((c) => c.id), coachId };
  }

  setDefense(account, { club }) {
    Object.assign(account, this.snapshot(this.verify(club, account.evolutions)));
    this.save(account);
    return { profile: this.profile(account) };
  }

  activateEvolution(account, { playerId }) {
    const next = typeof playerId === 'string' && playerId.length <= 60 ? activateEvolution(account.evolutions, playerId) : null;
    if (!next) throw new ArenaError('NOT_ALLOWED', 'Este jogador não pode entrar na Cria da Base.');
    account.evolutions = next;
    this.save(account);
    return { profile: this.profile(account) };
  }

  profile(a) {
    return {
      id: a.id, clubName: a.clubName, clubTag: a.clubTag, elo: a.elo, level: faceitLevel(a.elo), squad: a.squad, attacks: a.attacks, defenses: a.defenses,
      rivals: a.rivals, frame: a.frame, evolutions: a.evolutions, defenseSeq: a.defenseSeq,
    };
  }

  // ─── Listas ────────────────────────────────────────────────────────────────

  side(account) {
    const { clubName, clubTag, elo, squad, coachId } = account;
    return { clubName, clubTag, elo, squad, coachId, pairGames: pairGamesOf(squad.map(cardFromId), account.pairGames) };
  }

  asOpponent(account) {
    return toArenaOpponent(account.id, this.side(account), account.frame);
  }

  resting(account, opponentId) {
    return (this.cooldowns.get(`${account.id}>${opponentId}`) ?? 0) > this.now();
  }

  /** Gente de verdade perto do ELO, e clubes da casa para completar. Sem conta, só os da casa. */
  opponents(account, elo = ARENA_START_ELO) {
    if (!account) return nearestCommunity(elo, OFFER_SIZE);
    const free = [...this.store.values()].filter((a) => a !== account && !this.resting(account, a.id));
    const real = sampleNear(free, account.elo, REAL_IN_OFFER, Math.random).map((a) => this.asOpponent(a));
    const list = [...real, ...nearestCommunity(account.elo, OFFER_SIZE - real.length, (id) => this.resting(account, id))];
    this.offers.set(account.id, { ids: new Set(list.map((o) => o.id)), at: this.now() });
    return list;
  }

  defenses(account, since) {
    return { elo: account.elo, defenses: account.defenseLog.filter((d) => d.seq > since) };
  }

  /** Só entra quem já jogou valendo ELO. */
  ranking(account) {
    const games = (a) => a.attacks.wins + a.attacks.losses + a.rivals.wins + a.rivals.losses;
    const rows = [...this.store.values()].filter(games).sort((a, b) => b.elo - a.elo || a.id.localeCompare(b.id));
    const row = (a, i) => ({
      position: i + 1, id: a.id, clubName: a.clubName, clubTag: a.clubTag, elo: a.elo, level: faceitLevel(a.elo),
      wins: a.attacks.wins + a.rivals.wins, losses: a.attacks.losses + a.rivals.losses, frame: a.frame,
    });
    const mine = account ? rows.indexOf(account) : -1;
    return { rows: rows.slice(0, RANKING_ROWS).map(row), you: mine < 0 ? null : row(account, mine) };
  }

  // ─── Partida ───────────────────────────────────────────────────────────────

  requireSlot() {
    if (this.pendingSims >= this.options.maxPendingSims) throw new ArenaError('BUSY', 'Muita gente atacando agora. Tente em instantes.', 503, 5);
  }

  /** Uma partida por vez, em fatias curtas. */
  simulate(setup) {
    this.requireSlot();
    this.pendingSims++;
    const job = this.simTail.then(async () => {
      const meta = MAP_METAS.get(setup.mapId);
      let match = createArenaMatch(setup);
      while (!match.finished) {
        if (this.closed) throw new ArenaError('SERVER_ERROR', 'O servidor está reiniciando.', 503, 10);
        const until = performance.now() + SIM_SLICE_MS;
        while (!match.finished && performance.now() < until) match = stepArenaMatch(match, meta);
        await new Promise((resolve) => { setImmediate(resolve); });
      }
      return match;
    }).finally(() => { this.pendingSims--; });
    this.simTail = job.catch(() => {});
    return job;
  }

  /**
   * Garante uma partida por conta e um resultado por pedido. Quem perdeu a resposta na rede repete o requestId e recebe
   * a mesma partida, sem jogar de novo.
   */
  once(account, kind, requestId, play) {
    if (typeof requestId !== 'string' || !/^[\w-]{8,64}$/.test(requestId)) throw new ArenaError('BAD_MESSAGE', 'Pedido sem identificação.');
    const key = `${kind}:${requestId}`;
    const last = this.recent.get(account.id);
    if (last?.key === key) return last.promise;
    if (last?.running) throw new ArenaError('BUSY', 'Sua partida anterior ainda está rolando.', 409, 2);
    const entry = { key, running: true, at: this.now(), promise: play() };
    this.recent.set(account.id, entry);
    entry.promise.then(() => { entry.running = false; }, () => {
      // Recusa não fica guardada: dá para corrigir e tentar com o mesmo pedido.
      if (this.recent.get(account.id) === entry) this.recent.delete(account.id);
    });
    return entry.promise;
  }

  /** Simula e fecha as contas dos dois lados com o ELO do momento em que a partida acaba. */
  async fight(account, verified, opponent, defense) {
    const setup = {
      matchId: `arena-${randomUUID()}`, mapId: MAP_IDS[randomInt(MAP_IDS.length)], seed: randomInt(2 ** 32), week: weekOf(this.now()),
      attacker: this.side({ ...account, ...this.snapshot(verified) }), defender: defense,
    };
    const match = await this.simulate(setup);
    // A conta do rival pode ter saído enquanto a partida rolava.
    const rival = this.store.get(opponent.id);
    const defenderElo = rival?.elo ?? opponent.elo;
    const result = buildAttackResult(setup, match, opponent, { elo: account.elo, defenderElo, evolutions: account.evolutions });
    if (rival) this.recordDefense(rival, account, setup, result, arenaElo(account.elo, defenderElo, result.won).defender);
    count(account.attacks, result.won);
    account.elo = result.elo;
    account.evolutions = result.evolutions;
    account.pairGames = addPairGames(account.pairGames, verified.squad);
    this.save(account);
    return result;
  }

  recordDefense(rival, attacker, setup, result, elo) {
    const held = !result.won;
    count(rival.defenses, held);
    const entry = {
      seq: ++rival.defenseSeq, matchId: setup.matchId, at: this.now(), attackerId: attacker.id, attackerName: setup.attacker.clubName,
      attackerTag: setup.attacker.clubTag, attackerElo: attacker.elo, mapId: setup.mapId, held, scoreYou: result.scoreOpponent, scoreOpponent: result.scoreYou,
      eloDelta: elo - rival.elo, coins: defenseCoins(held),
    };
    rival.elo = elo;
    rival.defenseLog = [...rival.defenseLog, entry].slice(-DEFENSE_LOG);
    // Defender não conta como atividade: conta abandonada continua envelhecendo.
    this.store.save(rival);
  }

  attack(account, { requestId, opponentId, club }) {
    return this.once(account, 'arena', requestId, async () => {
      if (!this.offers.get(account.id)?.ids.has(opponentId)) throw new ArenaError('NOT_FOUND', 'Este adversário saiu da sua lista. Atualize os oponentes.', 404);
      const rival = this.store.get(opponentId);
      const house = nearestCommunity(account.elo, Infinity).find((c) => c.id === opponentId);
      if (!rival && !house) throw new ArenaError('NOT_FOUND', 'Este clube não está mais na Arena.', 404);
      if (this.resting(account, opponentId)) throw new ArenaError('COOLDOWN', 'Você acabou de atacar este clube. Escolha outro.', 429);
      const verified = this.verify(club, account.evolutions);
      // Antes de gastar energia: servidor cheio não custa nada a ninguém.
      this.requireSlot();
      if (!this.energy.take(account.id)) {
        throw new ArenaError('COOLDOWN', 'Seu quinteto precisa descansar antes do próximo ataque.', 429, this.energy.waitSec(account.id));
      }
      this.cooldowns.set(`${account.id}>${opponentId}`, this.now() + this.options.opponentCooldownMs);
      return this.fight(account, verified, rival ? this.asOpponent(rival) : house, rival ? this.side(rival) : this.houseSide(house));
    });
  }

  houseSide({ clubName, clubTag, elo, squad }) {
    return { clubName, clubTag, elo, squad };
  }

  // ─── Major de Fim de Semana ────────────────────────────────────────────────

  swiss(account) {
    const window = swissWindow(this.now());
    // Durante a semana a campanha do último fim de semana continua visível.
    return { window, run: window.open && account.swiss?.week !== window.week ? null : account.swiss };
  }

  playSwiss(account, { requestId, club }) {
    return this.once(account, 'suico', requestId, async () => {
      const { window, run: saved } = this.swiss(account);
      if (!window.open) throw new ArenaError('SWISS_CLOSED', 'O Major de Fim de Semana abre na sexta, ao meio-dia.', 409);
      const run = saved ?? createSwissRun(window.week);
      if (run.status !== 'ATIVO') throw new ArenaError('SWISS_OVER', 'Sua campanha deste fim de semana já acabou.', 409);
      const verified = this.verify(club, account.evolutions);
      const candidates = [...this.store.values()].map((a) => ({ id: a.id, elo: a.elo, run: a.swiss }));
      const found = pickSwissOpponent(candidates, { id: account.id, elo: account.elo, run }, Math.random);
      const rival = found && this.store.get(found.id);
      const [house] = nearestCommunity(swissTargetElo(account.elo, run), 1, (id) => run.rounds.some((r) => r.opponentId === id));
      const opponent = rival ? this.asOpponent(rival) : house;
      const result = await this.fight(account, verified, opponent, rival ? this.side(rival) : this.houseSide(house));
      account.swiss = recordSwissRound(run, {
        matchId: result.matchId, opponentId: opponent.id, opponentName: opponent.clubName, won: result.won, scoreYou: result.scoreYou,
        scoreOpponent: result.scoreOpponent,
      });
      if (account.swiss.status === 'CLASSIFICADO') account.frame = SWISS_FRAME;
      this.save(account);
      return { ...result, run: account.swiss };
    });
  }

  // ─── Fila ao vivo ──────────────────────────────────────────────────────────

  /** Clube do PvP com o que o servidor sabe da conta: ELO, evolução e entrosamento. null quando o elenco não vale. */
  liveClub(club, account) {
    const verified = verifyOnlineClub(club, account?.evolutions);
    if (!verified || !account) return verified;
    const pairGames = pairGamesOf(verified.squad, account.pairGames);
    const csChemistry = computeCsChemistry(verified.squad, { coachId: verified.coachId, pairGames }).total;
    return { ...verified, pairGames, accountId: account.id, profile: { ...verified.profile, elo: account.elo, csChemistry } };
  }

  /**
   * Julga uma desistência da fila com a regra do ut-online e a anota nas duas contas, no mesmo JSON do resto. Contas gravadas antes
   * não têm `forfeits` nem `review`. Devolve por que a vitória não vale, se for o caso.
   */
  judgeLive(winnerId, loserId, rounds, matchId) {
    const winner = this.store.get(winnerId), loser = this.store.get(loserId);
    if (!winner || !loser || winner === loser) return undefined;
    const now = this.now();
    const past = (winner.forfeits ?? []).filter((f) => f.rival === loserId && now - f.at < LOOKBACK_MS).map((f) => ({ winner: f.won ? winnerId : loserId, at: f.at }));
    const { voided, review } = judgeForfeit(winnerId, rounds, now, past);
    for (const [account, rival, won] of [[winner, loserId, true], [loser, winnerId, false]]) {
      account.forfeits = [...(account.forfeits ?? []).filter((f) => now - f.at < LOOKBACK_MS), { rival, won, at: now }].slice(-FORFEITS_KEPT);
      if (review.length) account.review = markReview(account.review, review, matchId, now);
      this.save(account);
    }
    return voided;
  }

  /** Duas contas diferentes que não se enfrentaram agora há pouco. Marca o encontro. */
  rankLivePair(a, b) {
    if (!a || !b || a === b) return false;
    const key = [a, b].sort().join('=');
    if ((this.cooldowns.get(key) ?? 0) > this.now()) return false;
    this.cooldowns.set(key, this.now() + this.options.livePairCooldownMs);
    return true;
  }

  /** Soma uma partida da fila na conta e devolve o que vai no resultado. */
  settleLive(accountId, squad, result, ranked) {
    const account = this.store.get(accountId);
    if (!account) return undefined;
    if (ranked) {
      account.elo = Math.max(ARENA_MIN_ELO, account.elo + result.eloDelta);
      count(account.rivals, result.won);
    }
    // Abandono não faz ninguém evoluir.
    if (result.summary) {
      account.evolutions = advanceEvolutions(account.evolutions, performancesOf(playerLines(result.summary), result.won));
      account.pairGames = addPairGames(account.pairGames, squad);
    }
    this.save(account);
    return { elo: account.elo, level: faceitLevel(account.elo), ranked, evolutions: account.evolutions };
  }

  // ─── Limpeza ───────────────────────────────────────────────────────────────

  sweep() {
    const now = this.now();
    this.energy.sweep();
    for (const [key, until] of this.cooldowns) if (until <= now) this.cooldowns.delete(key);
    for (const [id, offer] of this.offers) if (now - offer.at > RECENT_MS) this.offers.delete(id);
    for (const [id, entry] of this.recent) if (!entry.running && now - entry.at > RECENT_MS) this.recent.delete(id);
    for (const a of [...this.store.values()]) {
      const unused = !(a.attacks.wins + a.attacks.losses + a.rivals.wins + a.rivals.losses);
      if (now - a.seenAt > (unused ? UNUSED_MS : INACTIVE_MS)) this.store.delete(a.id);
    }
    this.store.retry();
  }

  async close() {
    this.closed = true;
    await this.simTail;
    await this.store.flush();
  }
}
