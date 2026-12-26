// Celular de bastidor: DMs de agentes, insiders e rivais, e a rede social da cena. Resposta mexe em moral, pressão e hype.
import { makeRng, pick } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { clamp, hashSeed } from '../career.ts';

export type PhoneSender = 'AGENTE' | 'INSIDER' | 'RIVAL' | 'AMIGO';

export interface PhoneEffects {
  morale: number;
  pressure: number;
  hype: number;
  /** Rivalidade com o clube de quem provocou. Só a carreira de técnico tem. */
  rivalry?: number;
  /** Conhecimento do jogador de quem o agente falou. Só a carreira de técnico tem. */
  scouted?: number;
  /** Confiança do coach. Só a carreira solo tem. */
  trust?: number;
}

export interface PhoneReply {
  id: string;
  label: string;
  effects: PhoneEffects;
  outcome: string;
}

export interface PhoneMessage {
  id: string;
  from: PhoneSender;
  senderName: string;
  body: string;
  season: number;
  week: number;
  read: boolean;
  /** Vazio em mensagem só informativa. */
  replies: PhoneReply[];
  answeredId: string | null;
  /** O que a resposta mexeu, já com os limites. Ausente em conversa respondida antes de o save guardar isto. */
  moved?: PhoneEffects;
}

export type SocialPostKind = 'RUMOR' | 'TRETA' | 'TORCIDA' | 'IMPRENSA';

export interface SocialPost {
  id: string;
  kind: SocialPostKind;
  handle: string;
  body: string;
  likes: number;
  reposts: number;
  season: number;
  week: number;
}

export interface BackstagePhone {
  /** Mais recente primeiro. */
  messages: PhoneMessage[];
  /** Mais recente primeiro. */
  posts: SocialPost[];
  /** 0..100: quanto se fala do time. */
  hype: number;
  /** 0..100: quanto isso pesa no vestiário. */
  pressure: number;
  nextId: number;
}

const MESSAGE_LIMIT = 40;
const POST_LIMIT = 40;
/** Nível em que a pressão não ajuda nem atrapalha. */
export const NEUTRAL_PRESSURE = 35;
const NEUTRAL_HYPE = 30;

/** Fatos do save. O celular só espalha boato com um pé na verdade. */
export type PhoneFact =
  | { kind: 'CONTRATO'; nick: string; months: number }
  | { kind: 'MORAL'; nick: string }
  | { kind: 'ALVO'; nick: string; clubName: string }
  | { kind: 'INTERESSE'; clubName: string; pct: number };

export interface PhoneContext {
  season: number;
  week: number;
  /** Clube na carreira de técnico, nick na solo. */
  protagonist: string;
  rival: { name: string; star: string } | null;
  facts: PhoneFact[];
  seed: string;
}

const HANDLES: Record<SocialPostKind, string[]> = {
  RUMOR: ['@vazou_no_ts', '@fonte_do_lobby', '@insider_da_banana'],
  TRETA: ['@treta_no_mid', '@corta_do_cs'],
  TORCIDA: ['@setor_b_oficial', '@bancada_cs', '@torcida_1v5'],
  IMPRENSA: ['@plantao_cs', '@placar_final'],
};

const post = (phone: BackstagePhone, ctx: Pick<PhoneContext, 'season' | 'week'>, kind: SocialPostKind, body: string, rng: Rng): BackstagePhone => {
  const likes = Math.round((180 + rng() * 900) * (0.6 + phone.hype / 25));
  const item: SocialPost = { id: `x-${phone.nextId}`, kind, handle: pick(rng, HANDLES[kind]), body, likes, reposts: Math.round(likes * (0.08 + rng() * 0.14)), season: ctx.season, week: ctx.week };
  return { ...phone, nextId: phone.nextId + 1, posts: [item, ...phone.posts].slice(0, POST_LIMIT) };
};

/** Um torcedor comenta algo que o clube fez. */
export const postFan = (phone: BackstagePhone, at: Pick<PhoneContext, 'season' | 'week'>, body: string, rng: Rng): BackstagePhone => post(phone, at, 'TORCIDA', body, rng);

const dm = (phone: BackstagePhone, ctx: Pick<PhoneContext, 'season' | 'week'>, draft: Pick<PhoneMessage, 'from' | 'senderName' | 'body' | 'replies'>): BackstagePhone => ({
  ...phone, nextId: phone.nextId + 1,
  messages: [{ ...draft, id: `dm-${phone.nextId}`, season: ctx.season, week: ctx.week, read: false, answeredId: null }, ...phone.messages].slice(0, MESSAGE_LIMIT),
});

const reply = (id: string, label: string, [morale, pressure, hype]: [number, number, number], outcome: string): PhoneReply =>
  ({ id, label, effects: { morale, pressure, hype }, outcome });

export const shiftPhone = (phone: BackstagePhone, pressure: number, hype: number): BackstagePhone => ({
  ...phone, pressure: clamp(Math.round(phone.pressure + pressure), 0, 100), hype: clamp(Math.round(phone.hype + hype), 0, 100),
});

/** Meses de contrato: um só pede o verbo no singular. */
const monthsLeft = (months: number, one: string, many: string) => (months === 1 ? one : many);

const agentMessage = (fact: PhoneFact): Pick<PhoneMessage, 'from' | 'senderName' | 'body' | 'replies'> => {
  const senderName = 'Otávio Prado, agente';
  switch (fact.kind) {
    case 'ALVO': return {
      from: 'AGENTE', senderName, body: `${fact.nick} (${fact.clubName}) toparia ouvir um projeto. Posso dizer que você perguntou?`,
      replies: [
        reply('sondar', 'Pode sondar, sem alarde', [0, 2, 4], 'O nome começou a circular. Discretamente, para os padrões da cena.'),
        reply('negar', 'Confio no elenco que tenho', [3, 0, 0], 'O print chegou ao vestiário, e caiu bem.'),
      ],
    };
    case 'CONTRATO': return {
      from: 'AGENTE', senderName, body: `${monthsLeft(fact.months, 'Falta 1 mês', `Faltam ${fact.months} meses`)} de contrato para ${fact.nick}. Tem clube me ligando. Só avisando.`,
      replies: [
        reply('segurar', 'Ele é nosso. Conversamos esta semana', [3, 1, 0], `${fact.nick} soube da resposta antes do treino.`),
        reply('blefe', 'Se tiver proposta, manda', [-4, 3, 3], 'O agente achou graça. O jogador, não.'),
      ],
    };
    case 'INTERESSE': return {
      from: 'AGENTE', senderName, body: `Conversei com a ${fact.clubName}. Interesse em ${fact.pct}%. Continue aparecendo no servidor.`,
      replies: [
        reply('foco', 'Foco no treino, o resto vem', [2, -3, 0], 'O agente salvou a resposta como exemplo.'),
        reply('aparecer', 'Posta que estou aberto a propostas', [0, 5, 6], 'A frase rodou a cena em uma hora.'),
      ],
    };
    case 'MORAL': return {
      from: 'AGENTE', senderName, body: `${fact.nick} me ligou ontem. Longo. Vale uma conversa sua antes da próxima partida.`,
      replies: [
        reply('conversar', 'Vou falar com ele hoje', [4, -2, 0], 'Meia hora de conversa e um treino diferente.'),
        reply('ignorar', 'Todo mundo tem fase ruim', [-4, 2, 0], 'A resposta foi parar no grupo.'),
      ],
    };
  }
};

const rumorText = (fact: PhoneFact, protagonist: string): string => {
  switch (fact.kind) {
    case 'ALVO': return `Me contaram que ${protagonist} perguntou por ${fact.nick} (${fact.clubName}). Guardem este post.`;
    case 'CONTRATO': return `${fact.nick} tem ${monthsLeft(fact.months, '1 mês', `${fact.months} meses`)} de contrato e ninguém falou em renovar. Fica a dica.`;
    case 'MORAL': return `Clima estranho em ${protagonist}: ${fact.nick} saiu do servidor sem dar tchau.`;
    case 'INTERESSE': return `Olheiro da ${fact.clubName} foi visto assistindo ${protagonist}. Mais de uma vez.`;
  }
};

const TAUNTS = [
  'Separem a pipoca. E o lenço.', 'A gente nem abriu a demo de vocês. Precisa?', 'Vai de default mesmo ou vão tentar ganhar?', 'Prometo que o segundo tempo começa mais cedo.',
];

/** Provocação da véspera. Responder na mesma moeda dá hype e cobra em pressão. */
function trashTalk(phone: BackstagePhone, ctx: PhoneContext, rng: Rng): BackstagePhone {
  if (!ctx.rival) return phone;
  const taunt = pick(rng, TAUNTS);
  const next = post(phone, ctx, 'TRETA', `Fã-clube de ${ctx.rival.name} já marcou ${ctx.protagonist}: “${taunt}”`, rng);
  return dm(next, ctx, {
    from: 'RIVAL', senderName: `Torcida de ${ctx.rival.name}`, body: taunt,
    replies: [
      reply('responder', 'Printado. A gente se vê no servidor', [3, 7, 9], 'O print passou de mil curtidas antes do almoço.'),
      reply('classe', 'Bom jogo para vocês', [1, -4, 1], 'Classe também rende manchete, só que menor.'),
      reply('silenciar', 'Silenciar a conversa', [0, -6, -2], 'Celular no armário até o fim do mapa.'),
    ],
  });
}

/** Já nasce com conversa, boato e provocação na tela. */
export function createBackstagePhone(ctx: PhoneContext): BackstagePhone {
  const rng = makeRng(hashSeed(`${ctx.seed}-celular`));
  let phone: BackstagePhone = { messages: [], posts: [], hype: NEUTRAL_HYPE, pressure: NEUTRAL_PRESSURE, nextId: 1 };
  phone = post(phone, ctx, 'IMPRENSA', `Começa a caminhada de ${ctx.protagonist}. Quem já está no trem?`, rng);
  phone = post(phone, ctx, 'TORCIDA', `Eu só peço uma coisa a ${ctx.protagonist}: não me faz torcer para pistol.`, rng);
  phone = dm(phone, ctx, {
    from: 'AMIGO', senderName: 'Bia (lan do bairro)', body: 'Vi teu nome na HLTV e gritei no ônibus. Não esquece da gente quando chegar lá.',
    replies: [reply('abraco', 'Vocês vão de convidados no Major', [3, -2, 1], 'Já tem gente escolhendo a camisa.'), reply('correria', 'Correria aqui, depois te ligo', [-1, -4, 0], 'Ela entendeu. Mais ou menos.')],
  });
  const [fact] = ctx.facts;
  if (fact) phone = dm(post(phone, ctx, 'RUMOR', rumorText(fact, ctx.protagonist), rng), ctx, agentMessage(fact));
  return trashTalk(phone, ctx, rng);
}

/** Virada da semana: hype e pressão voltam aos poucos ao normal, e chega coisa nova. */
export function advancePhoneWeek(phone: BackstagePhone, ctx: PhoneContext): BackstagePhone {
  const rng = makeRng(hashSeed(`${ctx.seed}-celular-${ctx.season}-${ctx.week}`));
  let next = shiftPhone(phone, (NEUTRAL_PRESSURE - phone.pressure) * 0.2, (NEUTRAL_HYPE - phone.hype) * 0.1);
  if (ctx.facts.length && rng() < 0.45) next = post(next, ctx, 'RUMOR', rumorText(pick(rng, ctx.facts), ctx.protagonist), rng);
  if (ctx.facts.length && rng() < 0.35) next = dm(next, ctx, agentMessage(pick(rng, ctx.facts)));
  if (rng() < 0.5) next = trashTalk(next, ctx, rng);
  return next;
}

export interface PhoneMatch {
  season: number;
  week: number;
  protagonist: string;
  opponentName: string;
  won: boolean;
  upset: boolean;
  comeback: boolean;
  major: boolean;
  score: string;
}

/** A rede depois do jogo. */
export function reactToMatch(phone: BackstagePhone, m: PhoneMatch, seed: string): BackstagePhone {
  const rng = makeRng(hashSeed(`${seed}-rede`));
  const text = m.won
    ? m.upset ? `EU FALEI. ${m.protagonist} ${m.score} ${m.opponentName}. Quem apostou contra apaga a conta.`
      : m.comeback ? `Desliguei no intervalo e me arrependo até agora. ${m.protagonist} virou.`
        : pick(rng, [`${m.score}. ${m.protagonist} passeou ou eu estou emocionado?`, `Dormir tranquilo hoje. Valeu, ${m.protagonist}.`])
    : m.upset ? `Perder para ${m.opponentName} era a única coisa que não podia.`
      : pick(rng, [`${m.score} para ${m.opponentName}. Amanhã eu paro de assistir. Mentira.`, `Alguém leva uma smoke para ${m.protagonist}, por favor.`]);
  const weight = m.major ? 2 : 1;
  return shiftPhone(
    post(phone, m, 'TORCIDA', text, rng),
    (m.won ? (m.upset ? -5 : -2) : m.upset ? 9 : 4) * weight, (m.won ? (m.upset || m.comeback ? 9 : 3) : m.upset ? 2 : -3) * weight,
  );
}

/** Medidores de um jogador só. O elenco não tem: cada um tem a sua moral, e o hype é o da rede. */
export type PhoneOwner = Pick<PhoneEffects, 'morale' | 'hype'>;

/** O que a resposta mexe se for dada agora: medidor em 0 ou em 100 não passa dali. */
export function phoneMoves(phone: BackstagePhone, { morale, pressure, hype }: PhoneEffects, owner?: PhoneOwner): PhoneEffects {
  const by = (now: number, delta: number) => clamp(Math.round(now + delta), 0, 100) - now;
  return { morale: owner ? by(owner.morale, morale) : morale, pressure: by(phone.pressure, pressure), hype: by(owner?.hype ?? phone.hype, hype) };
}

/** Aplica pressão e hype aqui e devolve os efeitos: a moral é da carreira. effects null = nada mudou. */
export function answerPhoneMessage(phone: BackstagePhone, messageId: string, replyId: string, owner?: PhoneOwner): { phone: BackstagePhone; effects: PhoneEffects | null } {
  const message = phone.messages.find((m) => m.id === messageId);
  const chosen = message?.replies.find((r) => r.id === replyId);
  if (!message || message.answeredId || !chosen) return { phone, effects: null };
  const next = shiftPhone(phone, chosen.effects.pressure, chosen.effects.hype);
  const moved = phoneMoves(phone, chosen.effects, owner);
  return {
    effects: chosen.effects,
    phone: { ...next, messages: next.messages.map((m) => (m.id === messageId ? { ...m, read: true, answeredId: replyId, moved } : m)) },
  };
}

export function markPhoneRead(phone: BackstagePhone, messageId: string): BackstagePhone {
  if (!phone.messages.some((m) => m.id === messageId && !m.read)) return phone;
  return { ...phone, messages: phone.messages.map((m) => (m.id === messageId ? { ...m, read: true } : m)) };
}

/** Quanto a pressão pesa na partida, em pontos de moral. */
export const pressureWeight = (phone: BackstagePhone): number => clamp((NEUTRAL_PRESSURE - phone.pressure) * 0.12, -8, 4);
/** Pontos de moral que a pressão tira (ou dá) no começo da partida. */
export const pressureMoraleShift = (phone: BackstagePhone): number => Math.round(pressureWeight(phone));
