// A carreira que começa sem time: o prazo, quem já veio, o dia em que os cinco fecham e o que o clube reconquista depois.
import { COMEBACK, dormantOrg } from '../../../data/dormantOrgs.ts';
import type { ComebackTemper, DormantOrg } from '../../../data/dormantOrgs.ts';
import { PLAYER_ROLES } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { SEASON_CALENDAR, SEASON_WEEKS } from '../../../data/tournaments.ts';
import type { PlayerRole } from '../../../types.ts';
import ptBR from '../../../i18n/locales/pt-BR.ts';
import { formatMoneyK } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { postFan } from '../../immersion/backstagePhone.ts';
import { closeGoal, createBoardroom, goalBaseK, GOAL_LIMIT } from '../board.ts';
import { cameTogether, lineOrigin } from '../depth/lineDeal.ts';
import { getDepth, hash01, withDepth } from '../depth/state.ts';
import { startingChemistry } from '../depth/teamBond.ts';
import { tell } from '../news.ts';
import { absWeek, clubById, ensureFiveStarters, getUserClub, isBuilding, mean, noteChemistry, pushInbox, rngFor, shiftBoard, startersOf, syncFinances, updateClub, weekOfYear } from '../shared.ts';
import type { ComebackMark, FmCareerState, FmFounder, FmRebuild, SponsorGoal } from '../types.ts';
import { BIG_NAME, wereMates } from './will.ts';

export const LINE_SIZE = 5;
/** Semanas para fechar os cinco, contando a da abertura. */
export const BUILD_WEEKS = 6;
/** Jovens chamados às pressas que ainda deixam a meta do conselho valer. */
const YOUTH_ALLOWED = 2;
/** Quem entrou por falta de gente leva isto no id. */
const RUSHED = 'base-';
const COUNCIL = 'Conselho do clube';
/** O pedido de quem criou o clube agora: sem passado, sem pressa. */
const NEW_RANK = 80;

type Temper = ComebackTemper | 'NOVA';
const temperOf = (org: DormantOrg | undefined): Temper => org?.temper ?? 'NOVA';
const raised = (rank: number) => Math.round(rank * 0.6 / 5) * 5;
/** A posição que o conselho quer ver em duas temporadas. Se os donos pagaram parte da line, ela sobe. */
export const askedRank = (rebuild: FmRebuild, backed = !!rebuild.backedK): number => {
  const org = dormantOrg(rebuild.orgId);
  const rank = org ? COMEBACK[org.temper].rank : NEW_RANK;
  return backed ? raised(rank) : rank;
};

// ─── Textos ──────────────────────────────────────────────────────────────────

const CATALOG: Record<string, string> = ptBR;
type Words = Record<string, string | number>;
/** A frase em português, como o motor guarda. A tela acha a tradução por ela. */
export const orgText = (key: string, words: Words = {}): string => CATALOG[`data.org.${key}`].replace(/\{(\w+)\}/g, (_, k: string) => String(words[k]));
const versions = (key: string): string[] => { const all: string[] = []; for (let i = 1; CATALOG[`data.org.${key}.${i}`]; i++) all.push(`${key}.${i}`); return all; };
/** As versões da frase, começando por uma que muda de carreira para carreira. A imprensa pega a primeira que ainda não saiu. */
function telling(state: FmCareerState, key: string, words: Words): string[] {
  const all = versions(key).map((k) => orgText(k, words));
  const at = Math.floor(hash01(`${state.matchSalt ?? ''}-${state.userClubId}-${key}-${state.season}-${state.week}`) * all.length) % all.length;
  return [...all.slice(at), ...all.slice(0, at)];
}
const names = (list: readonly { nick: string }[]) => list.map((p) => p.nick).join(', ');

type News = { weight: 1 | 2 | 3; rumor?: boolean; clubIds?: string[]; star?: { nick: string; clubId: string | null }; mood?: 'BOM' | 'RUIM' | 'NEUTRO'; day?: number };
function publish(state: FmCareerState, [headline, ...others]: string[], lines: (string | false | null | undefined)[], { weight, rumor, clubIds = [], star, mood = 'NEUTRO', day }: News): FmCareerState {
  const [lead, ...paragraphs] = lines.filter((x): x is string => !!x);
  return tell(state, {
    kind: rumor ? 'MERCADO' : 'EDITORIAL', weight, trust: rumor ? 'APURACAO' : 'OFICIAL', clubIds: [state.userClubId, ...clubIds], ...(star && { star }), headline, others, lead, paragraphs,
  }, mood, day);
}

/** Um torcedor comenta, com uma frase que ele ainda não disse nesta volta. */
function fan(state: FmCareerState, key: string, words: Words = {}): FmCareerState {
  const said = state.rebuild!.said ?? [];
  const free = versions(`fa.${key}`).filter((k) => !said.includes(k));
  if (!free.length) return state;
  const rng = rngFor(state, `volta-${key}-${said.length}`);
  const pick = free[Math.floor(rng() * free.length)];
  const phone = postFan(state.immersion.phone, state, orgText(pick, words), rng);
  return { ...state, immersion: { ...state.immersion, phone }, rebuild: { ...state.rebuild!, said: [...said, pick] } };
}
const board = (state: FmCareerState, key: string, words: Words = {}, subject = orgText(`${key}.s`)): FmCareerState =>
  pushInbox(state, { from: 'DIRETORIA', senderName: COUNCIL, subject, body: orgText(key, words), link: 'MERCADO', choices: [] });

// ─── Abertura ────────────────────────────────────────────────────────────────

const goal = (state: FmCareerState, draft: Pick<SponsorGoal, 'id' | 'kind' | 'label' | 'target' | 'deadlineAbsWeek' | 'progress' | 'confidenceReward' | 'confidencePenalty'> & { months: number }): SponsorGoal => {
  const { months, ...rest } = draft;
  return { ...rest, season: state.season, sponsor: COUNCIL, samples: 0, status: 'ATIVA', rewardK: goalBaseK(state) * months, arcId: draft.id };
};

/** O primeiro dia sem ninguém: a conta que ficou, o pedido do conselho, a notícia da volta e a torcida que lembra. */
export function openRebuild(input: FmCareerState, orgId: string | null): FmCareerState {
  const org = dormantOrg(orgId);
  const temper = temperOf(org);
  const terms = org && COMEBACK[org.temper];
  const club = getUserClub(input);
  const since = absWeek(input);
  const rebuild: FmRebuild = { orgId, since, due: since + BUILD_WEEKS - 1, signed: [], told: [] };
  const due = weekOfYear(rebuild.due), rank = askedRank(rebuild);
  let state: FmCareerState = { ...input, rebuild };
  if (terms) {
    state = shiftBoard({ ...state, hltv: { ...state.hltv, fanSupport: terms.fans } }, terms.board - state.board.confidence);
    if (terms.debt) state = withDepth(state, { debts: [{ id: 'volta', playerNick: orgText('divida'), clubId: '', perMonthK: terms.debt.monthK, monthsLeft: terms.debt.months }] });
  }
  // Metas de jogo só com time: até lá o conselho pede uma coisa só.
  state = { ...state, boardroom: { ...state.boardroom, goals: [goal(state, {
    id: 'linha', kind: 'LINHA', label: orgText('meta.linha', { a: due }), target: LINE_SIZE, progress: 0, deadlineAbsWeek: rebuild.due, confidenceReward: 6, confidencePenalty: 6, months: 1,
  })] } };
  const [best] = org?.feats ?? [];
  state = publish(state, telling(state, `volta.${temper}`, { a: club.name }), [
    org ? orgText('voltaLead', { a: org.left, b: due }) : orgText('novaLead', { a: due }),
    best && orgText(`memoria.${best.place}`, { a: best.event, b: best.year }),
    orgText('caixa', { a: formatMoneyK(club.balanceK), b: rank }), terms?.debt && orgText('conta', { a: formatMoneyK(terms.debt.monthK), b: terms.debt.months }),
  ], { weight: 3, mood: 'BOM', day: 0 });
  if (best?.place === 1) state = fan(state, 'titulo', { a: best.event, b: best.year });
  state = fan(fan(state, org ? 'volta' : 'nova', { a: club.name }), org ? 'volta' : 'nova', { a: club.name });
  state = pushInbox(state, {
    from: 'TECNICO', senderName: state.staff.find((m) => m.role === 'ASSISTENTE_TATICO')?.name ?? 'Assistente técnico', subject: orgText('como.s'), body: orgText('como'), link: 'MERCADO', choices: [],
  });
  return board(state, `carta.${temper}`, { a: formatMoneyK(club.balanceK), b: rank, c: due, ...(terms?.debt && { d: formatMoneyK(terms.debt.monthK), e: terms.debt.months }) });
}

// ─── Leitura ─────────────────────────────────────────────────────────────────

/** Funções que ninguém do elenco cobre. */
export const openRoles = (club: RealClub): PlayerRole[] => PLAYER_ROLES.filter((r) => !club.players.some((p) => p.role === r));
const isRushed = (club: RealClub, p: Pick<RealPlayer, 'id'>) => p.id.startsWith(`youth-${club.id}-${RUSHED}`);

export interface LineSlot { role: PlayerRole; player: RealPlayer | null; /** Joga ali sem ser a função dele. */ off?: true }
/** As cinco vagas na ordem das funções. Quem repete função senta na que sobrou. */
export function lineSlots(club: RealClub): LineSlot[] {
  const left = [...club.players];
  const slots = PLAYER_ROLES.map((role): LineSlot => {
    const at = left.findIndex((p) => p.role === role);
    return { role, player: at < 0 ? null : left.splice(at, 1)[0] };
  });
  return slots.map((s) => (s.player || !left.length ? s : { ...s, player: left.shift()!, off: true as const }));
}

/** Semanas que ainda dá para usar, contando a de hoje. */
export const weeksLeft = (state: FmCareerState): number => (state.rebuild ? Math.max(0, state.rebuild.due - absWeek(state) + 1) : 0);

// ─── O dia a dia ─────────────────────────────────────────────────────────────

/** A função que mais faz falta: sem capitão, é ele; depois a AWP. */
const URGENT: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'ANCHOR', 'LURKER'];
/** A vaga que a imprensa cobra hoje. Frase que já saiu não volta: null quando não há nada novo a dizer. */
function gapLine(state: FmCareerState): string | null {
  const open = openRoles(getUserClub(state));
  const told = new Set(state.hltv.articles.flatMap((a) => [a.lead, ...(a.paragraphs ?? [])]));
  return URGENT.filter((r) => open.includes(r)).map((r) => orgText(`falta.${r}`)).find((line) => !told.has(line)) ?? null;
}
const isFounderOf = (p: RealPlayer) => (f: FmFounder) => f.id === p.id;

/** O laço de verdade entre quem chega e quem já veio. */
function tieLine(signed: readonly FmFounder[], player: RealPlayer, clubName: string | null): string | null {
  const mate = clubName && signed.find((f) => wereMates(f.id, player.id) && f.from === clubName);
  if (mate) return orgText('mesmoTime', { a: player.nick, b: mate.nick, c: clubName });
  const same = signed.find((f) => f.nation === player.nationality && f.id !== player.id);
  return same ? orgText('mesmoPais', { a: player.nick, b: same.nick }) : null;
}

/** Conversa que começou ou acabou desde a última olhada. */
function tellTables(input: FmCareerState): FmCareerState {
  let state = input;
  const talks = getDepth(state).tables.filter((x) => x.kind !== 'VENDA' && x.kind !== 'RENOVACAO');
  for (const table of [...talks].reverse()) {
    const { told, signed, due } = state.rebuild!;
    const club = getUserClub(state);
    const from = clubById(state, table.clubId);
    const player = from?.players.find((p) => p.id === table.playerId) ?? state.freeAgents.find((p) => p.id === table.playerId);
    const mark = (id: string, next: FmCareerState): FmCareerState => ({ ...next, rebuild: { ...next.rebuild!, told: [id, ...next.rebuild!.told].slice(0, 60) } });
    const about = { a: club.name, b: table.playerNick, c: from?.name ?? '' };
    const side = { clubIds: from ? [from.id] : [], star: { nick: table.playerNick, clubId: from?.id ?? null } };
    if (table.status === 'ROMPIDA') {
      if (told.includes(`${table.id}-nao`)) continue;
      state = mark(`${table.id}-nao`, publish(state, telling(state, 'nao', about), [orgText('vagas', { a: LINE_SIZE - signed.length, b: weekOfYear(due) })], { weight: 2, ...side, mood: 'RUIM' }));
      state = fan(state, 'nao', { a: table.playerNick });
    } else if ((table.status === 'ABERTA' || table.status === 'ACORDO') && player && !told.includes(table.id)) {
      const n = signed.length;
      state = mark(table.id, publish(state, telling(state, from ? 'sonda' : 'sondaLivre', about), [
        n === LINE_SIZE - 1 ? orgText('sondaLead.4') : orgText(`sondaLead.${Math.min(n, 2)}`, { a: names(signed) }),
        tieLine(signed, player, from?.name ?? null), openRoles(club).includes(player.role) && orgText('vagaDele', { a: player.role }),
      ], { weight: 2, rumor: true, ...side }));
    }
  }
  return state;
}

/** O quinto assinou: há time. O conselho troca o pedido, o treino abre e o clube volta a poder se inscrever. */
function finish(input: FmCareerState, rushed: boolean): FmCareerState {
  const club = getUserClub(input);
  const five = new Set([...club.players].slice(0, LINE_SIZE).map((p) => p.id));
  let state = updateClub(input, club.id, (c) => {
    const open = { ...c };
    delete open.building;
    return { ...open, players: c.players.map((p) => ({ ...p, isStarter: five.has(p.id) })) };
  });
  const chemistry = startingChemistry(club.players, (a, b) => wereMates(a.id, b.id) || cameTogether(state, a.id, b.id));
  state = { ...noteChemistry(state, chemistry - state.chemistry, 'CHEGADA', names(club.players)), chemistry, rebuild: { ...state.rebuild!, done: absWeek(state) } };
  const line = state.boardroom.goals.find((g) => g.kind === 'LINHA' && g.status === 'ATIVA');
  if (line) state = closeGoal(state, { ...line, progress: LINE_SIZE }, club.players.filter((p) => isRushed(club, p)).length <= YOUTH_ALLOWED);
  const rank = askedRank(state.rebuild!);
  const fresh = createBoardroom(state);
  const back = goal(state, {
    id: 'volta', kind: 'TOP_VRS', label: orgText('meta.volta', { a: rank }), target: rank, progress: club.vrsRank, deadlineAbsWeek: (state.season + 1) * SEASON_WEEKS, confidenceReward: 12, confidencePenalty: 8, months: 4,
  });
  state = { ...state, boardroom: { ...fresh, notes: state.boardroom.notes, goals: [back, ...fresh.goals, ...state.boardroom.goals].slice(0, GOAL_LIMIT) } };
  return board(syncFinances(state), rushed ? 'prazo' : 'pronto');
}

const levelNear = (state: FmCareerState, rank: number) =>
  Math.round(mean(state.clubs.filter((c) => c.id !== state.userClubId && Math.abs(c.vrsRank - rank) <= 4).flatMap(startersOf).map((p) => p.overall)));

/** Alguém assinou: o portal conta quantos faltam, e a torcida reage. */
function tellFounder(input: FmCareerState, player: RealPlayer, founder: FmFounder, count: number): FmCareerState {
  const { signed } = input.rebuild!;
  const club = getUserClub(input);
  const words = { a: club.name, b: player.nick };
  const last = count >= LINE_SIZE;
  const big = player.overall >= BIG_NAME && !signed.some((f) => f.id !== player.id && f.overall >= BIG_NAME);
  const rank = askedRank(input.rebuild!);
  const home = !founder.from && !getDepth(input).arrivals.some((a) => a.playerId === player.id);
  let state = publish(input, telling(input, `assina.${Math.min(count, LINE_SIZE)}`, words), [
    last ? orgText('cinco', { a: names(club.players) }) : gapLine(input),
    home ? orgText('daBase', { a: player.nick }) : tieLine(signed.filter((f) => f.id !== player.id), player, founder.from),
    big && !last && orgText('nomeGrande', { a: player.nick }),
    last && orgText('nivel', { a: Math.round(mean(club.players.map((p) => p.overall))), b: rank, c: levelNear(input, rank) }),
  ], { weight: last || big ? 3 : 2, star: { nick: player.nick, clubId: club.id }, mood: 'BOM' });
  state = fan(state, big ? 'grande' : home ? 'base' : 'nome', { a: player.nick });
  state = { ...state, hltv: shiftFans(state.hltv, big ? 3 : 1) };
  return last ? fan(state, 'cinco', { a: names(club.players) }) : state;
}

const founderOf = (state: FmCareerState, p: RealPlayer): FmFounder => {
  const from = getDepth(state).arrivals.find((a) => a.playerId === p.id);
  return { id: p.id, nick: p.nick, nation: p.nationality, overall: p.overall, from: lineOrigin(state, p.id) ?? (from && from.kind !== 'LIVRE' ? from.fromName : null), week: absWeek(state) };
};

/**
 * Põe a história em dia com o elenco. Pode ser chamada a qualquer hora e quantas vezes for: cada fato entra uma vez.
 * O quinto nome fecha a montagem.
 */
export function syncRebuild(input: FmCareerState): FmCareerState {
  if (!input.rebuild) return input;
  if (!isBuilding(input)) return checkMarks(input);
  const here = getUserClub(input).players;
  let state = input;
  const kept = state.rebuild!.signed.filter((f) => here.some((p) => p.id === f.id));
  const fresh = here.filter((p) => !kept.some(isFounderOf(p)));
  if (kept.length !== state.rebuild!.signed.length) state = { ...state, rebuild: { ...state.rebuild!, signed: kept } };
  if (fresh.length || here.some((p) => !p.isStarter)) state = updateClub(state, state.userClubId, (c) => ({ ...c, players: c.players.map((p) => ({ ...p, isStarter: true })) }));
  // Quem veio num pacote já virou notícia na compra: entra todo mundo de uma vez.
  const pack = fresh.filter((p) => lineOrigin(state, p.id));
  if (pack.length) {
    state = { ...state, rebuild: { ...state.rebuild!, signed: [...state.rebuild!.signed, ...pack.map((p) => founderOf(state, p))] } };
    if (state.rebuild!.signed.length >= LINE_SIZE) state = fan(state, 'cinco', { a: names(here) });
  }
  // Um por um, para a notícia de cada nome contar quem já estava lá.
  for (const p of fresh.filter((x) => !pack.includes(x))) {
    const founder = founderOf(state, p);
    const signed = [...state.rebuild!.signed, founder];
    const shown = { ...state, rebuild: { ...state.rebuild!, signed } };
    state = tellFounder(shown, p, founder, signed.length);
  }
  const { signed } = state.rebuild!;
  state = { ...state, boardroom: { ...state.boardroom, goals: state.boardroom.goals.map((g) => (g.kind === 'LINHA' && g.status === 'ATIVA' && g.progress !== signed.length ? { ...g, progress: signed.length } : g)) } };
  return signed.length >= LINE_SIZE ? finish(state, false) : tellTables(state);
}

/** Fecha as vagas que sobraram com jovens da base. A saída que sempre existe: nenhum deles recusa. */
export function completeWithYouths(input: FmCareerState): FmCareerState {
  if (!input.rebuild || !isBuilding(input)) return input;
  const before = getUserClub(input).players.length;
  const open = { ...getUserClub(input) };
  delete open.building;
  const { players } = ensureFiveStarters({ ...open, players: open.players.map((p) => ({ ...p, isStarter: true })) }, `${RUSHED}${absWeek(input)}`);
  const called = players.slice(before);
  let state = updateClub(input, input.userClubId, (c) => ({ ...c, players }));
  state = { ...state, rebuild: { ...state.rebuild!, signed: [...state.rebuild!.signed, ...called.map((p) => founderOf(state, p))] } };
  state = publish(state, telling(state, 'completa', { a: open.name }), [
    orgText('completaLead', { a: called.length }), orgText('cinco', { a: names(players) }),
    orgText('nivel', { a: Math.round(mean(players.map((p) => p.overall))), b: askedRank(state.rebuild!), c: levelNear(state, askedRank(state.rebuild!)) }),
  ], { weight: 3 });
  return finish(fan(state, 'base'), true);
}

/** Segunda-feira, antes de as inscrições saírem: o prazo que venceu e a semana que passou em branco. */
export function rebuildMonday(input: FmCareerState): FmCareerState {
  const state = syncRebuild(input);
  if (!state.rebuild || !isBuilding(state)) return state;
  const { due, signed } = state.rebuild;
  const now = absWeek(state);
  if (now > due) return completeWithYouths(state);
  const club = getUserClub(state);
  const lines = [orgText('vagas', { a: LINE_SIZE - signed.length, b: weekOfYear(due) }), gapLine(state)];
  if (now === due) return fan(publish(state, [orgText('ultima', { a: club.name })], lines, { weight: 3, day: 0 }), 'parada');
  if (signed.some((f) => f.week === now - 1)) return state;
  return fan(publish(state, telling(state, `parada.${Math.min(1, signed.length)}`, { a: club.name }), lines, { weight: 2, day: 0 }), 'parada');
}

// ─── Depois dos cinco ────────────────────────────────────────────────────────

const EVENTS = new Map(SEASON_CALENDAR.flatMap((w) => w.tournaments).map((t) => [t.id, t]));
/** A melhor colocação que iguala o maior feito do passado: a mesma fase ou melhor, num Major se foi num Major, num evento de arena se não foi. */
function matchedFeat(state: FmCareerState, org: DormantOrg): string | null {
  const [best] = org.feats;
  if (!best.place) return null;
  return state.matchHistory.find((m) => {
    const event = EVENTS.get(m.tournamentId);
    return !!m.place && m.place[1] <= best.place && !!event && (best.major ? event.kind === 'MAJOR' && event.majorStage === 'LEGENDS' : event.lan && event.tier <= 2);
  })?.tournamentName ?? null;
}

const MARK_TRUST: Record<ComebackMark, number> = { TOPO: 8, MAJOR: 8, AUGE: 14 };
const MARK_FANS: Record<ComebackMark, number> = { TOPO: 5, MAJOR: 8, AUGE: 15 };
function mark(state: FmCareerState, code: ComebackMark, title: string, lead: string): FmCareerState {
  const told = publish(state, [title], [lead], { weight: 3, mood: 'BOM' });
  const next = shiftBoard({ ...told, hltv: shiftFans(told.hltv, MARK_FANS[code]), rebuild: { ...told.rebuild!, marks: [...(told.rebuild!.marks ?? []), code] } }, MARK_TRUST[code]);
  return pushInbox(next, { from: 'DIRETORIA', senderName: COUNCIL, subject: title, body: orgText('marca', { a: MARK_TRUST[code] }), choices: [] });
}

/** A estreia e o que o clube vai reconquistando. Cada marco sai uma vez. */
function checkMarks(input: FmCareerState): FmCareerState {
  let state = input;
  const { orgId, since } = state.rebuild!;
  const org = dormantOrg(orgId);
  const club = getUserClub(state);
  const first = state.matchHistory.at(-1);
  if (!state.rebuild!.debut && first) {
    const won = first.result === 'V';
    state = publish(state, [orgText(!org && !won ? 'estreiaNova.D' : `estreia.${first.result}`, { a: club.name, b: first.opponentName })], [
      orgText('estreiaLead', { a: `${first.scoreUser}–${first.scoreOpponent}`, b: first.tournamentName }), org ? orgText('desde', { a: org.left }) : orgText('historico'),
    ], { weight: 3, mood: won ? 'BOM' : 'NEUTRO' });
    state = fan({ ...state, rebuild: { ...state.rebuild!, debut: true } }, won ? 'vitoria' : 'derrota');
  }
  const has = (code: ComebackMark) => state.rebuild!.marks?.includes(code);
  const rank = askedRank(state.rebuild!);
  if (!has('TOPO') && state.matchHistory.length && club.vrsRank <= rank) state = mark(state, 'TOPO', orgText('TOPO', { a: club.name, b: rank }), orgText('TOPO.lead', { a: club.vrsRank }));
  const major = has('MAJOR') ? undefined : state.matchHistory.find((m) => EVENTS.get(m.tournamentId)?.kind === 'MAJOR');
  if (major) {
    state = mark(state, 'MAJOR', orgText(`MAJOR.${!org ? 0 : org.feats.some((f) => f.major) ? 1 : 2}`, { a: club.name }), orgText('MAJOR.lead', { a: major.tournamentName, b: absWeek(state) - since }));
  }
  const feat = org && !has('AUGE') ? matchedFeat(state, org) : null;
  return feat ? mark(state, 'AUGE', orgText('AUGE', { a: club.name }), orgText('AUGE.lead', { a: feat })) : state;
}
