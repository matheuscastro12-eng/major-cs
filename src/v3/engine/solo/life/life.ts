// A vida fora do servidor. Puro: recebe o save, devolve outro. Quem mexe em medidor é o `apply` do motor.
import type { PlayerRole } from '../../../types.ts';
import { roleScore } from '../../career.ts';
import { hash01 } from '../../career/depth/state.ts';
import { shiftPhone } from '../../immersion/backstagePhone.ts';
import { withReceipt } from '../receipts.ts';
import type { SoloCareerState, SoloMatchRecord, SoloPlayer } from '../types.ts';
import { canTalk, getSoloRoom, lifeOf, lifeWeek, shiftSoloBonds, talkEffects, withLife } from './room.ts';
import type { SoloTone } from './room.ts';
import { choicesOf, ROLE_REST, roleWait, SCENE_ORDER, SOLO_SCENES } from './scenes.ts';
import type { PactTerms, SceneAct, SceneChoice, SceneEffects, SoloKit } from './scenes.ts';
import type { SoloLifeNote, SoloPact, SoloScene, SoloSceneFacts, SoloSceneId } from './types.ts';

const KEPT_NOTES = 40;
/** Semanas de respiro entre uma cena e outra. As que têm hora não esperam. */
const PACE = 2;
/** Semanas a mais que o clube de fora espera quando você abre a conversa. */
export const LONGER = 2;
/** Aumento de quem fica. */
export const STAY_RAISE = 1.1;
/** O clube novo paga mais luvas para quem força a saída. */
export const FORCED_BONUS = 1.25;

const termsOf = (script: SoloSceneId, choice: string): PactTerms | undefined => SOLO_SCENES[script].choices.find((c) => c.id === choice)?.pact;

/** Medidores, celular e relações, de uma vez. */
function live(state: SoloCareerState, { pressure = 0, bond = 0, room = 0, ...effects }: SceneEffects, facts: SoloSceneFacts, kit: SoloKit): SoloCareerState {
  let next = kit.apply(state, effects);
  if (pressure) next = { ...next, immersion: { ...next.immersion, phone: shiftPhone(next.immersion.phone, pressure, 0) } };
  const mates = getSoloRoom(next).filter((p) => p.kind !== 'COACH');
  if (room) next = shiftSoloBonds(next, mates.map((p) => p.id), room);
  if (bond && facts.playerId && mates.some((p) => p.id === facts.playerId)) next = shiftSoloBonds(next, [facts.playerId], bond);
  return next;
}

// ─── Função ──────────────────────────────────────────────────────────────────

/** A mesma pessoa, medida pela régua de outra função. */
const asRole = (player: SoloPlayer, role: PlayerRole): SoloPlayer => ({ ...player, role, overall: Math.min(player.potential, roleScore(role, player.attributes)) });
export const canChangeSoloRole = (state: SoloCareerState, role?: PlayerRole): boolean => !state.liveMatch && !roleWait(state) && role !== state.player.role;
export { ROLE_REST, roleWait as soloRoleWait };
/** Pedir a troca custa com o coach. Quando é ele quem pede, não. */
const ASKED_ROLE = -6;
/** Troca de função de verdade: a régua do OVR e a vaga disputada passam a ser as da nova. */
export function changeRole(state: SoloCareerState, role: PlayerRole, kit: SoloKit, asked = true): SoloCareerState {
  if (!canChangeSoloRole(state, role)) return state;
  const next = withLife({ ...state, player: asRole(state.player, role) }, { roleAbsWeek: lifeWeek(state) });
  return asked ? kit.apply(next, { coachTrust: ASKED_ROLE }) : next;
}

// ─── Cenas ───────────────────────────────────────────────────────────────────

/** A cena ainda faz sentido? Proposta que já saiu da mesa não tem o que responder. */
export function getSoloScene(state: SoloCareerState): SoloScene | null {
  const { scene } = lifeOf(state);
  if (!scene || state.liveMatch || scene.absWeek !== lifeWeek(state)) return null;
  const about = scene.script === 'GRINGA' ? scene.facts.clubId : scene.script === 'MULTA' ? scene.facts.rivalId : undefined;
  return about && !state.offers.some((o) => o.clubId === about) ? null : scene;
}

export interface SoloSceneOption {
  id: string;
  /** Quanto custa em dinheiro e se dá para pagar. */
  cost: number;
  affordable: boolean;
  /** Relação com quem está na cena. */
  bond: number;
  /** Relação com o time inteiro. */
  room: number;
  /** O combinado que nasce desta resposta. */
  pact: PactTerms | null;
  /** O que muda além dos medidores. */
  act: SceneAct | null;
}
export const soloSceneOptions = (state: SoloCareerState): SoloSceneOption[] => {
  const scene = getSoloScene(state);
  return scene ? choicesOf(state, scene.script).map((c) => {
    const { bond = 0, room = 0 } = c.effects(state, scene.facts);
    const cost = c.cost?.(state) ?? 0;
    return { id: c.id, cost, affordable: cost <= state.wealth, bond, room, pact: c.pact ?? null, act: c.act ?? null };
  }) : [];
};

function act(state: SoloCareerState, choice: SceneChoice, { facts }: SoloScene, kit: SoloKit): SoloCareerState {
  const offers = (change: (o: SoloCareerState['offers'][number]) => SoloCareerState['offers']) => ({ ...state, offers: state.offers.flatMap(change) });
  const wanted = facts.rivalId;
  switch (choice.act) {
    case 'MUDA_FUNCAO': return facts.role ? changeRole(state, facts.role, kit, false) : state;
    case 'ESTICA_PRAZO': return offers((o) => [o.clubId === facts.clubId ? { ...o, expiresAbsWeek: o.expiresAbsWeek + LONGER } : o]);
    case 'RECUSA_PROPOSTA': return offers((o) => (o.clubId === facts.clubId ? [] : [o]));
    case 'FORCA_SAIDA': return offers((o) => [o.clubId === wanted ? { ...o, signingBonus: Math.round((o.signingBonus * FORCED_BONUS) / 50) * 50 } : o]);
    case 'FICA_COM_AUMENTO': return {
      ...offers((o) => (o.clubId === wanted ? [] : [o])), contract: state.contract && { ...state.contract, salaryK: Math.round(state.contract.salaryK * STAY_RAISE * 10) / 10 },
    };
    default: return state;
  }
}

const noteOf = (scene: SoloScene, choice: string | null): SoloLifeNote => ({ ...scene, choice });
const keepNotes = (notes: SoloLifeNote[]) => notes.slice(0, KEPT_NOTES);

/** A resposta dada, sem recibo. Sem cena, sem dinheiro ou com partida aberta, devolve o mesmo estado. */
export function playScene(state: SoloCareerState, choiceId: string, kit: SoloKit): SoloCareerState {
  const scene = getSoloScene(state);
  const choice = scene && choicesOf(state, scene.script).find((c) => c.id === choiceId);
  if (!scene || !choice || (choice.cost?.(state) ?? 0) > state.wealth) return state;
  const next = live(act(state, choice, scene, kit), choice.effects(state, scene.facts), scene.facts, kit);
  const life = lifeOf(next);
  const pact: SoloPact[] = choice.pact ? [{
    id: scene.id, script: scene.script, choice: choice.id, facts: scene.facts, sinceAbsWeek: lifeWeek(state), maps: choice.pact.maps, rating: choice.pact.rating, played: [],
  }] : [];
  return withLife(next, { scene: null, pacts: [...life.pacts, ...pact], notes: keepNotes([noteOf(scene, choice.id), ...life.notes]) });
}

/** O que cumprir e o que quebrar o combinado mexem, contados de hoje. */
export function pactAfter(state: SoloCareerState, pact: Pick<SoloPact, 'script' | 'choice' | 'facts'>, kept: boolean, kit: SoloKit): SoloCareerState {
  const terms = termsOf(pact.script, pact.choice);
  if (!terms) return state;
  const effects = kept ? terms.kept : terms.broken;
  // O salário que o time segurou volta com metade a mais.
  return live(state, kept && pact.script === 'SALARIO_ATRASADO' ? { ...effects, wealth: Math.round((pact.facts.n ?? 0) * 1.5) } : effects, pact.facts, kit);
}

/** Só acaba com o clube o que foi combinado com ele. */
const ANYWHERE: SoloSceneId[] = ['TESTE', 'BAGRE_DA_VEZ', 'RIVAL_PROVOCA'];

/** A semana virou: a cena que ninguém respondeu vira lembrança, e um fato novo pode puxar outra. */
export function turnSoloLife(state: SoloCareerState, kit: SoloKit): SoloCareerState {
  const { scene, notes, seen } = lifeOf(state);
  let next = scene ? withLife(state, { scene: null, notes: keepNotes([noteOf(scene, null), ...notes]) }) : state;
  // Uma coisa por vez: o dilema da semana já é o assunto.
  if (next.pendingEvent || next.liveMatch) return next;
  const now = lifeWeek(next);
  const last = Math.max(-PACE, ...Object.values(seen));
  for (const script of SCENE_ORDER) {
    const spec = SOLO_SCENES[script];
    const before = seen[script];
    if (before !== undefined && now - before < spec.rest) continue;
    if (!spec.hot && now - last < PACE) continue;
    if (lifeOf(next).pacts.some((p) => p.script === script)) continue;
    const facts = spec.when(next, kit);
    if (!facts) continue;
    // A segunda vez conta a outra versão.
    const told = notes.find((n) => n.script === script)?.v;
    const v = told === undefined ? Math.floor(hash01(`${next.seed}-${now}-${script}`) * spec.says) : (told + 1) % spec.says;
    next = withLife(next, { scene: { id: `cena-${now}-${script}`, script, v, place: spec.place, who: spec.who, facts, absWeek: now }, seen: { ...seen, [script]: now } });
    break;
  }
  return next;
}

/** Vitória com boa atuação aproxima o time; noite ruim na derrota afasta. Até certo ponto: o resto é conversa. */
const GOOD_NIGHT = 1.25;
const BAD_NIGHT = 0.8;
const MATCH_BOND: [number, number] = [35, 65];

/** O jogo acabou: a relação com o time sente e os combinados andam. `next` já tem o resultado em history[0] e o recibo da partida. */
export function lifeAfterMatch(before: SoloCareerState, after: SoloCareerState, record: SoloMatchRecord, kit: SoloKit): SoloCareerState {
  const mates = getSoloRoom(before).filter((p) => p.kind !== 'COACH' && p.kind !== 'AMIGO').map((p) => p.id);
  const by = record.result === 'V' && record.rating >= GOOD_NIGHT ? 1 : record.result === 'D' && record.rating < BAD_NIGHT ? -1 : 0;
  let next = by ? shiftSoloBonds(after, mates, by, MATCH_BOND) : after;
  const { pacts } = lifeOf(next);
  if (!pacts.length) return next;
  const moved = pacts.map((p) => ({ ...p, played: [...p.played, record.rating] }));
  next = withLife(next, { pacts: moved.filter((p) => p.played.length < p.maps) });
  for (const pact of moved.filter((p) => p.played.length >= p.maps)) next = closePact(next, pact, kit);
  return next;
}

export const pactMean = ({ played }: Pick<SoloPact, 'played'>): number => (played.length ? played.reduce((a, b) => a + b, 0) / played.length : 0);
function closePact(state: SoloCareerState, pact: SoloPact, kit: SoloKit): SoloCareerState {
  const kept = Math.round(pactMean(pact) * 100) >= Math.round(pact.rating * 100);
  let next = pactAfter(state, pact, kept, kit);
  if (kept && pact.script === 'TESTE' && pact.facts.clubId) next = kit.offer(next, pact.facts.clubId);
  next = withLife(next, { notes: lifeOf(next).notes.map((n) => (n.id === pact.id ? { ...n, kept } : n)) });
  return withReceipt(state, next, { kind: 'COMBINADO', name: pact.script, note: kept ? 'CUMPRIU' : 'QUEBROU', notes: [{ code: 'MEDIA', value: pact.maps, rating: Math.round(pactMean(pact) * 100) / 100 }] });
}

/** Assinou com outro clube, ficou livre ou subiu da base: a gente em volta mudou. */
export function lifeAfterMove(before: SoloCareerState, next: SoloCareerState): SoloCareerState {
  if (!next.life) return next;
  const life = lifeOf(next);
  const same = before.contract?.clubId === next.contract?.clubId;
  const here = new Set(getSoloRoom(next).map((p) => p.id));
  return withLife(next, {
    // A cena de hoje era com a gente de antes.
    scene: same ? life.scene : null,
    pacts: life.pacts.filter((p) => (p.script === 'TESTE' ? p.facts.clubId !== next.contract?.clubId : same ? p.script !== 'BASE_IMPACIENTE' : ANYWHERE.includes(p.script))),
    bonds: same ? life.bonds : Object.fromEntries(Object.entries(life.bonds).filter(([id]) => here.has(id) || id === 'amigo-lan')),
  });
}

// ─── Vestiário ───────────────────────────────────────────────────────────────

/** Uma conversa puxada por semana, sem recibo. */
export function talk(state: SoloCareerState, personId: string, tone: SoloTone, kit: SoloKit): SoloCareerState {
  const person = getSoloRoom(state).find((p) => p.id === personId);
  if (!person || !canTalk(state)) return state;
  const { effects, bond } = talkEffects(person, tone);
  return withLife(shiftSoloBonds(kit.apply(state, effects), [personId], bond), { talkedAbsWeek: lifeWeek(state) });
}
