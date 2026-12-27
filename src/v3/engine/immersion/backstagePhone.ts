// Celular de bastidor: DMs de agentes, insiders e rivais, e a rede social da cena. Resposta mexe em moral, pressão e hype.
import { makeRng, pick } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import { clamp, hashSeed } from '../career.ts';
import type { PhoneStory } from '../career/phone/types.ts';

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
  /** A conversa é sobre um jogador só: o que muda nele. `weeks` é o prazo da renovação prometida. Só a carreira de técnico tem. */
  one?: { nick: string; morale: number; bond: number; weeks?: number };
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
  /** De quem se fala. Conversa antiga não guarda. */
  playerId?: string;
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
  /** Ligações, comentários e quem lembra. Só a carreira de técnico tem, e save antigo ganha na primeira vez que o celular toca. */
  story?: PhoneStory;
}

const MESSAGE_LIMIT = 40;
const POST_LIMIT = 40;
/** Nível em que a pressão não ajuda nem atrapalha. */
export const NEUTRAL_PRESSURE = 35;
const NEUTRAL_HYPE = 30;

/** Fatos do save. O celular só espalha boato com um pé na verdade. */
export type PhoneFact =
  | { kind: 'CONTRATO'; nick: string; months: number; playerId?: string }
  | { kind: 'MORAL'; nick: string; playerId?: string }
  /** Jogou com o técnico em outro clube e quer vir. */
  | { kind: 'ANTIGO'; nick: string; clubName: string; playerId: string }
  | { kind: 'ALVO'; nick: string; clubName: string }
  | { kind: 'INTERESSE'; clubName: string; pct: number }
  | Gossip;
/** O que rende boato na rede, mas ninguém pergunta por mensagem. */
type Gossip = { kind: 'PALAVRA'; nick: string } | { kind: 'SAIDA'; nick: string };
type AgentFact = Exclude<PhoneFact, Gossip>;
const isForAgent = (fact: PhoneFact): fact is AgentFact => fact.kind !== 'PALAVRA' && fact.kind !== 'SAIDA';

export interface PhoneContext {
  season: number;
  week: number;
  /** Clube na carreira de técnico, nick na solo. */
  protagonist: string;
  rival: { name: string; star: string } | null;
  facts: PhoneFact[];
  seed: string;
  /** Frase que já saiu demais nesta temporada. Só a carreira de técnico conta. */
  stale?: (text: string) => boolean;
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

/** Uma mensagem direta para o técnico. */
export const dm = (phone: BackstagePhone, ctx: Pick<PhoneContext, 'season' | 'week'>, draft: Pick<PhoneMessage, 'from' | 'senderName' | 'body' | 'replies' | 'playerId'>): BackstagePhone => ({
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

/** Com o jogador na conversa, a resposta mexe com ele e não com os cinco. */
const about = (fact: { nick: string; playerId?: string }, base: PhoneReply, morale: number, bond: number, weeks?: number): PhoneReply =>
  (fact.playerId ? { ...base, effects: { ...base.effects, morale: 0, one: { nick: fact.nick, morale, bond, ...(weeks && { weeks }) } } } : base);
/** Prazo de quem ouviu "conversamos esta semana". */
const RENEW_WEEKS = 3;

const agentMessage = (fact: AgentFact): Pick<PhoneMessage, 'from' | 'senderName' | 'body' | 'replies' | 'playerId'> => {
  const senderName = 'Otávio Prado, agente';
  const who = 'playerId' in fact && fact.playerId ? { playerId: fact.playerId } : {};
  switch (fact.kind) {
    case 'ALVO': return {
      from: 'AGENTE', senderName, body: `${fact.nick} (${fact.clubName}) toparia ouvir um projeto. Posso dizer que você perguntou?`,
      replies: [
        reply('sondar', 'Pode sondar, sem alarde', [0, 2, 4], 'O nome começou a circular. Discretamente, para os padrões da cena.'),
        reply('negar', 'Confio no elenco que tenho', [3, 0, 0], 'O print chegou ao vestiário, e caiu bem.'),
      ],
    };
    case 'ANTIGO': return {
      from: 'AGENTE', senderName, ...who, body: `${fact.nick} (${fact.clubName}) perguntou de você. Jogaria com você de novo, se houver vaga.`,
      replies: [
        about(fact, reply('chamar', 'Diz que a porta está aberta', [0, 1, 3], `${fact.nick} leu a resposta em voz alta para o agente.`), 0, 5),
        about(fact, reply('agora-nao', 'Agora não, tenho um time para montar', [0, -2, 0], `${fact.nick} respondeu com um joinha. Só um joinha.`), 0, -5),
      ],
    };
    case 'CONTRATO': return {
      from: 'AGENTE', senderName, ...who, body: `${monthsLeft(fact.months, 'Falta 1 mês', `Faltam ${fact.months} meses`)} de contrato para ${fact.nick}. Tem clube me ligando. Só avisando.`,
      replies: [
        about(fact, reply('segurar', 'Ele é nosso. Conversamos esta semana', [3, 1, 0], `${fact.nick} soube da resposta antes do treino.`), 6, 3, RENEW_WEEKS),
        about(fact, reply('blefe', 'Se tiver proposta, manda', [-4, 3, 3], 'O agente achou graça. O jogador, não.'), -8, -6),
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
      from: 'AGENTE', senderName, ...who, body: `${fact.nick} me ligou ontem. Longo. Vale uma conversa sua antes da próxima partida.`,
      replies: [
        about(fact, reply('conversar', 'Vou falar com ele hoje', [4, -2, 0], 'Meia hora de conversa e um treino diferente.'), 10, 4),
        about(fact, reply('ignorar', 'Todo mundo tem fase ruim', [-4, 2, 0], 'A resposta foi parar no grupo.'), -8, -6),
      ],
    };
  }
};

const rumorText = (fact: PhoneFact, protagonist: string): string => {
  switch (fact.kind) {
    case 'ALVO': return `Me contaram que ${protagonist} perguntou por ${fact.nick} (${fact.clubName}). Guardem este post.`;
    case 'CONTRATO': return `${fact.nick} tem ${monthsLeft(fact.months, '1 mês', `${fact.months} meses`)} de contrato e ninguém falou em renovar. Fica a dica.`;
    case 'MORAL': return `Clima estranho em ${protagonist}: ${fact.nick} saiu do servidor sem dar tchau.`;
    case 'ANTIGO': return `${fact.nick} seguiu ${protagonist} aqui. Coincidência, dizem.`;
    case 'PALAVRA': return `${fact.nick} esperava uma coisa do técnico e ouviu outra. O clima em ${protagonist} azedou.`;
    case 'SAIDA': return `Ainda não aprendi a ver ${protagonist} sem ${fact.nick}.`;
    case 'INTERESSE': return `Olheiro da ${fact.clubName} foi visto assistindo ${protagonist}. Mais de uma vez.`;
  }
};

const TAUNTS = [
  'Separem a pipoca. E o lenço.', 'A gente nem abriu a demo de vocês. Precisa?', 'Vai de default mesmo ou vão tentar ganhar?', 'Prometo que o segundo tempo começa mais cedo.',
];

const TAUNT_REPLY = 'Printado. A gente se vê no servidor';

/** Provocação da véspera. Responder na mesma moeda dá hype e cobra em pressão. */
function trashTalk(phone: BackstagePhone, ctx: PhoneContext, rng: Rng): BackstagePhone {
  if (!ctx.rival) return phone;
  const heard = phone.messages.filter((m) => m.from === 'RIVAL').slice(0, TAUNTS.length - 1).map((m) => m.body);
  const left = TAUNTS.filter((x) => !heard.includes(x) && !ctx.stale?.(x));
  if (!left.length) return phone;
  const taunt = pick(rng, left);
  const next = post(phone, ctx, 'TRETA', `Fã-clube de ${ctx.rival.name} já marcou ${ctx.protagonist}: “${taunt}”`, rng);
  // A mesma conversa cansa: na carreira, o resto da provocação corre nos comentários.
  if (ctx.stale?.(TAUNT_REPLY)) return next;
  return dm(next, ctx, {
    from: 'RIVAL', senderName: `Torcida de ${ctx.rival.name}`, body: taunt,
    replies: [
      reply('responder', TAUNT_REPLY, [3, 7, 9], 'O print passou de mil curtidas antes do almoço.'),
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
    from: 'AMIGO', senderName: 'Bia (lan do bairro)', body: 'Vi teu nome na DRAFT5 e gritei no ônibus. Não esquece da gente quando chegar lá.',
    replies: [reply('abraco', 'Vocês vão de convidados no Major', [3, -2, 1], 'Já tem gente escolhendo a camisa.'), reply('correria', 'Correria aqui, depois te ligo', [-1, -4, 0], 'Ela entendeu. Mais ou menos.')],
  });
  const [fact] = ctx.facts.filter(isForAgent);
  if (fact) phone = dm(post(phone, ctx, 'RUMOR', rumorText(fact, ctx.protagonist), rng), ctx, agentMessage(fact));
  return trashTalk(phone, ctx, rng);
}

const ECHO_WEEKS = 8;
const weekOf = ({ season, week }: { season: number; week: number }) => season * SEASON_WEEKS + week;

/** Virada da semana: hype e pressão voltam aos poucos ao normal, e chega coisa nova. */
export function advancePhoneWeek(phone: BackstagePhone, ctx: PhoneContext): BackstagePhone {
  const rng = makeRng(hashSeed(`${ctx.seed}-celular-${ctx.season}-${ctx.week}`));
  let next = shiftPhone(phone, (NEUTRAL_PRESSURE - phone.pressure) * 0.2, (NEUTRAL_HYPE - phone.hype) * 0.1);
  // O mesmo boato e a mesma pergunta só voltam depois de um tempo.
  const heard = new Set([...phone.posts, ...phone.messages].filter((x) => weekOf(ctx) - weekOf(x) < ECHO_WEEKS).map((x) => x.body));
  const rumors = ctx.facts.map((f) => rumorText(f, ctx.protagonist)).filter((x) => !heard.has(x) && !ctx.stale?.(x));
  const talks = ctx.facts.filter(isForAgent).map(agentMessage).filter((x) => !heard.has(x.body) && !ctx.stale?.(x.replies[0].label));
  if (rumors.length && rng() < 0.45) next = post(next, ctx, 'RUMOR', pick(rng, rumors), rng);
  if (talks.length && rng() < 0.35) next = dm(next, ctx, pick(rng, talks));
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
  /** O campeonato que acabou de ser vencido. */
  trophy?: string;
  /** Já tinha outra taça neste clube. */
  oneMore?: true;
  lostFinal?: true;
  /** O dono do lance do jogo. */
  star?: { nick: string; feat: 'CLUTCH' | 'ACE' | 'MVP'; n: number };
}

/** O que a torcida diz, do assunto maior ao menor: a taça, a zebra, a virada, o lance e o placar. */
function fanLines({ protagonist: us, opponentName: them, ...m }: PhoneMatch): string[] {
  if (m.trophy) return m.major ? [`${us} CAMPEÃO DO MAJOR. Liguei chorando para a agenda inteira.`]
    : [`Vi ${us} levantar a taça do ${m.trophy} e ainda não dormi.`, ...(m.oneMore ? [`Mais uma na estante de ${us}: ${m.trophy}. Vai faltar prateleira.`] : [])];
  if (m.lostFinal) return [`Final perdida para ${them}. Dói mais que dez derrotas na fase de grupos.`];
  if (m.won) {
    if (m.upset) return [`EU FALEI. ${us} ${m.score} ${them}. Quem apostou contra apaga a conta.`];
    if (m.comeback) return [`Desliguei no intervalo e me arrependo até agora. ${us} virou.`];
    if (m.star?.feat === 'CLUTCH' && m.star.n >= 3) return [`Esse 1v${m.star.n} de ${m.star.nick} contra ${them} virou meu papel de parede.`];
    if (m.star?.feat === 'ACE') return [`Ace de ${m.star.nick} contra ${them}. Já vi doze vezes e vou ver de novo.`];
    return [
      `${m.score}. ${us} passeou ou eu estou emocionado?`, `Dormir tranquilo hoje. Valeu, ${us}.`, `${us} ganhou e eu já estou fazendo conta do ranking.`,
      ...(m.star ? [`${m.star.nick} jogou outro jogo hoje. ${them} ainda está procurando.`] : []),
    ];
  }
  if (m.upset) return [`Perder para ${them} era a única coisa que não podia.`, `${them} nem era favorito e levou. Hoje eu não abro a rede.`, `Alguém me explica ${m.score} para ${them}? Sem pressa.`];
  return [`${m.score} para ${them}. Amanhã eu paro de assistir. Mentira.`, `Alguém leva uma smoke para ${us}, por favor.`, `Derrota para ${them}. Quem viu até o fim merece desconto na camisa.`];
}
const FAN_ECHO = 6;

/** A rede depois do jogo. */
export function reactToMatch(phone: BackstagePhone, m: PhoneMatch, seed: string, stale?: (text: string) => boolean): BackstagePhone {
  const rng = makeRng(hashSeed(`${seed}-rede`));
  const lines = fanLines(m);
  const said = phone.posts.filter((p) => p.kind === 'TORCIDA').slice(0, FAN_ECHO).map((p) => p.body);
  const live = stale ? lines.filter((x) => !stale(x)) : lines;
  const fresh = live.filter((x) => !said.includes(x));
  // Tudo o que a torcida diria já foi dito demais: ela só curte.
  const next = live.length ? post(phone, m, 'TORCIDA', pick(rng, fresh.length ? fresh : live), rng) : phone;
  const weight = m.major ? 2 : 1;
  return shiftPhone(
    next,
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
