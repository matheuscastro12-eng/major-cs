/**
 * Mercado: scouting com névoa de guerra, negociação de contrato, movimentação de elenco e academy.
 *
 * Funções públicas recebem um `CareerState` e devolvem outro. As marcadas com "(rascunho)"
 * alteram o estado recebido e são de uso interno da engine.
 */
import {
  MAX_ROSTER, REGION_NAMES, ROLE_LABELS, SKILL_KEYS, STARTERS, adjustRelationship, average, bookMoney, bumpPlayer,
  chemistryTarget, clamp, expectedSalary, marketValue, money, newId, refreshFinances, refreshPlayer, rosterOf, startersOf, userRoster,
  userTeam,
} from './dynamics';
import { pushPost } from './feed';
import { staffName } from './names';
import { fictionalPlayer } from './playerFactory';
import { createRng, hashSeed } from './rng';
import type { Rng } from './rng';
import type {
  AcademyProspect, CareerState, ContractOffer, FMPlayer, NegotiationSession, PlayerRole, Range, Region, Scout, ScoutReport, SkillKey,
} from './types';

export interface ActionResult {
  state: CareerState;
  ok: boolean;
  message: string;
}

const refuse = (state: CareerState, message: string): ActionResult => ({ state, ok: false, message });

/** Clona, entrega o RNG da carreira e grava o estado dele de volta. */
function draftOf<T>(state: CareerState, work: (draft: CareerState, rng: Rng) => T): { draft: CareerState; value: T } {
  const draft = structuredClone(state);
  const rng = createRng(draft.rngState);
  const value = work(draft, rng);
  draft.rngState = rng.state();
  return { draft, value };
}

export const usedNicks = (state: Pick<CareerState, 'players'>): Set<string> =>
  new Set(Object.values(state.players).map((p) => p.nick.toLowerCase()));

export function teamIdOf(state: Pick<CareerState, 'teams'>, playerId: string): string | null {
  return Object.values(state.teams).find((t) => t.rosterIds.includes(playerId))?.id ?? null;
}

// ═════════════════════════ Scouting ═════════════════════════

/** Largura do intervalo de overall quando só se ouviu falar do jogador. */
const FOG_WIDTH = 18;
const TRAITS_BELOW = 0.5;
const PERSONALITY_BELOW = 0.35;

export function createScoutPool(region: Region, rng: Rng): Scout[] {
  const regions: Region[] = [region, ...rng.shuffle((['SA', 'EU', 'CIS', 'NA', 'ASIA'] as Region[]).filter((r) => r !== region)).slice(0, 2)];
  return regions.map((home, i) => {
    const skill = rng.int(48, 82);
    return { id: `scout_${i + 1}`, name: staffName(home, rng), region: home, skill, weeklyCost: 200 + skill * 6, assignment: null };
  });
}

/**
 * Intervalo que sempre contém o valor real e só encolhe quando a incerteza cai.
 * O valor real não fica no meio: o deslocamento é próprio de cada jogador e atributo,
 * então tirar a média do intervalo não entrega o número verdadeiro.
 */
export function foggedRange(value: number, uncertainty: number, width: number, key: string): Range {
  const skew = 0.15 + (hashSeed('fog', key) % 700) / 1000;
  const spread = clamp(uncertainty, 0, 1) * width;
  return [Math.max(1, Math.floor(value - spread * skew)), Math.min(99, Math.ceil(value + spread * (1 - skew)))];
}

function verdictFor(player: FMPlayer, uncertainty: number): string {
  if (uncertainty > 0.7) return 'Só clipe e boato até agora. Precisamos de mais semanas de observação.';
  if (uncertainty > PERSONALITY_BELOW) {
    return player.potential - player.ovr >= 8 ? 'Tem algo especial aqui. Vale manter o olheiro em cima.' : 'O que se vê parece ser o que se leva.';
  }
  if (player.ego >= 80) return 'Joga demais e sabe disso. O vestiário precisa aguentar.';
  if (player.professionalism <= 42) return 'O talento é real. A rotina fora do servidor preocupa.';
  if (player.potential - player.ovr >= 8) return 'Assine antes que o Tier 1 descubra.';
  if (player.age >= 30) return 'Rende agora. Não conte com revenda.';
  return 'Contratação segura: entrega o que promete.';
}

export function buildReport(player: FMPlayer, scoutId: string, uncertainty: number, weeksObserved: number): ScoutReport {
  const attributeRanges = {} as Record<SkillKey, Range>;
  for (const key of SKILL_KEYS) attributeRanges[key] = foggedRange(player[key], uncertainty, FOG_WIDTH * 1.3, `${player.id}:${key}`);
  const personality = uncertainty <= PERSONALITY_BELOW
    ? { tiltResistance: player.tiltResistance, ego: player.ego, loyalty: player.loyalty, professionalism: player.professionalism, ambition: player.ambition }
    : null;
  return {
    playerId: player.id, region: player.region, scoutId, weeksObserved, uncertainty,
    ovrRange: foggedRange(player.ovr, uncertainty, FOG_WIDTH, `${player.id}:ovr`),
    potentialRange: foggedRange(player.potential, uncertainty, FOG_WIDTH * 1.4, `${player.id}:potential`),
    attributeRanges, personality,
    revealedTraits: uncertainty <= TRAITS_BELOW ? [...player.traits] : [],
    verdict: verdictFor(player, uncertainty),
  };
}

/** O que o usuário pode ver de um jogador. A UI deve usar isto, nunca `player.ovr` de rivais. */
export function visibleOvr(state: CareerState, playerId: string): Range {
  const player = state.players[playerId];
  if (userTeam(state).rosterIds.includes(playerId)) return [player.ovr, player.ovr];
  const uncertainty = state.reports[playerId]?.uncertainty ?? 1;
  return foggedRange(player.ovr, uncertainty, FOG_WIDTH, `${player.id}:ovr`);
}

export function assignScout(state: CareerState, scoutId: string, assignment: Scout['assignment']): ActionResult {
  if (!state.scouts.some((s) => s.id === scoutId)) return refuse(state, 'Olheiro não encontrado.');
  if (assignment?.kind === 'player' && !state.players[assignment.playerId]) return refuse(state, 'Jogador não encontrado.');
  const { draft } = draftOf(state, (d) => {
    const scout = d.scouts.find((s) => s.id === scoutId) as Scout;
    scout.assignment = assignment;
    if (assignment?.kind === 'player' && !d.reports[assignment.playerId]) {
      d.reports[assignment.playerId] = buildReport(d.players[assignment.playerId], scoutId, 1, 0);
    }
  });
  const target = assignment === null ? 'de folga' : assignment.kind === 'region' ? `rodando ${REGION_NAMES[assignment.region]}` : `na cola de ${state.players[assignment.playerId].nick}`;
  return { state: draft, ok: true, message: `Olheiro ${target}.` };
}

/** (rascunho) Uma semana de observação: descobre nomes, afunila intervalos e cobra as viagens. */
export function advanceScouting(state: CareerState, rng: Rng): void {
  const deepen = (playerId: string, scout: Scout, amount: number): void => {
    const known = state.reports[playerId];
    const home = scout.region === state.players[playerId].region ? 1.25 : 1;
    const uncertainty = Math.max(0, (known?.uncertainty ?? 1) - amount * home);
    // Resíduo irrelevante vira certeza: sem isso o relatório nunca fecharia.
    state.reports[playerId] = buildReport(state.players[playerId], scout.id, uncertainty < 0.04 ? 0 : uncertainty, (known?.weeksObserved ?? 0) + 1);
  };
  const ownIds = new Set(userTeam(state).rosterIds);
  let cost = 0;
  for (const scout of state.scouts) {
    const job = scout.assignment;
    if (job === null) continue;
    cost += scout.weeklyCost;
    if (job.kind === 'player') {
      deepen(job.playerId, scout, 0.2 + scout.skill / 400);
      if (state.reports[job.playerId].uncertainty === 0) scout.assignment = null;
      continue;
    }
    for (const report of Object.values(state.reports)) {
      if (report.region === job.region && report.uncertainty > 0) deepen(report.playerId, scout, 0.06 + scout.skill / 1200);
    }
    const candidates = Object.values(state.players).filter((p) =>
      p.region === job.region && !state.reports[p.id] && !ownIds.has(p.id) && !state.academy.some((a) => a.playerId === p.id));
    // Olheiro bom acha juventude com margem de crescimento, não só quem já é famoso.
    const found = candidates.length > 0
      ? candidates[rng.weighted(candidates.map((p) => 1 + Math.max(0, p.potential - p.ovr) * (scout.skill / 50)))]
      : null;
    if (found) deepen(found.id, scout, 0.1 + scout.skill / 800);
  }
  // Relatório acompanha a evolução do jogador entre uma semana e outra.
  for (const report of Object.values(state.reports)) {
    state.reports[report.playerId] = buildReport(state.players[report.playerId], report.scoutId, report.uncertainty, report.weeksObserved);
  }
  bookMoney(state, 'Viagens de olheiros', -cost);
}

// ═════════════════════════ Negociação ═════════════════════════

export const ACCEPT_AT = 60;

export interface OfferContext {
  kind: NegotiationSession['kind'];
  userRank: number;
  currentRank: number;
}

/** Salário que o jogador considera justo, antes de pesar o projeto. */
const fairSalary = (player: FMPlayer): number => expectedSalary(player) * (1 + (player.ambition - 50) / 400);

/**
 * Satisfação de 0 a 100 com uma proposta. É determinística e transparente: a UI pode mostrar
 * a barra subindo enquanto o usuário mexe nos sliders. Mais salário nunca reduz a nota.
 */
export function evaluateOffer(player: FMPlayer, offer: ContractOffer, context: OfferContext): number {
  const salary = clamp((offer.salary / fairSalary(player) - 0.6) / 0.5, 0, 1.3) * 45;
  const prestige = ((context.currentRank - context.userRank) / 80) * 20 * (player.ambition / 70);
  // Multa alta prende o jogador: ele prefere liberdade.
  const freedom = clamp(1.5 - offer.buyout / Math.max(1, marketValue(player)), -1, 1) * 8;
  const bonus = clamp(offer.majorBonus / (fairSalary(player) * 2), 0, 1.2) * 8;
  const role = offer.promisedRole === player.role ? 10 : offer.promisedRole === player.secondaryRole ? 2 : -12;
  const length = ((offer.seasons - 2) * (player.loyalty - player.ambition)) / 25;
  const roots = context.kind === 'renewal'
    ? (player.loyalty - 50) * 0.3 + (player.morale - 55) * 0.3
    : context.kind === 'transfer' ? -(player.loyalty - 50) * 0.2 : 4;
  return clamp(10 + salary + prestige + freedom + bonus + role + length + roots);
}

function contextFor(state: CareerState, session: Pick<NegotiationSession, 'kind' | 'fromTeamId'>): OfferContext {
  const userRank = userTeam(state).worldRank;
  if (session.kind === 'renewal') return { kind: 'renewal', userRank, currentRank: userRank };
  // Sem clube, qualquer projeto é um recomeço: compara com o fim da fila.
  return { kind: session.kind, userRank, currentRank: session.fromTeamId ? state.teams[session.fromTeamId].worldRank : 70 };
}

/** Menor salário que fecha o negócio mantendo os outros termos, ou null se nem dinheiro resolve. */
function cheapestAcceptable(player: FMPlayer, terms: ContractOffer, context: OfferContext): ContractOffer | null {
  const fair = fairSalary(player);
  for (let ratio = 0.6; ratio <= 1.3; ratio += 0.03) {
    const offer = { ...terms, salary: Math.ceil((fair * ratio) / 100) * 100 };
    if (evaluateOffer(player, offer, context) >= ACCEPT_AT + 1) return offer;
  }
  return null;
}

const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

export interface NegotiationResult extends ActionResult {
  session: NegotiationSession | null;
}

export function startNegotiation(state: CareerState, playerId: string): NegotiationResult {
  const fail = (message: string): NegotiationResult => ({ ...refuse(state, message), session: null });
  const player = state.players[playerId];
  if (!player) return fail('Jogador não encontrado.');
  const existing = state.negotiations.find((n) => n.playerId === playerId && n.status !== 'signed');
  if (existing?.status === 'collapsed') return fail(`O agente de ${player.nick} não atende mais. Tente na próxima temporada.`);
  if (existing) return { state, ok: true, message: 'Conversa já aberta.', session: existing };

  const fromTeamId = teamIdOf(state, playerId);
  const kind = fromTeamId === state.userTeamId ? 'renewal' : fromTeamId === null ? 'free_agent' : 'transfer';
  if (state.academy.some((a) => a.playerId === playerId)) return fail('Esse jogador já é da sua academy: promova em vez de negociar.');
  if (state.twist === 'no_transfers' && kind !== 'renewal') return fail('Regra da semana: mercado fechado. Vença com o que tem.');

  const context = contextFor(state, { kind, fromTeamId });
  const expiring = player.contract.endSeason <= state.season;
  const terms: ContractOffer = {
    salary: 0, promisedRole: player.role, seasons: player.loyalty >= player.ambition ? 3 : 1,
    buyout: roundTo(marketValue(player) * 0.9, 1000), majorBonus: roundTo(fairSalary(player) * 2, 500),
  };
  const minimum = cheapestAcceptable(player, terms, context);
  if (!minimum) return fail(`${player.nick} nem quis ouvir: o projeto ainda é pequeno demais. Suba no ranking e volte.`);

  let session: NegotiationSession | null = null;
  const { draft } = draftOf(state, (d) => {
    session = {
      id: newId(d, 'neg'), playerId, fromTeamId, kind, status: 'open',
      transferFee: kind === 'transfer' ? roundTo(player.contract.buyout * (expiring ? 0.55 : 1), 1000) : 0,
      patience: Math.round(clamp(55 + player.professionalism * 0.4 - player.ego * 0.15)),
      // Agente sempre abre pedindo acima do que aceitaria.
      demand: { ...minimum, salary: roundTo(minimum.salary * (1.12 + player.ego / 500), 100) },
      lastOffer: null, interest: 0, rounds: 0,
      log: [{ speaker: 'player', text: `${player.nick} topa conversar. O agente quer ${ROLE_LABELS[player.role]} garantido e salário à altura.` }],
    };
    d.negotiations.push(session);
  });
  return { state: draft, ok: true, message: 'Negociação aberta.', session };
}

const validOffer = (o: ContractOffer): boolean =>
  [o.salary, o.buyout, o.majorBonus].every((v) => Number.isFinite(v) && v >= 0) && [1, 2, 3].includes(o.seasons);

export function submitOffer(state: CareerState, sessionId: string, offer: ContractOffer): NegotiationResult {
  const current = state.negotiations.find((n) => n.id === sessionId);
  if (!current) return { ...refuse(state, 'Negociação não encontrada.'), session: null };
  if (current.status !== 'open') return { ...refuse(state, 'Esta negociação já terminou.'), session: current };
  if (!validOffer(offer)) return { ...refuse(state, 'Proposta inválida.'), session: current };

  const player = state.players[current.playerId];
  const context = contextFor(state, current);
  const interest = Math.round(evaluateOffer(player, offer, context));
  let session = current;
  const { draft } = draftOf(state, (d) => {
    session = d.negotiations.find((n) => n.id === sessionId) as NegotiationSession;
    session.rounds++;
    session.lastOffer = offer;
    session.interest = interest;
    session.log.push({ speaker: 'club', text: `${money(offer.salary)}/mês, multa de ${money(offer.buyout)}, ${offer.seasons} temporada(s), função: ${ROLE_LABELS[offer.promisedRole]}.` });
    // Compara a nota sem arredondar: a contraproposta do agente precisa ser sempre aceita.
    if (evaluateOffer(player, offer, context) >= ACCEPT_AT) {
      session.status = 'accepted';
      session.log.push({ speaker: 'player', text: `Fechado. ${player.nick} quer saber quando começa o treino.` });
      return;
    }
    const insulting = offer.salary < fairSalary(player) * 0.6;
    session.patience = clamp(Math.round(session.patience - 14 - (ACCEPT_AT - interest) * 0.5 - (insulting ? 25 : 0)));
    const counter = cheapestAcceptable(player, { ...offer, promisedRole: player.role, buyout: Math.min(offer.buyout, marketValue(player)) }, context);
    if (session.patience === 0 || counter === null) {
      session.status = 'collapsed';
      session.log.push({ speaker: 'player', text: insulting ? 'Isso é piada? Conversa encerrada.' : 'Estamos rodando em círculo. Boa sorte na temporada.' });
      return;
    }
    // A cada rodada o agente larga um pouco do exagero inicial.
    const softened = counter.salary + Math.max(0, session.demand.salary - counter.salary) * 0.4;
    session.demand = { ...counter, salary: roundTo(Math.max(counter.salary, softened), 100) };
    const complaint = insulting ? 'Esse número é um desrespeito.' : offer.promisedRole !== player.role ? 'Não vou mudar de função para assinar.' : 'Está perto, mas ainda não é isso.';
    session.log.push({ speaker: 'player', text: `${complaint} Com ${money(session.demand.salary)}/mês a gente assina.` });
  });
  const message = session.status === 'accepted' ? 'Proposta aceita.' : session.status === 'collapsed' ? 'O agente encerrou a conversa.' : 'O agente fez uma contraproposta.';
  return { state: draft, ok: session.status === 'accepted', message, session };
}

/**
 * Assina um acordo aceito: paga a multa, registra o contrato e coloca o jogador no elenco.
 * Com `replaceId`, ele entra como titular e o substituído vai para o banco.
 */
export function finalizeSigning(state: CareerState, sessionId: string, replaceId?: string): ActionResult {
  const session = state.negotiations.find((n) => n.id === sessionId);
  if (!session || session.status !== 'accepted' || !session.lastOffer) return refuse(state, 'Não há acordo aceito para assinar.');
  const team = userTeam(state);
  const terms = session.lastOffer;
  const player = state.players[session.playerId];
  if (session.kind !== 'renewal') {
    if (teamIdOf(state, player.id) !== session.fromTeamId) return refuse(state, `${player.nick} mudou de clube durante a conversa.`);
    if (team.budget < session.transferFee) return refuse(state, `Faltam ${money(session.transferFee - team.budget)} para a multa.`);
    if (team.rosterIds.length >= MAX_ROSTER) return refuse(state, 'Elenco cheio: dispense alguém antes.');
    if (replaceId !== undefined && !team.rosterIds.slice(0, STARTERS).includes(replaceId)) return refuse(state, 'O substituído precisa ser titular.');
  }

  const { draft } = draftOf(state, (d, rng) => {
    const signed = d.players[session.playerId];
    (d.negotiations.find((n) => n.id === sessionId) as NegotiationSession).status = 'signed';
    signed.contract = {
      salary: terms.salary, buyout: terms.buyout, majorBonus: terms.majorBonus, promisedRole: terms.promisedRole,
      endSeason: d.season + terms.seasons - (session.kind === 'renewal' ? 0 : 1),
    };
    bumpPlayer(signed, 'morale', 8);
    if (session.kind !== 'renewal') {
      const roster = d.teams[d.userTeamId].rosterIds;
      if (session.fromTeamId) {
        const seller = d.teams[session.fromTeamId];
        seller.rosterIds = seller.rosterIds.filter((id) => id !== signed.id);
        seller.budget += session.transferFee;
        bookMoney(d, `Multa de ${signed.nick}`, -session.transferFee);
        fillVacancies(d, seller.id, rng);
      }
      d.freeAgentIds = d.freeAgentIds.filter((id) => id !== signed.id);
      const slot = replaceId ? roster.indexOf(replaceId) : -1;
      if (slot >= 0) {
        roster.splice(slot, 1, signed.id);
        roster.push(replaceId as string);
        bumpPlayer(d.players[replaceId as string], 'morale', -12);
      } else {
        roster.push(signed.id);
      }
      signed.role = terms.promisedRole;
      refreshPlayer(signed);
      introduce(d, signed.id, rng);
      const origin = session.fromTeamId ? `, ex-${d.teams[session.fromTeamId].name}` : ', que estava sem clube';
      pushPost(d, { outlet: 'HLTV', sentiment: 'neutral', weight: 3, text: `Oficial: ${userTeam(d).name} contrata ${signed.nick}${origin}.` });
    }
    refreshFinances(userTeam(d), d.players);
  });
  return { state: draft, ok: true, message: session.kind === 'renewal' ? `${player.nick} renovou.` : `${player.nick} é do ${team.name}!` };
}

// ═════════════════════════ Movimentação de elenco ═════════════════════════

/** (rascunho) Primeiras impressões de quem chega: idioma aproxima, ego com ego afasta. */
export function introduce(state: CareerState, playerId: string, rng: Rng): void {
  const newcomer = state.players[playerId];
  const teamId = teamIdOf(state, playerId);
  if (!teamId) return;
  for (const mate of rosterOf(state.teams[teamId], state.players)) {
    if (mate.id === playerId || mate.relationships[playerId] !== undefined) continue;
    const base = rng.gauss(8, 12) + (mate.country === newcomer.country ? 10 : 0) - (mate.ego >= 78 && newcomer.ego >= 78 ? 16 : 0);
    adjustRelationship(state.players, playerId, mate.id, Math.round(base));
  }
}

/** (rascunho) Mantém os times da IA com 5 titulares: busca free agent da função, senão cria um jogador. */
export function fillVacancies(state: CareerState, teamId: string, rng: Rng): void {
  const team = state.teams[teamId];
  const order: PlayerRole[] = ['IGL', 'AWP', 'Entry', 'Support', 'StarRifler', 'Lurker'];
  while (team.rosterIds.length < STARTERS) {
    const mates = rosterOf(team, state.players);
    const missing = order.find((role) => !mates.some((p) => p.role === role)) ?? 'StarRifler';
    const level = mates.length > 0 ? average(mates.map((p) => p.ovr)) : 66;
    const agent = state.freeAgentIds.map((id) => state.players[id])
      .filter((p) => p.role === missing && p.region === team.region && Math.abs(p.ovr - level) <= 8)
      .sort((a, b) => b.ovr - a.ovr)[0];
    const player = agent ?? fictionalPlayer({
      id: newId(state, 'gen'), region: team.region, role: missing, targetOvr: Math.round(level - rng.float(0, 4)), age: rng.int(18, 24),
      season: state.season, usedNicks: usedNicks(state), rng,
    });
    state.players[player.id] = player;
    state.freeAgentIds = state.freeAgentIds.filter((id) => id !== player.id);
    player.contract.endSeason = state.season + 1;
    team.rosterIds.push(player.id);
    introduce(state, player.id, rng);
  }
}

/** (rascunho) Garante 5 titulares ao usuário: sobe a base e, em último caso, contrata um stand-in barato. */
export function ensureUserFive(state: CareerState, rng: Rng): string[] {
  const team = userTeam(state);
  const arrivals: string[] = [];
  while (team.rosterIds.length < STARTERS) {
    const prospect = [...state.academy].sort((a, b) => state.players[b.playerId].ovr - state.players[a.playerId].ovr)[0];
    if (prospect) {
      moveUp(state, prospect.playerId, rng);
      arrivals.push(prospect.playerId);
    } else {
      fillVacancies(state, team.id, rng);
      arrivals.push(...team.rosterIds.slice(-1));
    }
  }
  if (arrivals.length > 0) refreshFinances(team, state.players);
  return arrivals;
}

/** (rascunho) Venda do usuário para um time da IA. Quem perde a vaga lá vira free agent. */
export function sellPlayer(state: CareerState, playerId: string, toTeamId: string, fee: number, rng: Rng): void {
  const team = userTeam(state);
  const buyer = state.teams[toTeamId];
  const player = state.players[playerId];
  if (!team.rosterIds.includes(playerId) || !buyer || buyer.id === team.id) return;
  team.rosterIds = team.rosterIds.filter((id) => id !== playerId);
  const mates = rosterOf(buyer, state.players);
  const displaced = mates.filter((p) => p.role === player.role).sort((a, b) => a.ovr - b.ovr)[0] ?? [...mates].sort((a, b) => a.ovr - b.ovr)[0];
  buyer.rosterIds = buyer.rosterIds.map((id) => (id === displaced.id ? playerId : id));
  buyer.budget -= fee;
  state.freeAgentIds.push(displaced.id);
  player.contract.endSeason = state.season + 1;
  bookMoney(state, `Venda de ${player.nick}`, fee);
  introduce(state, playerId, rng);
  ensureUserFive(state, rng);
  refreshFinances(team, state.players);
  pushPost(state, { outlet: 'HLTV', sentiment: 'neutral', weight: 4, text: `Oficial: ${buyer.name} paga ${money(fee)} e tira ${player.nick} do ${team.name}.` });
}

/** Dispensa um jogador pagando dois meses de salário. O elenco nunca pode ficar com menos de 5. */
export function releasePlayer(state: CareerState, playerId: string): ActionResult {
  const team = userTeam(state);
  const player = state.players[playerId];
  if (!team.rosterIds.includes(playerId)) return refuse(state, 'Esse jogador não é do seu elenco.');
  if (team.rosterIds.length <= STARTERS) return refuse(state, 'Você precisa de um substituto antes de dispensar.');
  const { draft } = draftOf(state, (d) => {
    const own = userTeam(d);
    own.rosterIds = own.rosterIds.filter((id) => id !== playerId);
    d.freeAgentIds.push(playerId);
    bookMoney(d, `Rescisão de ${player.nick}`, -player.contract.salary * 2);
    // Amigos sentem a saída.
    for (const mate of userRoster(d)) bumpPlayer(mate, 'morale', (mate.relationships[playerId] ?? 0) >= 40 ? -8 : -1);
    refreshFinances(own, d.players);
    pushPost(d, { outlet: 'Dust2BR', sentiment: 'negative', weight: 2, text: `${own.name} encerra o vínculo com ${player.nick}, que fica livre no mercado.` });
  });
  return { state: draft, ok: true, message: `${player.nick} foi dispensado.` };
}

export function swapStarter(state: CareerState, starterId: string, benchId: string): ActionResult {
  const ids = userTeam(state).rosterIds;
  const starter = ids.indexOf(starterId);
  const bench = ids.indexOf(benchId);
  if (starter < 0 || starter >= STARTERS || bench < STARTERS) return refuse(state, 'Escolha um titular e um reserva.');
  const { draft } = draftOf(state, (d) => {
    const roster = userTeam(d).rosterIds;
    [roster[starter], roster[bench]] = [roster[bench], roster[starter]];
    bumpPlayer(d.players[starterId], 'morale', -8 - Math.max(0, d.players[starterId].ego - 60) * 0.2);
    bumpPlayer(d.players[benchId], 'morale', 8);
  });
  return { state: draft, ok: true, message: `${state.players[benchId].nick} assume a vaga de ${state.players[starterId].nick}.` };
}

/** (rascunho) Troca entre dois times da IA: o mais forte leva o melhor da função. Mantém os elencos em 5. */
export function aiTransferRumble(state: CareerState, rng: Rng): boolean {
  const others = state.rankingIds.filter((id) => id !== state.userTeamId);
  const buyer = state.teams[others[rng.int(0, Math.floor(others.length / 2))]];
  const upgrades = others.filter((id) => state.teams[id].worldRank > buyer.worldRank && state.teams[id].region === buyer.region)
    .flatMap((id) => startersOf(state.teams[id], state.players).map((player) => ({ player, seller: state.teams[id] })))
    .flatMap(({ player, seller }) => {
      const current = startersOf(buyer, state.players).find((p) => p.role === player.role);
      return current && player.ovr > current.ovr ? [{ player, seller, current }] : [];
    });
  if (upgrades.length === 0) return false;
  const deal = rng.pick(upgrades);
  buyer.rosterIds = buyer.rosterIds.map((id) => (id === deal.current.id ? deal.player.id : id));
  deal.seller.rosterIds = deal.seller.rosterIds.map((id) => (id === deal.player.id ? deal.current.id : id));
  for (const team of [buyer, deal.seller]) team.chemistry = clamp(Math.round((team.chemistry + chemistryTarget(startersOf(team, state.players))) / 2) - 4);
  introduce(state, deal.player.id, rng);
  introduce(state, deal.current.id, rng);
  pushPost(state, {
    outlet: 'HLTV', sentiment: 'neutral', weight: 2,
    text: `Dança das cadeiras: ${buyer.name} contrata ${deal.player.nick} e envia ${deal.current.nick} para ${deal.seller.name}.`,
  });
  return true;
}

// ═════════════════════════ Academy ═════════════════════════

export const ACADEMY_LIMIT = 6;
export const TRYOUT_COST = 8_000;

/** (rascunho) Novos garotos de 16 a 18 anos. O potencial é sorteado com cauda longa: joia é raridade. */
export function recruitProspects(state: CareerState, region: Region, count: number, rng: Rng): AcademyProspect[] {
  const created: AcademyProspect[] = [];
  const roles: PlayerRole[] = ['Entry', 'AWP', 'StarRifler', 'Lurker', 'Support', 'IGL'];
  for (let i = 0; i < count && state.academy.length < ACADEMY_LIMIT; i++) {
    const targetOvr = rng.int(50, 62);
    const ceiling = clamp(Math.round(70 + rng.next() ** 2.2 * 28), targetOvr + 4, 98);
    const player = fictionalPlayer({
      id: newId(state, 'aca'), region, role: roles[rng.weighted([3, 2.5, 3, 2, 2, 1])], targetOvr, age: rng.int(16, 18),
      upside: ceiling - targetOvr, season: state.season, usedNicks: usedNicks(state), rng,
    });
    player.contract = { salary: 400, buyout: 15_000, endSeason: state.season + 2, promisedRole: player.role, majorBonus: 0 };
    state.players[player.id] = player;
    const prospect: AcademyProspect = {
      playerId: player.id, joinedSeason: state.season, joinedWeek: state.week, uncertainty: 1, readiness: rng.int(10, 35),
      potentialRange: foggedRange(player.potential, 1, FOG_WIDTH * 1.4, `${player.id}:potential`),
    };
    state.academy.push(prospect);
    userTeam(state).academyIds.push(player.id);
    created.push(prospect);
  }
  return created;
}

/** Peneira paga em uma região. */
export function holdTryouts(state: CareerState, region: Region): ActionResult {
  if (state.academy.length >= ACADEMY_LIMIT) return refuse(state, 'A academy está cheia. Promova ou libere alguém.');
  if (userTeam(state).budget < TRYOUT_COST) return refuse(state, `A peneira custa ${money(TRYOUT_COST)}.`);
  const { draft, value } = draftOf(state, (d, rng) => {
    bookMoney(d, `Peneira: ${REGION_NAMES[region]}`, -TRYOUT_COST);
    const found = recruitProspects(d, region, 3, rng);
    refreshFinances(userTeam(d), d.players);
    return found.length;
  });
  return { state: draft, ok: true, message: `${value} garoto(s) aprovados na peneira de ${REGION_NAMES[region]}.` };
}

/** (rascunho) Uma semana de base: evolui, revela o potencial e aproxima da estreia. */
export function advanceAcademy(state: CareerState, rng: Rng): void {
  for (const prospect of state.academy) {
    const player = state.players[prospect.playerId];
    const drive = (player.professionalism + player.ambition) / 140;
    if (player.ovr < player.potential && rng.chance(0.3 * drive)) {
      for (const key of SKILL_KEYS) if (rng.chance(0.7)) player[key] = clamp(player[key] + 1, 1, 99);
      refreshPlayer(player);
    }
    prospect.readiness = Math.round(clamp(prospect.readiness + rng.float(1.5, 4.5) * drive));
    prospect.uncertainty = Math.max(0, prospect.uncertainty - 0.05);
    prospect.potentialRange = foggedRange(player.potential, prospect.uncertainty, FOG_WIDTH * 1.4, `${player.id}:potential`);
  }
}

/** (rascunho) Tira da base e coloca no elenco. Com `replaceId`, assume a vaga e manda o titular para o banco. */
export function moveUp(state: CareerState, prospectId: string, rng: Rng, replaceId?: string): void {
  const team = userTeam(state);
  const prospect = state.academy.find((a) => a.playerId === prospectId);
  if (!prospect) return;
  state.academy = state.academy.filter((a) => a !== prospect);
  team.academyIds = team.academyIds.filter((id) => id !== prospectId);
  const player = state.players[prospectId];
  player.contract = {
    salary: Math.max(1_000, roundTo(expectedSalary(player) * 0.7, 100)), buyout: roundTo(marketValue(player) * 1.5, 1000),
    endSeason: state.season + 2, promisedRole: player.role, majorBonus: 2_000,
  };
  // Subir cedo demais pesa: o garoto chega nervoso.
  player.morale = clamp(62 + prospect.readiness * 0.3);
  player.form = clamp(35 + prospect.readiness * 0.3);
  const slot = replaceId ? team.rosterIds.indexOf(replaceId) : -1;
  if (slot >= 0) {
    team.rosterIds.splice(slot, 1, prospectId);
    team.rosterIds.push(replaceId as string);
    bumpPlayer(state.players[replaceId as string], 'morale', -14);
  } else {
    team.rosterIds.push(prospectId);
  }
  introduce(state, prospectId, rng);
  refreshFinances(team, state.players);
  pushPost(state, { outlet: 'Dust2BR', sentiment: 'positive', weight: 2, text: `Da base para o principal: ${player.nick}, ${player.age} anos, sobe no ${team.name}.` });
}

export function promoteProspect(state: CareerState, prospectId: string, replaceId?: string): ActionResult {
  const team = userTeam(state);
  if (!state.academy.some((a) => a.playerId === prospectId)) return refuse(state, 'Esse garoto não está na academy.');
  if (team.rosterIds.length >= MAX_ROSTER) return refuse(state, 'Elenco cheio: dispense alguém antes.');
  if (replaceId !== undefined && !team.rosterIds.slice(0, STARTERS).includes(replaceId)) return refuse(state, 'O substituído precisa ser titular.');
  const { draft } = draftOf(state, (d, rng) => moveUp(d, prospectId, rng, replaceId));
  return { state: draft, ok: true, message: `${state.players[prospectId].nick} agora é do time principal.` };
}
