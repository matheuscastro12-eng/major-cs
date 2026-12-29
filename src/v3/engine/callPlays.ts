// O que cada chamada do livro faz em campo: quem vai aonde na saída, e o que muda enquanto o round anda.
import type { CallDuty, CallOrder, CallRecord, LiveMatchState, LiveUnit, MapId, Side, UtilityId } from '../types.ts';
import { isBookCall } from './callBook.ts';
import { drillOf, obey } from './callObey.ts';
import { noteCall, openCall } from './calls.ts';
import {
  aimAt, alive, assignPlanRoutes, doorTo, findPath, inContact, LATE_ROUND_SECONDS, metresTo, nearestPlan, nearestSite, nodeOf, pathMetres, reinforce, RUN_SPEED, setRoute, siteLandmark, trSpots, zoneOf,
} from './liveMatch.ts';
import { OPENER_METRES } from './roleplay.ts';
import { ctHolds, postplantHolds } from './tactics/demoPlaybooks.ts';
import * as exact from './exact.ts';

type Site = 'A' | 'B';
type Send = (units: LiveUnit[], duty: CallDuty, way: string[], quiet?: boolean) => void;
const other = (site: Site): Site => (site === 'A' ? 'B' : 'A');
const SITES = ['A', 'B'] as const;
const idle = (u: LiveUnit) => u.progress >= 1 && !u.route.length;
const nearestTo = (m: LiveMatchState, units: LiveUnit[], landmark: string) => [...units].sort((a, b) => metresTo(m, a, landmark) - metresTo(m, b, landmark));

/** Segundos de round que uma saída curta dura, e que o time espera por ela antes de executar. */
const SALLY_SEC = 12;
const SALLY_WAIT_SEC = 14;
/** O avanço do CT e o pick do TR não vão mais longe que isto. */
const SALLY_M = 32;
/** Metros até o bomb em que quem cede para, e entre postos que se cobrem. */
const YIELD_M = 16;
const CROSS_M = { near: 7, far: 30 };
/** A caça anda em lances: de quanto em quanto tempo, e quantos. */
const HUNT = { every: 6, legs: 3 };
/** Do meio tomado até a chamada acabar, e o lurk esperando a defesa rodar. */
const MID_HELD_SEC = 9;
const LURK_WAIT_SEC = 6;
/** O primeiro barulho: quantos deles, até onde do bomb, e por quanto tempo a notícia vale. */
const NOISE = { men: 2, metres: 34, sec: 5 };
/** Rival que já conhece a chamada responde a partir daqui, e quanto demora. */
export const KNOWN_HEAT = 0.6;
const READ_SEC = 3;

const doors = new Map<string, string[]>();
/** Um ponto de espera do TR para cada entrada do bomb, do mais perto ao mais longe. Só um: o mapa não tem por onde dividir. */
export function splitDoors(mapId: MapId, site: Site): string[] {
  const key = `${mapId}|${site}`;
  let list = doors.get(key);
  if (!list) {
    const bomb = siteLandmark(mapId, site), byGate = new Map<string, string>();
    const spots = (['A', 'M', 'B'] as const).flatMap((z) => trSpots(mapId, z)).map((s) => s.k)
      .filter((k) => !findPath(mapId, k, bomb).includes(siteLandmark(mapId, other(site))) && pathMetres(mapId, k, bomb) < 60).sort((a, b) => pathMetres(mapId, a, bomb) - pathMetres(mapId, b, bomb));
    for (const k of spots) {
      const gate = findPath(mapId, k, bomb).at(-2) ?? k;
      // A espera de um lado não pode ser o caminho do outro.
      if (!byGate.has(gate) && ![...byGate].some(([g, spot]) => k === g || spot === gate)) byGate.set(gate, k);
    }
    doors.set(key, list = [...byGate.values()]);
  }
  return list;
}

/** Dois postos do bomb que se cobrem: nem no mesmo canto, nem longe demais para trocar. */
function crossPosts(m: LiveMatchState, site: Site, holds: readonly (readonly [string, number])[], team: LiveUnit[]): string[] {
  // Com eles chegando, atravessar o bomb custa mais que o canto melhor: pesa quanto falta andar até cada posto.
  const near = (k: string) => exact.exp(-Math.min(...team.map((u) => metresTo(m, u, k))) / 12);
  const bomb = siteLandmark(m.mapId, site);
  const posts = holds.filter(([k]) => pathMetres(m.mapId, k, bomb) < CROSS_M.far);
  let best: { pair: string[]; worth: number } = { pair: posts.slice(0, 2).map(([k]) => k), worth: 0 };
  for (const [a, x] of posts) for (const [b, y] of posts) {
    const gap = a === b ? 0 : pathMetres(m.mapId, a, b);
    const worth = gap < CROSS_M.near || gap > CROSS_M.far ? 0 : Math.sqrt(x * y) * near(a) * near(b);
    if (worth > best.worth) best = { pair: [a, b], worth };
  }
  return best.pair;
}

/** Granada pedida para um callout. Sem a engine ninguém arremessa. */
const ask = (m: LiveMatchState, side: Side, kind: UtilityId, landmark: string) => { m.sim?.asks.push({ side, kind, landmark, until: m.sim.t + 5 }); };

/** O time espera a saída antes de executar, sem passar da hora em que já não dá para plantar. */
const waitFor = (m: LiveMatchState, sec: number) => { m.executeAtClockSec = Math.min(m.executeAtClockSec, Math.max(LATE_ROUND_SECONDS, m.roundClockSec - sec)); };

/** Começa a execução neste bomb, agora. */
function attack(m: LiveMatchState, site: Site, hushed: boolean): void {
  m.targetSite = site;
  m.trStratLabel = null;
  m.roundPhase = 'execute';
  m.executeAtClockSec = m.roundClockSec;
  m.plantProgressSec = 0;
  m.ctRotated = false;
  m.noticedClockSec = null;
  m.hushed = hushed;
  m.utilityPending = true;
}

/** Quem sai para brigar, até onde vai, e quem vai atrás para trocar. */
function sally(m: LiveMatchState, record: CallRecord, team: LiveUnit[], send: Send): void {
  const { side } = record, free = team.filter((u) => !u.hasC4 && !inContact(m, u));
  const goalOf = (u: LiveUnit): { hops: string[]; foe: string } | null => {
    // O TR procura um posto comum da defesa; o CT, o caminho por onde eles vêm.
    const foes = side === 'TR' ? (['A', 'M', 'B'] as const).flatMap((z) => ctHolds(m.mapId, z)).filter((h) => h.share >= 0.08).map((h) => h.k) : ['TSpawn'];
    const foe = foes.filter((k) => k !== nodeOf(u)).sort((a, b) => metresTo(m, u, a) - metresTo(m, u, b))[0];
    if (!foe) return null;
    const path = findPath(m.mapId, nodeOf(u), foe), hops: string[] = [];
    let [far, from] = [0, nodeOf(u)];
    for (const hop of side === 'TR' ? path.slice(0, -1) : path.slice(0, 2)) {
      far += pathMetres(m.mapId, from, hop);
      if (far > SALLY_M && hops.length) break;
      hops.push(hop);
      from = hop;
    }
    return { hops, foe };
  };
  const ranked = free.map((u) => ({ u, goal: goalOf(u) })).filter((x) => x.goal?.hops.length)
    .sort((a, b) => metresTo(m, a.u, a.goal!.foe) * (side === 'TR' ? 1 : 0.3) + OPENER_METRES[a.u.role] - a.u.skill - (metresTo(m, b.u, b.goal!.foe) * (side === 'TR' ? 1 : 0.3) + OPENER_METRES[b.u.role] - b.u.skill));
  const lead = ranked[0];
  if (!lead) return;
  const { u: star, goal } = lead, back = nodeOf(star);
  const mate = nearestTo(m, free.filter((u) => u !== star), back)[0];
  record.star = star.id;
  record.mate = mate?.id;
  ask(m, side, 'flash', goal!.foe === 'TSpawn' ? goal!.hops.at(-1)! : goal!.foe);
  const mateBack = mate && nodeOf(mate);
  send([star], 'GO', goal!.hops);
  if (mate) send([mate], 'GO', goal!.hops.length > 1 ? goal!.hops.slice(0, -1) : [back]);
  for (const o of record.orders) o.back = o.unitId === star.id ? back : mateBack;
  m.openerId = star.id;
}

/** O bomb em que a defesa sabe, de ver ou de ouvir, que tem gente chegando. */
function heardAt(m: LiveMatchState): Site | null {
  const { sim } = m;
  if (!sim) return null;
  const known = m.units.filter((u, i) => { const k = sim.know.CT[i]; return u.alive && u.side === 'TR' && !!k && sim.t - k.t < NOISE.sec; });
  const [a, b] = SITES.map((s) => known.filter((u) => metresTo(m, u, siteLandmark(m.mapId, s)) < NOISE.metres).length);
  return Math.max(a, b) < NOISE.men || a === b ? null : a > b ? 'A' : 'B';
}
/** Quem sai para o barulho: os dois mais perto que estão fora dele. Um fica no outro bomb. */
function toNoise(m: LiveMatchState, team: LiveUnit[], site: Site): LiveUnit[] {
  const away = team.filter((u) => nearestSite(m, u) !== site), [anchor] = nearestTo(m, away, siteLandmark(m.mapId, other(site)));
  return nearestTo(m, away.filter((u) => u !== anchor && !inContact(m, u)), siteLandmark(m.mapId, site)).slice(0, 2);
}

/** A saída da chamada. `record` ainda é só nosso: as ordens entram nele por `send`. */
export function launchBook(m: LiveMatchState, record: CallRecord, team: LiveUnit[], send: Send): void {
  const { call, side } = record, site = record.site!;
  const stay = (units: LiveUnit[]) => send(units, 'HOLD', []);
  const rest = () => team.filter((u) => !record.orders.some((o) => o.unitId === u.id));
  record.stage = 0;
  record.stageAt = m.roundElapsedSec;
  const bomb = site && siteLandmark(m.mapId, site);
  switch (call) {
    case 'EXECUTAR': {
      attack(m, site, false);
      const plan = nearestPlan(m, site, true);
      if (plan) {
        m.roundPlanId = plan.id;
        assignPlanRoutes(m, plan, team);
        for (const u of team) if (u.hasC4 && u.route.at(-1) !== bomb) setRoute(u, m.mapId, [bomb]);
      }
      return plan ? team.forEach((u) => record.orders.push({ unitId: u.id, duty: 'GO', to: u.route.at(-1) ?? nodeOf(u) })) : send(team, 'GO', [bomb]);
    }
    case 'CONTATO':
      attack(m, site, true);
      return send(team, 'GO', [bomb], true);
    case 'SPLIT': {
      const [one, two] = splitDoors(m.mapId, site);
      const carrier = team.find((u) => u.hasC4);
      // A dupla é quem está mais perto da segunda porta. A C4 vai com os três.
      const pair = team.filter((u) => u !== carrier).sort((a, b) => metresTo(m, a, two) - metresTo(m, a, one) - (metresTo(m, b, two) - metresTo(m, b, one))).slice(0, 2);
      m.targetSite = site;
      m.roundPlanId = nearestPlan(m, site, true)?.id ?? m.roundPlanId;
      m.trStratLabel = null;
      m.hushed = false;
      const far = Math.max(...team.map((u) => metresTo(m, u, pair.includes(u) ? two : one)));
      m.executeAtClockSec = Math.max(LATE_ROUND_SECONDS - 10, m.roundClockSec - Math.min(24, Math.max(7, (far / RUN_SPEED) * 1.5 + 3)));
      send(team.filter((u) => !pair.includes(u)), 'GO', [one], true);
      return send(pair, 'GO', [two], true);
    }
    case 'MEIO': {
      const spots = trSpots(m.mapId, 'M').map((s) => s.k), mid = spots[0] ?? ctHolds(m.mapId, 'M')[0].k;
      const squad = nearestTo(m, team.filter((u) => !u.hasC4), mid).slice(0, 3);
      const seen = ctHolds(m.mapId, 'M')[0]?.k;
      if (seen) { ask(m, 'TR', 'flash', seen); ask(m, 'TR', 'smoke', seen); }
      squad.forEach((u, i) => send([u], 'GO', [spots.length ? spots[i % spots.length] : mid]));
      stay(rest());
      return waitFor(m, SALLY_WAIT_SEC);
    }
    case 'PICK':
    case 'AVANCO':
      sally(m, record, team, send);
      if (side === 'TR') waitFor(m, SALLY_WAIT_SEC);
      return stay(rest());
    case 'LURK': {
      const away = siteLandmark(m.mapId, other(m.targetSite)), door = doorTo(m.mapId, other(m.targetSite)) ?? away;
      const free = team.filter((u) => !u.hasC4), lurker = free.find((u) => u.role === 'LURKER') ?? nearestTo(m, free, door)[0];
      record.star = lurker.id;
      record.decoy = other(m.targetSite);
      const sec = Math.min(24, Math.max(9, metresTo(m, lurker, door) / (RUN_SPEED * 0.6) + 3));
      m.executeAtClockSec = Math.max(LATE_ROUND_SECONDS, m.roundClockSec - sec);
      send([lurker], 'GO', [door], true);
      return stay(rest());
    }
    case 'POS_CRUZADO':
    case 'JOGAR_BOMBA': {
      const holds = postplantHolds(m.mapId, site) ?? trSpots(m.mapId, site).map((s) => [s.k, s.share] as const);
      const far = (k: string) => pathMetres(m.mapId, k, bomb);
      const cross = call === 'POS_CRUZADO';
      const wide = holds.filter(([k]) => (cross ? far(k) < CROSS_M.far : far(k) >= 12 && far(k) < 45)).map(([k]) => k);
      const posts = cross ? [...new Set([...crossPosts(m, site, holds, team), ...wide])] : wide;
      if (!posts.length) return stay(team);
      const free = [...team];
      for (let i = 0; free.length; i++) {
        const [u] = nearestTo(m, free, posts[i % posts.length]);
        free.splice(free.indexOf(u), 1);
        send([u], 'POST', [posts[i % posts.length]]);
      }
      return;
    }
    case 'CEDER': {
      const leaving = team.filter((u) => nearestSite(m, u) === site);
      const way = findPath(m.mapId, bomb, 'CTSpawn');
      const to = way.find((k) => pathMetres(m.mapId, bomb, k) >= YIELD_M) ?? 'CTSpawn';
      for (const u of leaving) send([u], 'POST', [to]);
      return stay(rest());
    }
    case 'INFO':
      for (const zone of ['M', 'A', 'B'] as const) {
        // O posto mais avançado que os profissionais seguram ali.
        const post = ctHolds(m.mapId, zone).filter((h) => h.share >= 0.05).sort((a, b) => pathMetres(m.mapId, a.k, 'TSpawn') - pathMetres(m.mapId, b.k, 'TSpawn'))[0]?.k;
        const [u] = post ? nearestTo(m, rest(), post) : [];
        if (post && u) { const back = u.route.at(-1) ?? nodeOf(u); send([u], 'POST', [post]); record.orders.at(-1)!.back = back; }
      }
      return stay(rest());
    case 'ROTACAO_CEDO': {
      // O barulho que já se ouviu é o primeiro: não espera outro.
      // Até lá ninguém larga o posto: tirar dois de lugar antes da hora abre os dois bombs.
      const loud = heardAt(m);
      if (loud) {
        record.stage = 1;
        reinforce(m, loud, toNoise(m, team, loud), (u, to) => send([u], 'GO', [to]));
      }
      return stay(rest());
    }
    case 'CRUZADO': {
      const [a, b] = crossPosts(m, site, ctHolds(m.mapId, site).map((h) => [h.k, h.share] as const), team);
      // Quem já troca tiro fica na briga dele: mudar de canto depois dela seria no meio da entrada.
      const pool = team.filter((u) => !inContact(m, u));
      const [one] = nearestTo(m, pool, a ?? bomb), [two] = nearestTo(m, pool.filter((u) => u !== one), b ?? bomb);
      if (!one) return stay(rest());
      if (a) send([one], 'POST', [a]);
      if (b && two) send([two], 'POST', [b]);
      return stay(rest());
    }
    case 'DOBRAR_AWP': {
      const awp = team.find((u) => u.weapon === 'AWP')!;
      const [mate] = nearestTo(m, team.filter((u) => u !== awp), nodeOf(awp));
      record.star = awp.id;
      record.mate = mate?.id;
      if (mate) send([mate], 'POST', [nodeOf(awp)]);
      return stay(rest());
    }
    case 'CACAR_ECO': {
      const keep = team.length > 3 ? SITES.map((s) => nearestTo(m, team, siteLandmark(m.mapId, s))[0]) : nearestTo(m, team, siteLandmark(m.mapId, m.targetSite)).slice(-1);
      const pack = team.filter((u) => !keep.includes(u) && !inContact(m, u));
      for (const u of pack) {
        const back = u.route.at(-1) ?? nodeOf(u);
        send([u], 'GO', findPath(m.mapId, nodeOf(u), 'TSpawn').slice(0, 1));
        record.orders.at(-1)!.back = back;
      }
      return stay(rest());
    }
  }
}

/** A chamada do livro que este lado ainda cumpre. */
function live(m: LiveMatchState, side: Side): CallRecord | undefined {
  const call = openCall(m, side);
  return call && !call.dropped && call.doneAt === undefined && isBookCall(call.call) ? call : undefined;
}
const orderOf = (call: CallRecord | undefined, u: LiveUnit): CallOrder | undefined => call?.orders.find((o) => o.unitId === u.id);
/** Já ouviu e está cumprindo. */
const obeying = (o: CallOrder | undefined): boolean => !!o && !o.way && o.mood !== 'STUBBORN';

/** Quem ainda não saiu, ou recebeu lugar próprio: a execução não puxa ele para o bomb. */
export function isParked(m: LiveMatchState, u: LiveUnit): boolean {
  const call = openCall(m, u.side), order = orderOf(call, u);
  if (!call || call.dropped || !order) return false;
  return order.way !== undefined || (call.doneAt === undefined && call.call === 'LURK' && call.star === u.id && (call.stage ?? 0) < 2);
}

/** Como a chamada do livro põe este jogador agora: quieto no posto, calado no caminho, ou atrás da briga. */
export function callPose(m: LiveMatchState, u: LiveUnit): 'STILL' | 'QUIET' | 'PUSH' | null {
  const call = live(m, u.side), order = orderOf(call, u);
  if (!call || !obeying(order)) return null;
  if (order!.duty === 'POST') return call.call === 'JOGAR_BOMBA' && call.stage ? 'PUSH' : 'STILL';
  if (call.call === 'LURK' && call.star === u.id) return 'QUIET';
  return order!.duty === 'GO' && ['PICK', 'AVANCO', 'CACAR_ECO'].includes(call.call) && !call.stage ? 'PUSH' : null;
}
/** Chamadas em que cada um segue brigando na hora que o round marcou, em vez de abrir na hora em que ouviu. */
export const isPatient = (call: string): boolean => ['MEIO', 'LURK', 'CEDER', 'INFO', 'ROTACAO_CEDO', 'CRUZADO', 'DOBRAR_AWP'].includes(call);
/** O contato vai sem granada até alguém ver o time. */
export const isMute = (m: LiveMatchState): boolean => m.hushed === true && live(m, 'TR')?.call === 'CONTATO';

/** Parte da demora de sempre até a defesa rodar: quem já avisou roda antes, e contra chamada conhecida também. */
export function rotationPace(m: LiveMatchState): number {
  const ours = live(m, 'CT')?.call;
  return (ours === 'ROTACAO_CEDO' ? 0.25 : ours === 'INFO' ? 0.35 : 1) * (1 - 0.5 * (openCall(m, 'TR')?.heat ?? 0));
}
/** O que a repetição tira de quem cumpre a chamada, em pontos de habilidade: o rival já espera por ela. */
const READ_POINTS = 8;
/** Chamada na hora certa dá confiança a quem cumpre, e o treino multiplica; na errada, tira. */
const FIT_POINTS = { good: 2, drilled: 4, bad: -5 };
export function callPoints(m: LiveMatchState, u: LiveUnit): number {
  const call = openCall(m, u.side), order = orderOf(call, u);
  if (!call || !order || call.dropped || call.doneAt !== undefined) return 0;
  const fit = !call.fit || !obeying(order) ? 0 : call.fit > 0 ? FIT_POINTS.good + (FIT_POINTS.drilled * drillOf(m, u.side, call.call)) / 100 : FIT_POINTS.bad;
  return fit - (call.heat ?? 0) * READ_POINTS;
}

/** Põe em marcha quem já ouviu, e leva cada chamada ao próximo passo. */
export function runCalls(m: LiveMatchState): void {
  if (!m.calls?.length) return;
  for (const side of ['TR', 'CT'] as const) {
    const call = openCall(m, side);
    if (!call || call.dropped) continue;
    if (isStale(m, call)) lapse(m, call);
    else if (call.orders.some((o) => o.way)) startOrders(m, call);
    if (live(m, side)) advance(m, live(m, side)!);
  }
}

/** O round já é outro: a C4 caiu no chão depois da chamada, ou a defesa rodou para o bomb que ela não era. */
const isStale = (m: LiveMatchState, call: CallRecord): boolean => call.call !== 'SAVE'
  && ((m.c4State === 'planted' && !call.planted) || (call.side === 'CT' && m.ctRotated && !!call.site && call.site !== m.targetSite));

/** Quem ainda não tinha saído não sai mais: a ordem velha tiraria ele de onde o round precisa dele agora. */
function lapse(m: LiveMatchState, call: CallRecord, change: Partial<CallRecord> = {}): void {
  const orders = call.orders.map(({ way, ...o }) => (way ? { ...o, lost: true as const } : o));
  if (change.doneAt !== undefined || call.orders.some((o) => o.way)) noteCall(m, call.id, { orders, ...change });
}

function startOrders(m: LiveMatchState, call: CallRecord): void {
  const now = m.roundElapsedSec;
  let changed = false;
  const orders = call.orders.map((o) => {
    if (!o.way) return o;
    const u = m.units.find((x) => x.id === o.unitId)!, { way, ...rest } = o;
    if (u.alive && !u.fleeing && (now < o.starts! || inContact(m, u))) return o;
    changed = true;
    if (u.alive && !u.fleeing) setRoute(u, m.mapId, way);
    return rest;
  });
  if (changed) noteCall(m, call.id, { orders });
}

function advance(m: LiveMatchState, call: CallRecord): void {
  const now = m.roundElapsedSec, stage = call.stage ?? 0, since = now - (call.stageAt ?? call.at);
  const unit = (id?: string) => m.units.find((u) => u.id === id && u.alive);
  const men = (duty?: CallDuty) => call.orders.filter((o) => !duty || o.duty === duty).flatMap((o) => unit(o.unitId) ?? []);
  const next = (to = stage + 1) => noteCall(m, call.id, { stage: to, stageAt: now });
  const done = () => lapse(m, call, { doneAt: now });
  /** Nova ordem no meio da chamada: quem ainda não ouviu a primeira recebe esta no lugar dela, e quem teimou segue na dele. */
  const move = (units: LiveUnit[], way: (u: LiveUnit) => string[]) => {
    const orders = call.orders.map((o) => {
      const u = units.find((x) => x.id === o.unitId);
      if (!u || o.mood === 'STUBBORN' || inContact(m, u)) return o;
      const to = way(u);
      if (o.way) return { ...o, way: to, to: to.at(-1) ?? o.to };
      setRoute(u, m.mapId, to);
      return { ...o, to: to.at(-1) ?? o.to };
    });
    noteCall(m, call.id, { orders });
    call = m.calls!.find((c) => c.id === call.id)!;
  };
  const planted = m.c4State === 'planted';
  // A C4 no chão encerra o que era de antes dela, menos quem cedeu o bomb para retomar junto.
  if (planted && !call.planted && !(call.call === 'CEDER' && m.c4Site === call.site)) return done();
  readByRival(m, call);
  const kills = m.roundKills.filter((k) => k.t >= call.at);
  const [star, mate] = [unit(call.star), unit(call.mate)];
  switch (call.call) {
    case 'SPLIT': {
      if (stage) return;
      const [one, two] = splitDoors(m.mapId, call.site!);
      const at = (door: string) => men().filter((u) => call.orders.find((o) => o.unitId === u.id)!.to === door && nodeOf(u) === door && idle(u)).length;
      const missing = men().filter((u) => !idle(u)).length;
      if (m.roundPhase === 'execute' || (at(one) && at(two) && missing <= 1)) enterSplit(m, call);
      return;
    }
    case 'PICK':
    case 'AVANCO': {
      const traded = kills.some((k) => k.killerId === call.star || k.killerId === call.mate);
      if (!stage && call.star && (traded || !star || since > SALLY_SEC)) {
        const back = new Map(call.orders.map((o) => [o.unitId, o.back]));
        // Quem a rotação ou a execução já mandou para o bomb segue para lá.
        const called = m.ctRotated || m.roundPhase === 'execute' ? siteLandmark(m.mapId, m.targetSite) : null;
        move([star, mate].filter((u) => u !== undefined && !u.route.includes(back.get(u.id) ?? '') && u.route.at(-1) !== called) as LiveUnit[], (u) => [back.get(u.id) ?? nodeOf(u)]);
        if (m.openerId === call.star) m.openerId = null;
        return next();
      }
      if (!call.star || (stage && since > 5)) done();
      return;
    }
    case 'MEIO': {
      const there = men('GO').filter(idle).length;
      if (!stage && there >= Math.min(2, men('GO').length)) return next();
      if ((stage && since > MID_HELD_SEC) || m.roundPhase === 'execute' || since > SALLY_WAIT_SEC * 2) done();
      return;
    }
    case 'LURK': {
      if (!stage && star && idle(star) && m.roundPhase === 'setup') m.executeAtClockSec = m.roundClockSec;
      if (!stage && m.roundPhase === 'execute') return next(1);
      // A defesa rodou, ou a briga começou do outro lado: ele entra pelas costas.
      if (stage === 1 && star && (m.ctRotated || since > LURK_WAIT_SEC)) {
        const [away, bomb] = [siteLandmark(m.mapId, call.decoy!), siteLandmark(m.mapId, m.targetSite)];
        move([star], () => [away, bomb]);
        next(2);
      }
      return;
    }
    case 'JOGAR_BOMBA':
      // O clique do kit chama todo mundo de uma vez.
      if (!stage && m.defuseProgressSec > 0.3) {
        move(men(), () => [siteLandmark(m.mapId, call.site!)]);
        next();
      }
      return;
    case 'CEDER':
      if (planted && !stage) {
        m.retakeAtC4Sec = null;
        m.retakeGo = false;
        for (const u of alive(m, 'CT')) if (!inContact(m, u)) setRoute(u, m.mapId, [siteLandmark(m.mapId, call.site!)]);
        return next();
      }
      if (!planted && m.ctRotated && m.targetSite !== call.site) done();
      return;
    case 'INFO':
      // Viu, avisou e saiu: quem estava na frente volta para o lugar dele.
      if (m.ctRotated || (m.sim && m.noticedClockSec != null)) {
        const back = new Map(call.orders.map((o) => [o.unitId, o.back]));
        if (!m.ctRotated && !stage) move(men('POST'), (u) => [back.get(u.id) ?? nodeOf(u)]);
        if (m.ctRotated) done(); else if (!stage) next();
      }
      return;
    case 'ROTACAO_CEDO': {
      if (m.ctRotated) return done();
      const loud = stage ? null : heardAt(m);
      if (!loud) return;
      // Sair agora também é obedecer: quem ensaiou arranca antes.
      const sent = new Map<string, Partial<CallOrder>>();
      reinforce(m, loud, toNoise(m, men(), loud), (u, to) => { const heard = obey(m, u, call.call, call.id, false); sent.set(u.id, { ...heard, duty: 'GO', to, ...(heard.mood !== 'STUBBORN' && { way: [to] }) }); });
      return noteCall(m, call.id, { orders: call.orders.map((o) => ({ ...o, ...sent.get(o.unitId) })), stage: 1, stageAt: now });
    }
    case 'CRUZADO':
      if (m.ctRotated && m.targetSite !== call.site) done();
      return;
    case 'DOBRAR_AWP': {
      if (!star || m.ctRotated) return done();
      // Matou, troca de lugar com a dupla junto: o segundo tiro do mesmo canto é o que eles esperam.
      if (!stage && kills.some((k) => k.killerId === call.star)) {
        const zone = zoneOf(m.mapId, nodeOf(star)), to = ctHolds(m.mapId, zone).filter((h) => h.k !== nodeOf(star) && metresTo(m, star, h.k) < SALLY_M).sort((a, b) => b.share - a.share)[0]?.k;
        if (to) move([star, mate].filter((u) => u !== undefined), () => [to]);
        next();
      }
      return;
    }
    case 'CACAR_ECO': {
      const pack = men('GO'), lost = kills.some((k) => call.orders.some((o) => o.duty === 'GO' && o.unitId === k.victimId));
      if (lost || stage >= HUNT.legs || m.roundPhase === 'execute' || !pack.length) {
        const back = new Map(call.orders.map((o) => [o.unitId, o.back]));
        move(pack, (u) => [back.get(u.id) ?? nodeOf(u)]);
        return done();
      }
      if (since > HUNT.every) {
        move(pack, (u) => findPath(m.mapId, nodeOf(u), 'TSpawn').slice(0, 1));
        next();
      }
    }
  }
}

/** As duas portas ao mesmo tempo. */
function enterSplit(m: LiveMatchState, call: CallRecord): void {
  attack(m, call.site!, false);
  const orders = call.orders.map((o) => {
    const u = m.units.find((x) => x.id === o.unitId)!, bomb = siteLandmark(m.mapId, call.site!);
    if (!u.alive || o.mood === 'STUBBORN') return o;
    if (o.way) return { ...o, way: [bomb], to: bomb };
    setRoute(u, m.mapId, [bomb]);
    return { ...o, to: bomb };
  });
  noteCall(m, call.id, { orders, stage: 1, stageAt: m.roundElapsedSec });
}
/** A hora marcada chegou com o split em andamento: entra pelas portas dele, e não por um plano da casa. */
export function entersByCall(m: LiveMatchState): boolean {
  const call = live(m, 'TR');
  if (call?.call !== 'SPLIT' || call.stage) return false;
  enterSplit(m, call);
  return true;
}

/** Chamada repetida: o rival responde antes de ver. A defesa já roda; o ataque troca de bomb se este ficou marcado. */
function readByRival(m: LiveMatchState, call: CallRecord): void {
  if ((call.heat ?? 0) < KNOWN_HEAT || call.noticedAt !== null || m.c4State !== 'carried' || m.roundElapsedSec < call.at + READ_SEC) return;
  if (call.side === 'TR') {
    if (m.roundPhase !== 'execute') return;
    m.hushed = false;
    m.noticedClockSec = m.noticedClockSec ?? m.roundClockSec;
  } else {
    const rival = openCall(m, 'TR');
    if (!call.site || m.roundPhase !== 'setup' || (rival && !rival.dropped)) return;
    // Cedido, o bomb vira o alvo deles. Reforçado ou cruzado, deixa de ser.
    aimAt(m, call.call === 'CEDER' ? call.site : other(call.site));
  }
  noteCall(m, call.id, { noticedAt: m.roundElapsedSec });
}
