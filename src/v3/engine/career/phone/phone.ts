// O dia do celular da Carreira: quem liga e por quê, o que fica por escrito, os comentários da rede e as histórias que duram semanas.
// Tudo sai da semente do save, do dia e dos fatos: o mesmo save conta a mesma história.
import { makeRng, shuffle, weightedIndex } from '../../../../engine/rng.ts';
import type { Rng } from '../../../../engine/rng.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { getActiveTournamentForWeek } from '../../../data/tournaments.ts';
import { clamp, hashSeed } from '../../career.ts';
import { publishArticle, shiftFans } from '../../hltv/hltvEngine.ts';
import { shiftPhone } from '../../immersion/backstagePhone.ts';
import type { PhoneMessage, SocialPost } from '../../immersion/backstagePhone.ts';
import { noteBoard } from '../board.ts';
import { rivalryHeat, shiftRivalry } from '../depth/press.ts';
import { getDepth, hash01, withDepth } from '../depth/state.ts';
import { deskLock } from '../depth/window.ts';
import { absDay, firstDayOf, getDiary, MATCH_DAY } from '../diary.ts';
import { addEffect, storyChips } from '../story/effects.ts';
import { drawKey, absWeek, benchOf, book, getUserClub, mean, shiftBoard, startersOf, updateUserPlayers, weekOfYear } from '../shared.ts';
import { bondOf, formerOf, shiftBonds } from '../story/people.ts';
import type { FmCareerState, FmMatchRecord } from '../types.ts';
import { choicesAfter, ENDINGS, fxOf, MISS_COST, readFx, SCRIPTS } from './scripts.ts';
import type { ScriptId } from './scripts.ts';
import type { ArcId, Caller, NetComment, NetThread, NetTone, PhoneArc, PhoneCall, PhoneStory, PhoneWord, StoryFacts, StoryFx } from './types.ts';
import { draftWord, factsAfter, giveWord, inCash, moneyUnit, paidElsewhere, readWord, specOf, stretchWord, tellWord, WORD_LIMIT } from './words.ts';
import type { WordNow } from './words.ts';

/** Interrupções: uma por dia e três por semana, somando ligação e rede. A terceira fica para quem liga de volta por um combinado. */
export const MAX_RINGS = 3;
const NEW_RINGS = 2;
/** Vezes por temporada que a mesma pessoa volta com a mesma notícia, e dias que ela espera um dia livre antes de escrever. */
const MAX_BACKS = 2;
const BACK_DAYS = 9;
/** O que se diz ao rival pesa em campo por estas semanas, e a frase que deu certo embala o time por outras. */
const WALL_WEEKS = 3;
const LIFT_WEEKS = 2;
/** A mesma frase, no máximo, por temporada. */
export const MAX_SAID = 2;
/** Dias em que uma mensagem ou um comentário ainda aceita resposta. */
export const OPEN_DAYS = 7;
const CALL_LIMIT = 24;
const THREAD_LIMIT = 12;
/** Manchetes de print por temporada: depois disso ninguém acha mais novidade. */
const MAX_HEADLINES = 2;
const PRINT_DAYS = 21;

const NAMES: Partial<Record<Caller, string[]>> = {
  PRES: ['Helena Duarte', 'Augusto Meirelles', 'Renata Viana', 'Cláudio Barreto', 'Sônia Prates', 'Ivo Santamaria'],
  JORN: ['Rita Falcão', 'Caio Bandeira', 'Lia Montenegro', 'Téo Vasques', 'Nina Couto', 'Davi Rezende'],
  TORC: ['Dona Cida', 'Marcão da Faixa', 'Jussara do Bumbo', 'Nando Rouco'],
  AGENTE: ['Otávio Prado'], AMI: ['Bia (lan do bairro)'], CLUBE: ['Duda', 'Samir', 'Gabi'],
};
/** Contas fictícias que voltam: seis que pegam no pé, seis que torcem e duas do outro lado. */
export const HANDLES = [
  '@zeca_do_smoke', '@reclama_cs', '@bala_perdida_99', '@prata_eterno', '@doutor_tilt', '@pausa_errada',
  '@bancada_norte', '@mira_da_lu', '@fiel_do_pistol', '@cadeira_quebrada', '@tio_da_lan', '@eco_e_fe', '@do_lado_de_la', '@plantao_rival',
];
export type NetSide = 'H' | 'F' | 'R';
const bornAs = (by: number): NetSide => (by < 6 ? 'H' : by < 12 ? 'F' : 'R');
/** De que lado a conta está hoje, contando o que o técnico já respondeu a ela. */
export const sideOf = (story: PhoneStory, by: number): NetSide => {
  const mood = story.people[by]?.mood ?? 0;
  const born = bornAs(by);
  return born === 'H' && mood >= 2 ? 'F' : born === 'F' && mood <= -2 ? 'H' : born;
};

/** De que lado a conta falou neste comentário: ela pode ter mudado depois. */
export const commentSide = ({ k }: Pick<NetComment, 'k'>): NetSide => (/_F$|^m\.(fan|pal)$/.test(k) ? 'F' : k.endsWith('_R') ? 'R' : 'H');

/** Quantas frases cada grupo tem no catálogo. Um teste confere com os dez idiomas. */
export const POOLS: Record<string, number> = {
  'c.WIN_F': 7, 'c.WIN_H': 7, 'c.LOSS_F': 7, 'c.LOSS_H': 7, 'c.TITLE_F': 3, 'c.TITLE_H': 2, 'c.OUT_F': 3, 'c.OUT_H': 3, 'c.RUN_F': 2, 'c.RUN_H': 3,
  'c.UPSET_F': 3, 'c.STAR_F': 3, 'c.ANY_F': 5, 'c.ANY_H': 7, 'c.RIVAL_R': 7,
  'c.LINE_F': 3, 'c.LINE_H': 3, 'c.SOLD_F': 2, 'c.SOLD_H': 3,
  'a.PAZ_H': 16, 'a.IRONIA_H': 16, 'a.XINGA_H': 16, 'a.PAZ_F': 8, 'a.IRONIA_F': 8, 'a.XINGA_F': 8,
  'r.PAZ_H_G': 8, 'r.PAZ_H_B': 8, 'r.IRONIA_H_G': 8, 'r.IRONIA_H_B': 8, 'r.XINGA_H_G': 8, 'r.XINGA_H_B': 8, 'r.PAZ_F': 8, 'r.IRONIA_F': 8, 'r.XINGA_F': 8,
  'm.fan': 5, 'm.hate': 5, 'm.print': 6, 'm.pal': 4, pile: 8, back: 4, wrote: 4,
};

// ─── Guardar e ler ───────────────────────────────────────────────────────────

const blank = (season: number): PhoneStory => ({ nextId: 1, calls: [], threads: [], people: {}, used: { season, lines: {}, said: {}, rude: 0, prints: 0 }, seen: {}, rings: { week: 0, n: 0, day: -1 } });
/** O celular que já existia entra na conta: o que ele disse nesta temporada também cansa. */
function firstStory(state: FmCareerState): PhoneStory {
  const d = blank(state.season);
  const { posts, messages } = state.immersion.phone;
  for (const x of phoneTexts(posts.filter((p) => p.season === state.season), messages.filter((m) => m.season === state.season))) count(d, x);
  return d;
}
/** Cópia para mexer à vontade. Temporada nova zera a conta das frases. */
function draftOf(state: FmCareerState): PhoneStory {
  const { story } = state.immersion.phone;
  const d = story ? structuredClone(story) : firstStory(state);
  if (d.used.season !== state.season) d.used = blank(state.season).used;
  return d;
}
/** Carreira que acabou de nascer ainda não tem celular. */
export const storyOf = (state: FmCareerState): PhoneStory => (state.immersion as FmCareerState['immersion'] | undefined)?.phone.story ?? blank(state.season);
const keep = (state: FmCareerState, story: PhoneStory): FmCareerState => ({
  ...state, immersion: { ...state.immersion, phone: { ...state.immersion.phone, story: { ...story, calls: story.calls.slice(0, CALL_LIMIT), threads: story.threads.slice(0, THREAD_LIMIT) } } },
});
const salt = (state: FmCareerState) => `${state.matchSalt ?? ''}-${drawKey(state)}`;
const dice = (state: FmCareerState, topic: string, day = absDay(state)): Rng => makeRng(hashSeed(`${salt(state)}-fone-${day}-${topic}`));

/** Tira uma frase do grupo, sempre entre as que menos saíram. null: o grupo já deu o que tinha nesta temporada. */
function takeLine(d: PhoneStory, group: string, rng: Rng): number | null {
  const counts = (d.used.lines[group] ?? '').padEnd(POOLS[group], '0').split('').map(Number);
  const least = Math.min(...counts);
  if (least >= MAX_SAID) return null;
  const free = counts.flatMap((n, i) => (n === least ? [i] : []));
  const at = free[Math.floor(rng() * free.length)];
  counts[at]++;
  d.used.lines[group] = counts.join('');
  return at;
}

const keyOf = (text: string) => hashSeed(text).toString(36);
const count = (d: PhoneStory, text: string) => void (d.used.said[keyOf(text)] = (d.used.said[keyOf(text)] ?? 0) + 1);
/** As frases que cansam: a postagem, a provocação citada nela, a mensagem e a primeira resposta, que diz de que tipo ela é. */
export const phoneTexts = (posts: SocialPost[], messages: PhoneMessage[]): string[] => [
  ...posts.flatMap((p) => [p.body, ...(p.kind === 'TRETA' ? [p.body.slice(p.body.indexOf('“') + 1, -1)] : [])]),
  ...messages.flatMap((m) => [m.body, ...(m.replies[0] ? [m.replies[0].label] : [])]),
];
/** A frase do celular antigo que já saiu demais nesta temporada. */
export function isStale(state: FmCareerState): (text: string) => boolean {
  const { used } = (state.immersion as FmCareerState['immersion'] | undefined) ? draftOf(state) : blank(state.season);
  return (text) => (used.said[keyOf(text)] ?? 0) >= MAX_SAID;
}
/** Conta o que as postagens e mensagens novas disseram. */
export function noteSaid(state: FmCareerState, texts: string[]): FmCareerState {
  if (!texts.length) return state;
  const d = draftOf(state);
  for (const x of texts) count(d, x);
  return keep(state, d);
}

/** Clube novo, gente nova na linha. O que já foi contado nesta temporada não se conta de novo. */
export function carryStory(old: FmCareerState, next: FmCareerState): FmCareerState {
  const { story } = old.immersion.phone;
  return story ? keep(next, { ...blank(next.season), nextId: story.nextId, used: { ...story.used, rude: 0, prints: 0 }, seen: story.seen, ...(story.quiet && { quiet: true as const }) }) : next;
}

// ─── Efeitos ─────────────────────────────────────────────────────────────────

const moraleOf = (state: FmCareerState) => mean(startersOf(getUserClub(state)).map((p) => p.morale));

/** Aplica e conta o que andou de verdade: medidor no teto ou no chão não passa dali. */
export function applyFx(state: FmCareerState, fx: StoryFx, facts: StoryFacts): { state: FmCareerState; moved: StoryFx } {
  let next = state;
  const { playerId } = facts;
  if (fx.morale) next = updateUserPlayers(next, (p) => ({ ...p, morale: clamp(p.morale + fx.morale!, 0, 100) }));
  if (fx.pressure || fx.hype) next = { ...next, immersion: { ...next.immersion, phone: shiftPhone(next.immersion.phone, fx.pressure ?? 0, fx.hype ?? 0) } };
  if (fx.fans) next = { ...next, hltv: shiftFans(next.hltv, fx.fans) };
  // Só o que pesa vira linha na página da diretoria.
  if (fx.board) next = Math.abs(fx.board) > 1 ? noteBoard(next, fx.board, { kind: 'CELULAR' }) : shiftBoard(next, fx.board);
  if (fx.moneyK) next = book(next, 'Combinado pelo celular', fx.moneyK * moneyUnit(state), facts.brand ? 'PATROCINIO' : 'COMISSAO');
  if (fx.rivalry && facts.rivalId) next = shiftRivalry(next, facts.rivalId, fx.rivalry, `Conversa com ${facts.rival} pelo celular.`);
  const mine = getUserClub(next).players.find((p) => p.id === playerId);
  if (fx.one && mine) next = updateUserPlayers(next, (p) => (p.id === playerId ? { ...p, morale: clamp(p.morale + fx.one!, 0, 100) } : p));
  if (fx.bond && playerId) {
    const { former } = getDepth(next);
    if (mine) next = shiftBonds(next, { [playerId]: fx.bond }, { code: 'CELULAR' });
    else if (former?.[playerId]) next = withDepth(next, { former: { ...former, [playerId]: { ...former[playerId], bond: clamp(former[playerId].bond + fx.bond, 0, 100) } } });
  }
  // Frase na parede do rival, ou time embalado. A do vestiário que já está valendo não se troca.
  const code = (fx.field ?? 0) < 0 ? 'REVANCHE' : 'EMBALO';
  const field = fx.field && (fx.field > 0 || facts.rivalId) && !storyChips(next).some((c) => c.code === code) ? fx.field : 0;
  if (field) next = addEffect(next, { kind: 'CAMPO', code, value: field, arcId: 'fone', ...(field < 0 && { clubId: facts.rivalId! }) }, field < 0 ? WALL_WEEKS : LIFT_WEEKS);
  const by = (read: (s: FmCareerState) => number) => Math.round(read(next) - read(state));
  const all: StoryFx = {
    field,
    // Com um jogador só na conversa, a média do elenco não é assunto.
    morale: fx.morale ? by(moraleOf) : 0, pressure: by((s) => s.immersion.phone.pressure), hype: by((s) => s.immersion.phone.hype), fans: by((s) => s.hltv.fanSupport),
    board: by((s) => s.board.confidence), moneyK: by((s) => getUserClub(s).balanceK), rivalry: facts.rivalId ? by((s) => rivalryHeat(s, facts.rivalId!)) : 0,
    one: mine && fx.one ? by((s) => getUserClub(s).players.find((p) => p.id === playerId)!.morale) : 0, bond: playerId ? by((s) => bondOf(s, playerId)) : 0,
  };
  return { state: next, moved: Object.fromEntries(Object.entries(all).filter(([, v]) => v)) };
}

// ─── Quem liga e por quê ─────────────────────────────────────────────────────

const dayOf = (m: FmMatchRecord) => firstDayOf(absWeek(m)) + (m.day ?? MATCH_DAY);
const runOf = (state: FmCareerState, result: FmMatchRecord['result']) => {
  const end = state.matchHistory.findIndex((m) => m.result !== result);
  return end < 0 ? state.matchHistory.length : end;
};
const scoreOf = (m: FmMatchRecord) => `${m.scoreUser}–${m.scoreOpponent}`;
export const isTitleRun = (m: FmMatchRecord) => m.place?.[1] === 1;

/** Um fato do save que faz alguém ligar. Sem fato, ninguém liga. */
interface Lead { script: ScriptId; weight: number; facts: StoryFacts }
/** Rivalidade a partir da qual o outro lado tem o que dizer. */
const WARM = 25;

/** Por quantos dias a line comprada ou vendida ainda é assunto de ligação. */
const LINE_DAYS = 6;

function leadsOf(state: FmCareerState, story: PhoneStory, rng: Rng): Lead[] {
  const club = getUserClub(state);
  const today = absDay(state);
  const { day } = getDiary(state);
  const leads: Lead[] = [];
  const add = (script: ScriptId, weight: number, facts: StoryFacts = {}) => void leads.push({ script, weight, facts });
  const about = (p: Pick<RealPlayer, 'id' | 'nick'>): StoryFacts => ({ nick: p.nick, playerId: p.id });
  const starters = startersOf(club);
  const brand = state.boardroom.goals.find((g) => g.sponsor !== 'Conselho do clube')?.sponsor;
  const [last] = state.matchHistory;
  const fresh = last && today - dayOf(last) <= 3;
  const lost = runOf(state, 'D');
  const won = runOf(state, 'V');

  if (fresh) {
    const met = { rival: last.opponentName, rivalId: last.opponentId, score: scoreOf(last), event: last.tournamentName };
    if (isTitleRun(last)) {
      add('pres_taca', 3, met);
      if (!story.arc && state.hltv.fanSupport >= 50) add('faixa', 2, met);
    } else if (last.result === 'D') {
      const out = !!last.place;
      if (out) add('pres_queda', 3, met);
      add('jorn_queda', out ? 2 : 0.8, met);
      if (out || lost >= 3) add('torc_queda', 2, { ...met, n: lost });
      if (lost >= 3) add('pres_seca', 3, { n: lost });
      if (starters.length && out) add('jog_insone', 1.5, { ...about(starters[Math.floor(rng() * starters.length)]), ...met, map: last.mapId });
    } else {
      if (last.topic === 'VIRADA') add('torc_virada', 3, met);
      if (won >= 4 && brand) add('patro_boa', 2, { n: won, brand });
      const star = starters.find((p) => p.id === last.star?.playerId);
      if (star) add('agente_oferta', last.star!.feat === 'MVP' ? 0.8 : 2, { ...about(star), ...met });
    }
    // Só liga quem saiu do jogo com alguma coisa entalada: clássico, ou placar no detalhe.
    if (rivalryHeat(state, last.opponentId) >= WARM || Math.abs(last.scoreUser - last.scoreOpponent) <= 1) add('riv_depois', 1, met);
  }

  const { print } = story;
  if (print && today > print.day && today - print.day <= PRINT_DAYS) {
    add('pres_treta', 4, { who: print.who });
    add('jorn_treta', 3, { who: print.who });
    if (brand) add('patro_treta', 4, { who: print.who, brand });
  }

  const line = (getDepth(state).lineDeals ?? []).find((d) => d.status === 'ASSINADA' && today > (d.closedDay ?? today) && today - d.closedDay! <= LINE_DAYS);
  if (line) {
    const met = { rival: line.clubName, rivalId: line.clubId, n: line.came ?? line.playerIds.length };
    if (line.side === 'VENDA') add('torc_line', 4, met);
    else {
      add('pres_line', 3, met);
      add('riv_line', 3, met);
      const old = benchOf(club).find((p) => !line.playerIds.includes(p.id));
      if (old) add('jog_line', 3, { ...met, ...about(old) });
    }
  }

  const opponent = state.lastMatchAbsWeek === absWeek(state) ? undefined : state.clubs.find((c) => c.id === state.nextOpponentId);
  const cup = getActiveTournamentForWeek(state);
  if (opponent && cup) {
    const heat = rivalryHeat(state, opponent.id);
    const met = { rival: opponent.name, rivalId: opponent.id, event: cup.name };
    const mate = opponent.players.find((p) => formerOf(state, p.id));
    if (mate && day >= 1 && day < MATCH_DAY) add('ex_reencontro', 3, { ...about(mate), ...met });
    if (day === MATCH_DAY - 1) {
      const big = heat >= WARM || cup.kind === 'MAJOR';
      add('jorn_vespera', big ? 2 : 0.7, met);
      add('torc_vespera', big ? 1.5 : 0.7, met);
      add('riv_vespera', heat >= WARM ? 3 : 0.5, met);
    }
    // Aposta de ranking só entre quem já se estranhou e está perto na tabela.
    if (!story.arc && day < 4 && heat >= WARM && Math.abs(opponent.vrsRank - club.vrsRank) <= 15) add('aposta', 1.5, { ...met, n: club.vrsRank, m: opponent.vrsRank });
  }

  const promise = getDepth(state).promises.find((p) => p.status === 'ATIVA' && !p.arcId?.startsWith('fone-') && p.deadlineAbsWeek - absWeek(state) <= 1 && club.players.some((x) => x.id === p.playerId));
  if (promise) add('jog_promessa', 3, { nick: promise.playerNick, playerId: promise.playerId, pledge: promise.kind });
  const ending = club.players.find((p) => !p.loan && p.contractMonths > 1 && p.contractMonths <= 6);
  if (ending && !deskLock(state)) add('agente_contrato', 1, { ...about(ending), n: ending.contractMonths });
  // O reserva só cobra vaga quando joga no nível de quem está nela.
  for (const sub of benchOf(club)) {
    const rivals = starters.filter((p) => p.role === sub.role);
    const holder = [...(rivals.length ? rivals : starters)].sort((a, b) => a.overall - b.overall)[0];
    if (holder && sub.overall >= holder.overall - 1) { add('jog_banco', 1, { ...about(sub), n: sub.overall, other: holder.nick, m: holder.overall }); break; }
  }
  const low = club.players.find((p) => p.morale < 50);
  if (low) add('jog_moral', 2, { ...about(low), n: Math.round(low.morale) });
  const payK = club.players.reduce((sum, p) => sum + p.salaryK, 0);
  if (club.balanceK < payK * 2) add('pres_caixa', 1.2, { cashK: Math.round(club.balanceK), payK });
  if (state.comms.some((c) => c.status === 'ABERTA')) add('jorn_vaza', 2);
  const told = (id: ScriptId) => story.seen[id]?.[0] === state.season;
  // História que atravessou o ano conta para os dois.
  return leads.filter((l) => !told(l.script) && !(l.script in ENDINGS && (told(`${l.script}_a` as ScriptId) || told(`${l.script}_b` as ScriptId))))
    // Quem já ligou no ano passado dá a vez a quem ainda não ligou.
    .map((l) => (story.seen[l.script] ? { ...l, weight: l.weight * 0.4 } : l));
}

/** Depois da taça ou da queda, a amiga da lan escreve. Não toca: é só carinho. */
function friendWrites(state: FmCareerState, d: PhoneStory, rng: Rng): void {
  const [last] = state.matchHistory;
  if (!last?.place || absDay(state) - dayOf(last) > 3) return;
  const script = isTitleRun(last) ? 'ami_taca' : last.result === 'D' ? 'ami_queda' : null;
  if (!script || d.seen[script]?.[0] === state.season) return;
  ring(state, d, script, { event: last.tournamentName, rival: last.opponentName, rivalId: last.opponentId, score: scoreOf(last) }, rng);
  d.calls[0].status = 'ESCRITA';
}

// ─── O dia ───────────────────────────────────────────────────────────────────

const nameFor = (state: FmCareerState, who: Caller, id: number): string | undefined => {
  const names = NAMES[who];
  // Imprensa tem várias caras. Presidência e torcida, sempre a mesma.
  return names && names[Math.floor(hash01(`${salt(state)}-${who}${who === 'JORN' ? id : ''}`) * names.length) % names.length];
};

/** Uma ligação nova. Em não perturbe ela já chega por escrito. */
function ring(state: FmCareerState, d: PhoneStory, script: ScriptId, facts: StoryFacts, rng: Rng, name?: string): void {
  const who = SCRIPTS[script][0] as Caller;
  const seen = d.seen[script];
  const v = (seen ? 1 - seen[1] : rng() < 0.5 ? 0 : 1) as 0 | 1;
  const call: PhoneCall = { id: d.nextId++, script, who, v, facts, day: absDay(state), status: 'TOCANDO', path: [], moved: [] };
  const said = name ?? (who === 'JOG' || who === 'EX' ? facts.nick : who === 'PATRO' ? facts.brand : nameFor(state, who, call.id));
  if (said) call.name = said;
  if (d.quiet) call.status = 'ESCRITA';
  d.seen[script] = [state.season, v];
  d.calls.unshift(call);
}

/** Não foi atendida: custa o que a tela disse, e a pessoa insiste ou escreve. */
function unanswered(state: FmCareerState, id: number, declined: boolean): FmCareerState {
  const call = storyOf(state).calls.find((c) => c.id === id)!;
  const { state: paid, moved } = applyFx(state, readFx(MISS_COST[call.who]), call.facts);
  const d = draftOf(paid);
  const mine = d.calls.find((c) => c.id === id)!;
  const rng = dice(state, `perdeu-${id}`);
  mine.cost = { ...mine.cost, ...moved };
  if (!declined && mine.again === undefined && rng() < 0.5) {
    mine.status = 'PERDIDA';
    d.redial = [...(d.redial ?? []), [id, absDay(state) + (rng() < 0.6 ? 0 : 1)]];
  } else write(d, mine, absDay(state), rng);
  return keep(paid, d);
}
function write(d: PhoneStory, call: PhoneCall, day: number, rng: Rng): void {
  call.status = 'ESCRITA';
  call.day = day;
  const line = takeLine(d, 'wrote', rng);
  if (line !== null) call.wrote = line;
}

/** A história anda: o próximo telefonema do caminho escolhido, ou o final. */
function advanceArc(state: FmCareerState, d: PhoneStory, rng: Rng): 'STEP' | StoryFx | null {
  const { arc } = d;
  if (!arc || arc.due < 0 || absDay(state) < arc.due) return null;
  if (arc.choice === undefined) {
    ring(state, d, `${arc.id}_${arc.branch}` as ScriptId, arc.facts, rng, arc.name);
    // Só volta a andar quando a conversa acontecer.
    arc.due = -1;
    return 'STEP';
  }
  const good = endsWell(state, arc);
  if (good === null) return null;
  const end = (arc.branch === 'a' ? 0 : 2) + (good ? 0 : 1);
  const who = SCRIPTS[arc.id][0] as Caller;
  d.calls.unshift({ id: d.nextId++, script: arc.id, who, ...(arc.name && { name: arc.name }), v: 0, facts: arc.facts, day: absDay(state), status: 'FEITA', path: [], moved: [], end });
  delete d.arc;
  return readFx(ENDINGS[arc.id][end]);
}

/** Como a história termina. null: ainda falta o jogo que decide. */
function endsWell(state: FmCareerState, arc: PhoneArc): boolean | null {
  const luck = hash01(`${salt(state)}-${arc.id}-${state.season}-${arc.choice}`);
  switch (arc.id) {
    case 'faixa': {
      const game = [...state.matchHistory].reverse().find((m) => dayOf(m) >= arc.due - 1);
      return game ? game.result === 'V' : null;
    }
    case 'aposta': {
      const rival = state.clubs.find((c) => c.id === arc.facts.rivalId);
      return !rival || getUserClub(state).vrsRank < rival.vrsRank;
    }
    // O caminho mais ousado rende mais e falha mais.
    case 'comercial': return luck < (arc.choice === 0 ? 0.5 : 0.7);
    case 'vazador': return luck < (arc.choice === 0 ? 0.55 : 0.65);
    case 'lan': return luck < (arc.choice === 0 ? 0.6 : 0.5);
  }
}

/** Chance de alguém ligar num dia com fato novo: a primeira da semana e a segunda. */
const RING_CHANCE = [0.6, 0.35];

// ─── O que ficou combinado ───────────────────────────────────────────────────

const callerScript = (word: PhoneWord): ScriptId | null => {
  const id = `${word.who.toLowerCase()}_${word.status === 'CUMPRIDA' ? 'cumpriu' : 'quebrou'}`;
  return id in SCRIPTS ? (id as ScriptId) : null;
};

/** Fecha o que o save já respondeu: paga cada final no lugar dele e deixa a pessoa devendo a ligação. */
function settleWords(input: FmCareerState): FmCareerState {
  let state = input;
  for (const { id } of storyOf(input).words ?? []) {
    const open = storyOf(state).words!.find((w) => w.id === id)!;
    if (open.status !== 'ABERTA') continue;
    const long = stretchWord(state, open);
    let { word } = long;
    state = long.state;
    const now: WordNow = readWord(state, word);
    if (now.status !== 'ABERTA') {
      const fx = now.status === 'CUMPRIDA' ? word.win : now.status === 'QUEBRADA' ? word.lose : {};
      const facts = factsAfter(word, now);
      let moved: StoryFx = inCash(state, fx);
      // A rivalidade e a notícia são com quem estava do outro lado do jogo.
      if (!paidElsewhere(word.kind)) ({ state, moved } = applyFx(state, fx, facts));
      // Fechado, só interessa o que foi dito e no que deu.
      word = { ...word, facts, status: now.status, closed: absDay(state), moved, win: {}, lose: {} };
      delete word.after;
      delete word.five;
      if (now.status !== 'CAIU') {
        state = tellWord(state, word, now);
        if (callerScript(word)) word.owes = true;
      }
    }
    if (word !== open) state = keep(state, { ...storyOf(state), words: storyOf(state).words!.map((w) => (w.id === id ? word : w)) });
  }
  return state;
}

/** Quem ouviu a garantia e ainda não ligou de volta. Em dia cheio espera; depois de dias esperando, escreve. */
function callBack(state: FmCareerState, d: PhoneStory, rng: Rng, late: boolean): PhoneCall | null {
  for (const word of [...(d.words ?? [])].reverse()) {
    if (!word.owes || (late && absDay(state) - word.closed! < BACK_DAYS)) continue;
    const script = callerScript(word)!;
    delete word.owes;
    const backs = (d.used.backs ??= {});
    if ((backs[script] ?? 0) >= MAX_BACKS) continue;
    backs[script] = (backs[script] ?? 0) + 1;
    ring(state, d, script, word.facts, rng, word.name);
    const [call] = d.calls;
    call.back = { script: word.script, choice: word.choice, week: weekOfYear(Math.floor(word.day / 7) + 1), moved: word.moved ?? {} };
    if (late) call.status = 'ESCRITA';
    return call;
  }
  return null;
}

/** O celular do dia. `free`: nada pede decisão hoje, então ele pode tocar. O que ficou de ontem se resolve em qualquer dia. */
export function tellPhone(input: FmCareerState, free: boolean): FmCareerState {
  const today = absDay(input);
  let state = settleWords(input);
  for (const c of storyOf(state).calls) if (c.status === 'TOCANDO' && c.day < today) state = unanswered(state, c.id, false);
  const old = storyOf(state).calls.some((c) => (c.status === 'ABERTA' && c.day < today) || (c.status === 'ESCRITA' && today - c.day >= OPEN_DAYS)) || storyOf(state).words?.some((w) => w.owes && today - w.closed! >= BACK_DAYS);
  if (!free && !old) return state;
  const d = draftOf(state);
  for (const c of d.calls) {
    if (c.status === 'ABERTA' && c.day < today) closeCall(state, d, c);
    if (c.status === 'ESCRITA' && today - c.day >= OPEN_DAYS) {
      c.status = 'VENCIDA';
      // Conversa sem resposta: a história para por aqui.
      if (d.arc && d.arc.due < 0 && c.script.startsWith(`${d.arc.id}_`)) delete d.arc;
    }
  }
  const wrote = callBack(state, d, dice(state, 'atrasado'), true);
  if (d.rings.week !== absWeek(state)) d.rings = { week: absWeek(state), n: 0, day: d.rings.day };
  if (!free || d.rings.n >= MAX_RINGS || d.rings.day === today || wrote) return keep(state, d);

  const rng = dice(state, 'dia');
  let end: StoryFx | null = null;
  const rang = (() => {
    const again = d.redial?.find(([, day]) => day <= today);
    if (again) {
      d.redial = d.redial!.filter((x) => x !== again);
      const call = d.calls.find((c) => c.id === again[0] && c.status === 'PERDIDA');
      if (call) {
        const line = takeLine(d, 'back', rng);
        call.status = d.quiet ? 'ESCRITA' : 'TOCANDO';
        call.day = today;
        call.again = line ?? -1;
        d.calls = [call, ...d.calls.filter((c) => c !== call)];
        return true;
      }
    }
    if (callBack(state, d, rng, false)) return true;
    if (d.rings.n >= NEW_RINGS) return false;
    const step = advanceArc(state, d, rng);
    if (step === 'STEP') return true;
    if (step) {
      end = step;
      d.hot = { day: today, post: `c${d.calls[0].id}` };
      return true;
    }
    const leads = leadsOf(state, d, rng);
    if (leads.length && rng() < RING_CHANCE[d.rings.n]) {
      const { script, facts } = leads[weightedIndex(rng, leads.map((l) => l.weight))];
      ring(state, d, script, facts, rng);
      return true;
    }
    friendWrites(state, d, rng);
    // Sem ninguém na linha, sobe o assunto que está rodando a rede.
    const thread = d.threads.find((t) => today - t.day <= 2 && t.day < today && (t.pile || ['c.TITLE_F', 'c.OUT_H'].some((k) => t.comments.some((c) => c.k === k))));
    if (!thread || d.hot?.post === thread.post || rng() > 0.5) return false;
    d.hot = { day: today, post: thread.post };
    return true;
  })();
  if (rang) d.rings = { week: absWeek(state), n: d.rings.n + 1, day: today };
  state = keep(state, d);
  if (!end) return state;
  const paid = applyFx(state, end, d.calls[0].facts);
  return editCall(paid.state, d.calls[0].id, { moved: [paid.moved] });
}

const editCall = (state: FmCareerState, id: number, change: Partial<PhoneCall>): FmCareerState => {
  const story = storyOf(state);
  return keep(state, { ...story, calls: story.calls.map((c) => (c.id === id ? { ...c, ...change } : c)) });
};

// ─── Atender ─────────────────────────────────────────────────────────────────

const canTalk = (c: PhoneCall) => c.status === 'TOCANDO' || c.status === 'ABERTA' || c.status === 'ESCRITA';
export const findCall = (state: FmCareerState, id: number) => storyOf(state).calls.find((c) => c.id === id);

export const answerCall = (state: FmCareerState, id: number): FmCareerState => (findCall(state, id)?.status === 'TOCANDO' ? editCall(state, id, { status: 'ABERTA' }) : state);
export const declineCall = (state: FmCareerState, id: number): FmCareerState => (findCall(state, id)?.status === 'TOCANDO' ? unanswered(state, id, true) : state);

export interface StoryChoice { choice: number; fx: StoryFx; /** A história continua depois desta escolha. */ next: boolean; /** O combinado que nasce dela, com o prazo e os dois finais já em dinheiro. */ word?: PhoneWord }
const arcOf = (script: ScriptId): ArcId | null => { const id = script.replace(/_[ab]$/, ''); return id in ENDINGS ? (id as ArcId) : null; };
/** As respostas à mão, com o que cada uma mexe agora. A ordem muda de ligação para ligação. */
export function callChoices(state: FmCareerState, id: number): StoryChoice[] {
  const call = findCall(state, id);
  if (!call || !canTalk(call) || call.end !== undefined) return [];
  return choicesAfter(call.script, call.path).filter((choice) => canSay(state, call, choice))
    .sort((a, b) => hash01(`${salt(state)}-${id}-${a}`) - hash01(`${salt(state)}-${id}-${b}`))
    .map((choice) => {
      const word = draftWord(state, storyOf(state).words ?? [], call, choice);
      return { choice, fx: applyFx(state, fxOf(call.script, choice), call.facts).moved, next: !!arcOf(call.script) && choice < 2, ...(word && { word: { ...word, win: inCash(state, word.win), lose: inCash(state, word.lose) } }) };
    });
}
/** Garantia que não cabe hoje não vira frase vazia: ela some da lista. */
const canSay = (state: FmCareerState, call: PhoneCall, choice: number) => !specOf(call.script, choice) || !!draftWord(state, storyOf(state).words ?? [], call, choice);
/** O que custa deixar tocar. */
export const missCost = (state: FmCareerState, call: PhoneCall): StoryFx => applyFx(state, readFx(MISS_COST[call.who]), call.facts).moved;

function closeCall(state: FmCareerState, d: PhoneStory, call: PhoneCall): void {
  call.status = 'FEITA';
  const id = arcOf(call.script);
  if (!id) return;
  const [choice] = call.path;
  const wait = 6 + Math.floor(hash01(`${salt(state)}-${call.id}-espera`) * 6);
  if (call.script === id) {
    if (choice === 0 || choice === 1) d.arc = { id, branch: choice ? 'b' : 'a', due: absDay(state) + wait, facts: call.facts, ...(call.name && { name: call.name }) };
  } else if (d.arc?.id === id) {
    if (choice === 0 || choice === 1) d.arc = { ...d.arc, choice, due: id === 'faixa' ? absDay(state) + 1 : absDay(state) + wait };
    else delete d.arc;
  }
}

/** Uma fala sua. Serve à ligação e à mensagem que ficou no lugar dela. */
export function replyCall(state: FmCareerState, id: number, choice: number): FmCareerState {
  const call = findCall(state, id);
  if (!call || !canTalk(call) || !choicesAfter(call.script, call.path).includes(choice) || !canSay(state, call, choice)) return state;
  // A conta do combinado é a que a tela mostrou, de antes de a resposta mexer em qualquer coisa.
  const word = draftWord(state, storyOf(state).words ?? [], call, choice);
  const paid = applyFx(state, fxOf(call.script, choice), call.facts);
  const given = word && giveWord(paid.state, word);
  if (given) paid.state = given.state;
  const d = draftOf(paid.state);
  if (given) d.words = trimWords([given.word, ...(d.words ?? [])]);
  const mine = d.calls.find((c) => c.id === id)!;
  if (mine.status === 'TOCANDO') mine.status = 'ABERTA';
  mine.path.push(choice);
  mine.moved.push(paid.moved);
  if (!choicesAfter(mine.script, mine.path).length) closeCall(state, d, mine);
  return keep(paid.state, d);
}

/** Aberto nunca sai da lista, nem quem ainda deve uma ligação; dos fechados, ficam os mais novos. */
const trimWords = (words: PhoneWord[]): PhoneWord[] => {
  const busy = words.filter((w) => w.status === 'ABERTA' || w.owes).length;
  let room = Math.max(0, WORD_LIMIT - busy);
  return words.filter((w) => w.status === 'ABERTA' || w.owes || room-- > 0);
};
/** O que ficou combinado e como está hoje, do mais novo ao mais velho. */
export const wordsNow = (state: FmCareerState): { word: PhoneWord; now: WordNow }[] =>
  (storyOf(state).words ?? []).map((word) => ({ word, now: word.status === 'ABERTA' ? readWord(state, word) : { status: word.status, until: word.until } }));

export function setQuiet(state: FmCareerState, quiet: boolean): FmCareerState {
  const d = draftOf(state);
  if (quiet) {
    d.quiet = true;
    for (const c of d.calls) if (c.status === 'TOCANDO') c.status = 'ESCRITA';
  } else delete d.quiet;
  return keep(state, d);
}

/** O que espera por você: quem está na linha e quem escreveu. */
export const waitingCalls = (state: FmCareerState): PhoneCall[] => storyOf(state).calls.filter(canTalk);

// ─── A rede ──────────────────────────────────────────────────────────────────

export type NetScene = 'WIN' | 'LOSS' | 'TITLE' | 'OUT' | 'RUN' | 'UPSET' | 'STAR' | 'ANY' | 'RIVAL' | 'LINE' | 'SOLD';
const CAST: Record<NetScene, NetSide[]> = {
  WIN: ['F', 'H', 'F'], LOSS: ['H', 'F', 'H'], TITLE: ['F', 'H', 'F'], OUT: ['H', 'F', 'H'], RUN: ['H', 'F', 'H'], UPSET: ['F', 'H', 'F'], STAR: ['F', 'H', 'F'],
  ANY: ['H', 'F'], RIVAL: ['R', 'R', 'F'], LINE: ['F', 'H', 'F'], SOLD: ['H', 'F', 'H'],
};

/** De que fala a rede depois do jogo, do assunto maior ao menor. */
export function sceneOf(state: FmCareerState, m: FmMatchRecord, upset: boolean): { scene: NetScene; facts: StoryFacts } {
  const facts: StoryFacts = { rival: m.opponentName, rivalId: m.opponentId, score: scoreOf(m), event: m.tournamentName, n: runOf(state, 'D'), ...(m.star && { nick: m.star.nick }) };
  const scene: NetScene = isTitleRun(m) ? 'TITLE' : m.result === 'V' ? (upset ? 'UPSET' : m.star && m.star.feat !== 'MVP' ? 'STAR' : 'WIN') : m.place ? 'OUT' : runOf(state, 'D') >= 3 ? 'RUN' : 'LOSS';
  return { scene, facts };
}

/** Abre os comentários da postagem mais nova. */
export function openThread(state: FmCareerState, scene: NetScene, facts: StoryFacts, day = absDay(state)): FmCareerState {
  const [post] = state.immersion.phone.posts;
  if (!post || storyOf(state).threads.some((t) => t.post === post.id)) return state;
  const d = draftOf(state);
  const rng = dice(state, `rede-${post.id}`, day);
  const taken = new Set<number>();
  const comments: NetComment[] = [];
  let fanOpen = rng() < 0.5;
  let rudeOpen = true;
  for (const side of CAST[scene]) {
    const crowd = shuffle(rng, HANDLES.map((_, i) => i).filter((i) => !taken.has(i) && sideOf(d, i) === side));
    // Quem mudou de lado, ou guardou um print, faz questão de aparecer.
    const marked = crowd.find((i) => bornAs(i) !== side || (d.people[i]?.print !== undefined && side === 'H'));
    const by = marked !== undefined && rng() < 0.6 ? marked : crowd[0];
    if (by === undefined) continue;
    const person = d.people[by];
    const memory = bornAs(by) !== side ? (side === 'F' ? 'm.fan' : 'm.hate') : side === 'H' && person?.print !== undefined ? 'm.print' : side === 'F' && (person?.mood ?? 0) >= 2 ? 'm.pal' : null;
    const own = side === 'R' ? 'c.RIVAL_R' : `c.${scene === 'RIVAL' ? 'ANY' : side === 'H' && (scene === 'UPSET' || scene === 'STAR') ? 'WIN' : scene}_${side}`;
    let line: [string, number] | null = null;
    for (const k of [...(memory && rng() < 0.55 ? [memory] : []), own, ...(side === 'R' ? [] : [`c.ANY_${side}`])]) {
      const i = takeLine(d, k, rng);
      if (i !== null) { line = [k, i]; break; }
    }
    if (!line) continue;
    taken.add(by);
    const comment: NetComment = { k: line[0], i: line[1], by };
    const open = side === 'F' ? fanOpen : rudeOpen;
    if (open) {
      const before = { ...d.used.lines };
      const o = (['PAZ', 'IRONIA', 'XINGA'] as const).map((tone) => takeLine(d, `a.${tone}_${side === 'F' ? 'F' : 'H'}`, rng));
      if (o.every((x) => x !== null)) {
        comment.o = o as [number, number, number];
        if (side === 'F') fanOpen = false;
        else rudeOpen = false;
      } else d.used.lines = before;
    }
    comments.push(comment);
  }
  if (!comments.length) return state;
  d.threads.unshift({ post: post.id, day, facts, comments });
  return keep(state, d);
}

/** O que a resposta mexe na hora; o que ela rende depois é aposta. */
const TONE_FX: Record<'H' | 'F', Record<NetTone, string>> = {
  H: { PAZ: 'p-1 h-1', IRONIA: 'h2 p1', XINGA: 'm1 h4 p3' }, F: { PAZ: 'f1 p1', IRONIA: 'h1', XINGA: 'p-2 f-3' },
};
const GOT_FX: Record<NetTone, { BEM: string; MAL: string; PRINT: string }> = {
  PAZ: { BEM: 'f1', MAL: '', PRINT: '' }, IRONIA: { BEM: 'f1 h1', MAL: 'f-1', PRINT: '' }, XINGA: { BEM: 'f3 h2', MAL: 'f-1', PRINT: 'b-2 f-1 p2' },
};
const RIVAL_HEAT: Record<NetTone, number> = { PAZ: -2, IRONIA: 3, XINGA: 6 };

const sumFx = (...list: StoryFx[]): StoryFx => {
  const out: Record<string, number> = {};
  for (const fx of list) for (const [k, v] of Object.entries(fx)) out[k] = (out[k] ?? 0) + v;
  return out;
};

/** Chance de o xingamento virar print. Quanto mais se fala do time e mais o técnico xinga, maior. */
const printRisk = (state: FmCareerState, side: NetSide): number =>
  (side === 'F' ? 0.25 : clamp(0.16 + state.immersion.phone.hype * 0.002 + storyOf(state).used.rude * 0.004, 0, 0.5));

const openComment = (state: FmCareerState, post: string, at: number): { thread: NetThread; comment: NetComment } | null => {
  const thread = storyOf(state).threads.find((t) => t.post === post);
  const comment = thread?.comments[at];
  return thread && comment?.o && !comment.a && absDay(state) - thread.day < OPEN_DAYS ? { thread, comment } : null;
};
const baseFx = (comment: NetComment, tone: NetTone): StoryFx => {
  const side = commentSide(comment);
  return sumFx(readFx(TONE_FX[side === 'F' ? 'F' : 'H'][tone]), side === 'R' ? { rivalry: RIVAL_HEAT[tone] } : {});
};

/** O combinado de ficar quieto, ou de não xingar, que esta resposta quebra. */
const silenced = (w: PhoneWord, tone: NetTone) => w.status === 'ABERTA' && !w.bust && (w.kind === 'REDE' || (w.kind === 'LIMPO' && tone === 'XINGA'));

/** As três respostas de um comentário, com o efeito certo e a chance de print. null: já respondido, vencido ou só de passagem. */
export function netChoices(state: FmCareerState, post: string, at: number): { tone: NetTone; line: number; fx: StoryFx; riskPct: number; /** Você disse que não faria isto. */ breaks: boolean }[] | null {
  const open = openComment(state, post, at);
  return open && (['PAZ', 'IRONIA', 'XINGA'] as const).map((tone, i) => ({
    tone, line: open.comment.o![i], fx: applyFx(state, baseFx(open.comment, tone), open.thread.facts).moved,
    riskPct: tone === 'XINGA' ? Math.round(printRisk(state, commentSide(open.comment)) * 100) : 0,
    breaks: (storyOf(state).words ?? []).some((w) => silenced(w, tone)),
  }));
}

/** Responde uma vez. A conta lembra, a thread cresce e o print corre. */
export function replyNet(state: FmCareerState, post: string, at: number, tone: NetTone): FmCareerState {
  const open = openComment(state, post, at);
  if (!open) return state;
  const d = draftOf(state);
  const thread = d.threads.find((t) => t.post === post)!;
  const comment = thread.comments[at];
  const side = commentSide(comment);
  const luck = hash01(`${salt(state)}-${post}-${at}-${tone}`);
  const winning = state.matchHistory[0]?.result === 'V' ? 0.12 : 0;
  const got = tone === 'XINGA' ? (luck > 1 - printRisk(state, side) ? 'PRINT' : side !== 'F' && luck < 0.3 + winning ? 'BEM' : 'MAL')
    : side === 'F' || luck < (tone === 'PAZ' ? 0.55 : 0.45) + winning ? 'BEM' : 'MAL';
  const rng = dice(state, `resposta-${post}-${at}`);
  // Xingamento que nem agradou nem virou print fica no vácuo.
  const group = side === 'F' ? `r.${tone}_F` : tone === 'XINGA' && got === 'MAL' ? null : `r.${tone}_H_${got === 'BEM' ? 'G' : 'B'}`;
  const line = group && takeLine(d, group, rng);
  if (group && typeof line === 'number') comment.back = [group, line];
  comment.a = tone;
  for (const w of d.words ?? []) if (silenced(w, tone)) w.bust = true;
  comment.got = got;
  const person = d.people[comment.by] ?? { mood: 0, n: 0 };
  const mood = side === 'F' ? (tone === 'XINGA' ? -2 : 1) : tone === 'XINGA' ? (got === 'BEM' ? 2 : -1) : got === 'BEM' ? 1 : tone === 'PAZ' ? 0 : -1;
  d.people[comment.by] = { ...person, mood: clamp(person.mood + mood, -3, 3), n: person.n + 1, ...(got === 'PRINT' && { print: absWeek(state) }) };
  const gone = side === 'F' ? {} : readFx(GOT_FX[tone][got]);
  let fx = sumFx(baseFx(comment, tone), side === 'F' && got === 'PRINT' ? { board: -1 } : gone);
  if (tone === 'XINGA') {
    d.used.rude++;
    const crowd = shuffle(rng, HANDLES.map((_, i) => i).filter((i) => !thread.comments.some((c) => c.by === i)));
    thread.pile = [...(thread.pile ?? []), ...crowd.slice(0, got === 'PRINT' ? 2 : 1).flatMap((by): [number, number][] => { const l = takeLine(d, 'pile', rng); return l === null ? [] : [[by, l]]; })];
  }
  const who = HANDLES[comment.by];
  if (got === 'PRINT') {
    d.used.prints++;
    d.print = { day: absDay(state), who };
    // Do terceiro print em diante já não é novidade, mas a diretoria cansa.
    if (d.used.prints > MAX_HEADLINES) fx = sumFx(fx, { hype: -3 });
  }
  const paid = applyFx(keep(state, d), fx, thread.facts);
  comment.moved = paid.moved;
  let next = keep(paid.state, { ...storyOf(paid.state), threads: d.threads });
  if (got === 'PRINT' && d.used.prints <= MAX_HEADLINES) {
    const us = getUserClub(state).name;
    next = { ...next, hltv: publishArticle(next.hltv, { season: state.season, week: state.week, day: getDiary(state).day }, {
      kind: 'ENTREVISTA', weight: 2, clubIds: [state.userClubId], headline: d.used.prints > 1 ? `Técnico de ${us} perde a linha de novo, agora com ${who}` : `Print: técnico de ${us} xinga ${who} na rede`,
      lead: `A resposta a ${who} rodou os grupos antes de alguém pensar em apagar.`, paragraphs: ['A diretoria foi procurada e pediu para ligar mais tarde.'],
    }, 'RUIM') };
  }
  return next;
}

/** Comentários que ainda aceitam resposta. */
export const openComments = (state: FmCareerState): number => storyOf(state).threads.reduce((sum, t) => sum + t.comments.filter((c, i) => c.o && openComment(state, t.post, i)).length, 0);

/** O que faz o celular subir hoje: uma ligação tocando, ou o assunto quente. */
export function risingNow(state: FmCareerState): string | null {
  const story = storyOf(state);
  if (story.quiet) return null;
  const today = absDay(state);
  const call = story.calls.find((c) => c.status === 'TOCANDO' && c.day === today);
  return call ? `c${call.id}` : story.hot?.day === today ? story.hot.post : null;
}
