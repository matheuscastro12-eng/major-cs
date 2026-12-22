/**
 * Diretor de história: decide quais cenas da biblioteca acontecem, aplica as escolhas do
 * usuário e escreve as reações do feed.
 */
import {
  MAX_ROSTER, adjustRelationship, average, bookMoney, bumpPlayer, bumpTeam, clamp, money, newId, refreshFinances, refreshPlayer, userRoster, userTeam,
} from './dynamics';
import { pushPost } from './feed';
import { moveUp, sellPlayer } from './market';
import { STORY_LIBRARY, storyContext } from './narrativeLibrary';
import type { Cast, StoryTemplate } from './narrativeLibrary';
import { createRng } from './rng';
import type { Rng } from './rng';
import { MAP_POOL } from '../types';
import type { CareerState, EventCategory, EventEffect, InboxEvent, MapId, MatchResult, SocialPost } from './types';

export { STORY_LIBRARY } from './narrativeLibrary';

const INBOX_LIMIT = 60;
const MAX_OPEN_EVENTS = 5;
export const IGNORED_CHOICE = 'ignored';

const isOpen = (event: InboxEvent): boolean => event.resolvedChoiceId === undefined;
export const openEvents = (state: CareerState): InboxEvent[] => state.inbox.filter(isOpen);

// ───────────── Seleção ─────────────

export interface EligibleStory {
  templateId: string;
  category: EventCategory;
  weight: number;
}

function onCooldown(state: CareerState, template: StoryTemplate): boolean {
  return state.inbox.some((e) => e.templateId === template.id && (isOpen(e) || (e.season === state.season && state.week - e.week < template.cooldown)));
}

/** Histórias que cabem no estado atual, da mais provável para a menos. Não usa sorteio. */
export function eligibleEvents(state: CareerState): EligibleStory[] {
  const ctx = storyContext(state);
  return STORY_LIBRARY.flatMap((template) => {
    if (template.scripted || onCooldown(state, template)) return [];
    const cast = template.cast(ctx, null);
    const weight = cast ? template.weight(ctx, cast) : 0;
    return weight > 0 ? [{ templateId: template.id, category: template.category, weight }] : [];
  }).sort((a, b) => b.weight - a.weight);
}

/** (rascunho) Escreve uma cena no inbox. Devolve null se o elenco dela não existe mais. */
function stage(state: CareerState, template: StoryTemplate, subjectId: string | null, rng: Rng): InboxEvent | null {
  const ctx = storyContext(state);
  const cast: Cast | null = template.cast(ctx, subjectId);
  if (!cast) return null;
  const draft = template.write(ctx, cast, rng);
  const event: InboxEvent = {
    id: newId(state, 'evt'), templateId: template.id, season: state.season, week: state.week, category: template.category,
    title: draft.title, headline: draft.headline, body: draft.body, senderName: draft.sender[0], senderRole: draft.sender[1],
    urgency: template.urgency, choices: draft.choices, subjectId: cast.a?.id ?? null,
    expiresWeek: state.week + (template.urgency === 'critical' ? 1 : 2),
  };
  state.inbox = [event, ...state.inbox].slice(0, INBOX_LIMIT);
  return event;
}

const templateById = (id: string): StoryTemplate | undefined => STORY_LIBRARY.find((t) => t.id === id);

/** (rascunho) Encena um molde específico, se ele couber no estado atual. */
export function stageStory(state: CareerState, templateId: string, subjectId: string | null, rng: Rng): InboxEvent | null {
  const template = templateById(templateId);
  return template ? stage(state, template, subjectId, rng) : null;
}

/** (rascunho) Prazo vencido: não decidir também é uma decisão, e o time percebe. */
function expireSilently(state: CareerState): void {
  for (const event of state.inbox) {
    if (!isOpen(event) || (event.season === state.season && event.expiresWeek >= state.week)) continue;
    event.resolvedChoiceId = IGNORED_CHOICE;
    const severity = event.urgency === 'critical' ? 8 : event.urgency === 'high' ? 5 : 2;
    const team = userTeam(state);
    if (event.category === 'board' || event.category === 'sponsor') {
      bumpTeam(team, 'boardConfidence', -severity);
      event.outcomeSummary = `Você não respondeu. Confiança da diretoria caiu ${severity}.`;
    } else if (event.category === 'press') {
      bumpTeam(team, 'fanHype', -severity);
      event.outcomeSummary = `Sem resposta, a imprensa escreveu a própria versão. Hype caiu ${severity}.`;
    } else {
      const subject = event.subjectId ? state.players[event.subjectId] : undefined;
      if (subject) bumpPlayer(subject, 'morale', -severity * 1.5);
      bumpTeam(team, 'chemistry', -severity / 2);
      event.outcomeSummary = 'O silêncio foi ouvido no vestiário. Moral e química sentiram.';
    }
  }
}

/** (rascunho) Vira a semana narrativa: vence prazos, cobra promessas antigas e abre histórias novas. */
export function generateWeeklyEvents(state: CareerState, rng: Rng, count?: number): InboxEvent[] {
  expireSilently(state);
  const created: InboxEvent[] = [];
  const due = state.followUps.filter((f) => f.dueWeek <= state.week);
  state.followUps = state.followUps.filter((f) => f.dueWeek > state.week);
  for (const follow of due) {
    const event = stageStory(state, follow.templateId, follow.subjectId, rng);
    if (event) created.push(event);
  }
  const wanted = count ?? (rng.chance(0.45) ? 2 : 1);
  for (let i = 0; i < wanted && openEvents(state).length < MAX_OPEN_EVENTS; i++) {
    // Categoria que já apareceu nesta semana pesa menos: variedade antes de repetição.
    const seen = new Set(state.inbox.filter((e) => e.season === state.season && state.week - e.week <= 1).map((e) => e.category));
    const options = eligibleEvents(state);
    if (options.length === 0) break;
    const pick = options[rng.weighted(options.map((o) => o.weight * (seen.has(o.category) ? 0.35 : 1)))];
    const event = stageStory(state, pick.templateId, null, rng);
    if (event) created.push(event);
  }
  return created;
}

/** (rascunho) Caixa de entrada do primeiro dia. */
export function seedInbox(state: CareerState, rng: Rng): void {
  stageStory(state, 'kickoff', null, rng);
  generateWeeklyEvents(state, rng, 1);
}

// ───────────── Consequências ─────────────

/** (rascunho) */
export function applyEffects(state: CareerState, effects: readonly EventEffect[], label: string, rng: Rng): void {
  const team = userTeam(state);
  for (const effect of effects) {
    switch (effect.kind) {
      case 'player': {
        const player = state.players[effect.playerId];
        if (player) bumpPlayer(player, effect.meter, effect.delta);
        break;
      }
      case 'squad':
        for (const player of userRoster(state)) bumpPlayer(player, effect.meter, effect.delta);
        break;
      case 'team': bumpTeam(team, effect.meter, effect.delta); break;
      case 'budget': bookMoney(state, label, effect.delta); break;
      case 'relationship': adjustRelationship(state.players, effect.a, effect.b, effect.delta); break;
      case 'attribute': {
        const player = state.players[effect.playerId];
        if (player) {
          player[effect.key] = clamp(player[effect.key] + effect.delta, 1, 99);
          refreshPlayer(player);
        }
        break;
      }
      case 'mapMastery': {
        const maps: readonly MapId[] = effect.map === 'all' ? MAP_POOL : [effect.map];
        for (const map of maps) team.mapMastery[map] = clamp(team.mapMastery[map] + effect.delta);
        break;
      }
      case 'role': {
        const player = state.players[effect.playerId];
        if (player) {
          player.role = effect.role;
          refreshPlayer(player);
        }
        break;
      }
      case 'salary': {
        const player = state.players[effect.playerId];
        if (player) player.contract.salary = Math.round((player.contract.salary * effect.multiplier) / 100) * 100;
        break;
      }
      case 'extend': {
        const player = state.players[effect.playerId];
        if (player) player.contract.endSeason = Math.max(player.contract.endSeason, state.season) + effect.seasons;
        break;
      }
      case 'sponsorPatience': {
        const sponsor = team.sponsors.find((s) => s.id === effect.sponsorId);
        if (sponsor) sponsor.patience = clamp(sponsor.patience + effect.delta);
        break;
      }
      case 'sponsorSign': team.sponsors.push({ ...effect.sponsor }); break;
      case 'sponsorDrop': team.sponsors = team.sponsors.filter((s) => s.id !== effect.sponsorId); break;
      case 'sell': sellPlayer(state, effect.playerId, effect.toTeamId, effect.fee, rng); break;
      case 'promote': if (team.rosterIds.length < MAX_ROSTER) moveUp(state, effect.prospectId, rng); break;
      case 'jetlag': state.jetlag = clamp(state.jetlag + effect.delta); break;
      case 'followUp':
        state.followUps.push({ templateId: effect.templateId, dueWeek: state.week + Math.max(1, effect.inWeeks), subjectId: effect.subjectId });
        break;
    }
  }
  refreshFinances(team, state.players);
}

/** Traduz uma consequência para texto curto, para a UI mostrar chips de impacto. */
export function describeEffect(state: CareerState, effect: EventEffect): string {
  const signed = (value: number): string => `${value > 0 ? '+' : ''}${Math.round(value)}`;
  const nick = (id: string): string => state.players[id]?.nick ?? 'jogador';
  const meter = { morale: 'Moral', form: 'Forma', fatigue: 'Fadiga', chemistry: 'Química', fanHype: 'Hype', boardConfidence: 'Diretoria' };
  const key: Partial<Record<string, string>> = { ego: 'Ego', loyalty: 'Lealdade', professionalism: 'Profissionalismo', tiltResistance: 'Resistência ao tilt', ambition: 'Ambição', composure: 'Compostura', reflex: 'Reflexo' };
  switch (effect.kind) {
    case 'player': return `${nick(effect.playerId)}: ${meter[effect.meter]} ${signed(effect.delta)}`;
    case 'squad': return `Elenco: ${meter[effect.meter]} ${signed(effect.delta)}`;
    case 'team': return `${meter[effect.meter]} ${signed(effect.delta)}`;
    case 'budget': return `Caixa ${effect.delta > 0 ? '+' : ''}${money(effect.delta)}`;
    case 'relationship': return `${nick(effect.a)} e ${nick(effect.b)} ${signed(effect.delta)}`;
    case 'attribute': return `${nick(effect.playerId)}: ${key[effect.key] ?? effect.key} ${signed(effect.delta)}`;
    case 'mapMastery': return `${effect.map === 'all' ? 'Todos os mapas' : effect.map} ${signed(effect.delta)}`;
    case 'role': return `${nick(effect.playerId)} muda de função`;
    case 'salary': return `Salário de ${nick(effect.playerId)} ${signed((effect.multiplier - 1) * 100)}%`;
    case 'extend': return `Contrato de ${nick(effect.playerId)}: +${effect.seasons} temporada(s)`;
    case 'sponsorPatience': return `Paciência do patrocinador ${signed(effect.delta)}`;
    case 'sponsorSign': return `Novo patrocínio: ${money(effect.sponsor.monthly)}/mês`;
    case 'sponsorDrop': return 'Perde o patrocinador';
    case 'sell': return `Vende ${nick(effect.playerId)} por ${money(effect.fee)}`;
    case 'promote': return `${nick(effect.prospectId)} sobe para o principal`;
    case 'jetlag': return `Jetlag ${signed(effect.delta)}`;
    case 'followUp': return 'Isso ainda vai voltar';
  }
}

/** Resolve um dilema. Evento já resolvido, vencido ou escolha inexistente devolvem o mesmo estado. */
export function applyEventChoice(state: CareerState, eventId: string, choiceId: string): CareerState {
  const event = state.inbox.find((e) => e.id === eventId);
  const choice = event?.choices.find((c) => c.id === choiceId);
  if (!event || !choice || !isOpen(event)) return state;

  const next = structuredClone(state);
  const rng = createRng(next.rngState);
  const target = next.inbox.find((e) => e.id === eventId) as InboxEvent;
  target.resolvedChoiceId = choiceId;
  let summary = choice.outcome;
  applyEffects(next, choice.effects, event.title, rng);
  if (choice.gamble) {
    const won = rng.chance(choice.gamble.chance);
    applyEffects(next, won ? choice.gamble.success : choice.gamble.failure, event.title, rng);
    summary = `${summary} ${won ? choice.gamble.successText : choice.gamble.failureText}`;
  }
  target.outcomeSummary = summary;
  if (choice.socialText) {
    const outlet = event.category === 'transfer_leak' ? 'HLTV' : event.category === 'press' ? 'Dust2BR' : rng.pick(['X', 'Dust2BR', 'InsideCS'] as const);
    const mood = average(userRoster(next).map((p) => p.morale)) - average(userRoster(state).map((p) => p.morale));
    pushPost(next, { outlet, text: choice.socialText, weight: event.urgency === 'critical' ? 4 : 3, sentiment: mood > 1 ? 'positive' : mood < -1 ? 'negative' : 'neutral' });
  }
  next.rngState = rng.state();
  return next;
}

// ───────────── Reações ─────────────

export type FeedTrigger =
  | { kind: 'match'; result: MatchResult; upset: boolean }
  | { kind: 'crisis'; reason: 'losing_streak' | 'broke' | 'fired' }
  | { kind: 'ranking'; from: number; to: number };

/** (rascunho) Publica reações ao que acabou de acontecer. */
export function reactOnFeed(state: CareerState, trigger: FeedTrigger, rng: Rng): SocialPost[] {
  const team = userTeam(state);
  switch (trigger.kind) {
    case 'match': {
      const { result, upset } = trigger;
      const won = result.winner === 0;
      const rival = state.teams[result.teamIds[1]];
      const score = result.mapsWon.join('-');
      const best = result.scoreboard.find((r) => r.playerId === result.mvpId) ?? result.scoreboard[0];
      const worst = [...result.scoreboard].filter((r) => r.slot === 0).sort((a, b) => a.rating - b.rating)[0];
      const maps = result.maps.map((m) => `${m.score[0]}-${m.score[1]}`).join(', ');
      const posts = [pushPost(state, {
        outlet: 'HLTV', sentiment: won ? 'positive' : 'negative', weight: upset ? 4 : 3,
        text: won
          ? `${upset ? 'Zebra! ' : ''}${team.name} vence ${rival.name} por ${score} (${maps}). ${best.nick} termina com ${best.rating.toFixed(2)} de rating.`
          : `${rival.name} supera ${team.name} por ${[...result.mapsWon].reverse().join('-')}. ${best.nick} é o melhor em campo com ${best.rating.toFixed(2)}.`,
      })];
      const fan = won
        ? rng.pick([
          `${best.nick} de ${best.rating.toFixed(2)} e tem gente que ainda pergunta por que eu acordo cedo pra ver CS.`,
          `Ganhamos e eu nem precisei jogar o controle na parede. ${team.tag} tá voando.`,
          `Pode printar: ${team.name} vai incomodar muita gente este ano.`,
          `${best.nick} jogou com o monitor ligado hoje.`,
        ])
        : rng.pick([
          `${worst.nick} com ${worst.rating.toFixed(2)} de rating. Eu ainda acredito, mas acredito sentado.`,
          'Vou dormir. Se alguém perguntar, eu não vi esse jogo.',
          `Quem fez esse veto do ${team.tag}? Só quero conversar.`,
          `Perder faz parte. Perder assim é talento. Boa, ${team.tag}.`,
        ]);
      posts.push(pushPost(state, { outlet: 'X', sentiment: won ? 'positive' : 'negative', weight: 2, text: fan }));
      const clutcher = [...result.scoreboard].filter((r) => r.slot === 0).sort((a, b) => b.clutches - a.clutches)[0];
      if (clutcher.clutches >= 2) {
        posts.push(pushPost(state, { outlet: 'Dust2BR', sentiment: 'positive', weight: 2, text: `${clutcher.nick} venceu ${clutcher.clutches} clutches contra ${rival.name}. Gelo puro.` }));
      }
      return posts;
    }
    case 'crisis': {
      const text = {
        losing_streak: `Crise no ${team.name}? Mais uma derrota e a pressão sobre ${state.managerName} aumenta.`,
        broke: `Fontes: ${team.name} enfrenta dificuldades para fechar as contas do mês.`,
        fired: `Oficial: ${state.managerName} não é mais técnico do ${team.name}.`,
      }[trigger.reason];
      return [pushPost(state, { outlet: 'HLTV', sentiment: 'negative', weight: trigger.reason === 'fired' ? 5 : 3, text })];
    }
    case 'ranking': {
      if (trigger.to >= trigger.from) return [];
      return [pushPost(state, { outlet: 'InsideCS', sentiment: 'positive', weight: 2, text: `${team.name} sobe de #${trigger.from} para #${trigger.to} no ranking mundial.` })];
    }
  }
}

/** (rascunho) Coletiva pós-jogo, no tom do resultado. Uma nova coletiva encerra a anterior sem punição. */
export function openPressConference(state: CareerState, won: boolean, upset: boolean, rng: Rng): InboxEvent | null {
  for (const event of state.inbox) {
    if (isOpen(event) && event.templateId.startsWith('press_')) {
      event.resolvedChoiceId = IGNORED_CHOICE;
      event.outcomeSummary = 'O jogo seguinte chegou antes da resposta.';
    }
  }
  return stageStory(state, won ? (upset ? 'press_upset' : 'press_win') : 'press_loss', null, rng);
}
