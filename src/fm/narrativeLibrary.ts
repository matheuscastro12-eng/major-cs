/**
 * Biblioteca de histórias. Cada molde declara QUEM pode viver a cena (`cast`), QUANDO ela é
 * provável (`weight`) e O QUE acontece (`write`). `cast` devolve null quando a cena não cabe no
 * estado atual, então toda história nasce de algo que está de fato acontecendo no time.
 *
 * Regra editorial: os jogadores são pessoas reais. As cenas tratam de rotina esportiva (ego,
 * função, cansaço, contrato). Nada de crime, doping, manipulação de resultado ou vida íntima.
 */
import { MAP_LABELS } from '../types';
import {
  average, clamp, expectedSalary, marketValue, money, pairsOf, relationOf, seasonRating, startersOf, userRoster, userStarters, userTeam,
} from './dynamics';
import { fakeSponsor } from './names';
import type { Rng } from './rng';
import type {
  AcademyProspect, CareerState, EventCategory, EventChoice, EventEffect, EventGamble, FMPlayer, FMTeam, MapId, MatchHistoryEntry,
  PlayerMeter, Sponsor, TeamMeter, Urgency,
} from './types';

export interface StoryContext {
  state: CareerState;
  team: FMTeam;
  roster: FMPlayer[];
  starters: FMPlayer[];
  morale: number;
  lastMatch: MatchHistoryEntry | null;
  /** Derrotas seguidas até agora. */
  losingStreak: number;
  /** A próxima partida ou a próxima semana é em LAN. */
  lanAhead: boolean;
  /** Valor em dólares proporcional à folha: 1 = um mês de despesas. */
  cost: (months: number) => number;
  open: (id: string) => boolean;
}

export interface Cast {
  a?: FMPlayer;
  b?: FMPlayer;
  rival?: FMTeam;
  sponsor?: Sponsor;
  prospect?: AcademyProspect;
}

export interface StoryDraft {
  title: string;
  headline: string;
  body: string;
  sender: [name: string, role: string];
  choices: EventChoice[];
}

export interface StoryTemplate {
  id: string;
  category: EventCategory;
  urgency: Urgency;
  /** Semanas até poder repetir. */
  cooldown: number;
  /** Só aparece por encadeamento, pós-jogo ou abertura de temporada. */
  scripted?: boolean;
  cast: (ctx: StoryContext, subjectId: string | null) => Cast | null;
  weight: (ctx: StoryContext, cast: Cast) => number;
  write: (ctx: StoryContext, cast: Cast, rng: Rng) => StoryDraft;
}

export function storyContext(state: CareerState): StoryContext {
  const team = userTeam(state);
  const roster = userRoster(state);
  const next = state.calendar[state.week];
  const firstWin = state.history.findIndex((m) => m.won);
  return {
    state, team, roster, starters: userStarters(state), morale: average(roster.map((p) => p.morale)),
    lastMatch: state.history[0] ?? null,
    losingStreak: firstWin === -1 ? state.history.length : firstWin,
    lanAhead: Boolean(state.pendingFixture?.isLan || next?.isLan),
    cost: (months) => Math.max(1000, Math.round((Math.max(8_000, team.monthlyBurn) * months) / 500) * 500),
    open: (id) => state.inbox.some((e) => e.templateId === id && e.resolvedChoiceId === undefined),
  };
}

// ───────────── Atalhos para escrever consequências ─────────────

const squad = (meter: PlayerMeter, delta: number): EventEffect => ({ kind: 'squad', meter, delta });
const on = (player: FMPlayer, meter: PlayerMeter, delta: number): EventEffect => ({ kind: 'player', playerId: player.id, meter, delta });
const club = (meter: TeamMeter, delta: number): EventEffect => ({ kind: 'team', meter, delta });
const cash = (delta: number): EventEffect => ({ kind: 'budget', delta });
const bond = (a: FMPlayer, b: FMPlayer, delta: number): EventEffect => ({ kind: 'relationship', a: a.id, b: b.id, delta });
const trait = (player: FMPlayer, key: 'ego' | 'loyalty' | 'professionalism' | 'tiltResistance' | 'ambition' | 'composure', delta: number): EventEffect =>
  ({ kind: 'attribute', playerId: player.id, key, delta });
const train = (map: MapId | 'all', delta: number): EventEffect => ({ kind: 'mapMastery', map, delta });
const later = (templateId: string, inWeeks: number, subject: FMPlayer | null = null): EventEffect =>
  ({ kind: 'followUp', templateId, inWeeks, subjectId: subject?.id ?? null });
/** Todo mundo sente, menos quem está no centro da história. */
const mates = (ctx: StoryContext, except: FMPlayer, meter: PlayerMeter, delta: number): EventEffect[] =>
  ctx.roster.filter((p) => p !== except).map((p) => on(p, meter, delta));

function choice(id: string, label: string, hint: string, effects: EventEffect[], outcome: string, socialText: string | null = null, gamble: EventGamble | null = null): EventChoice {
  return { id, label, hint, effects, outcome, socialText, gamble };
}

const risk = (chance: number, success: EventEffect[], successText: string, failure: EventEffect[], failureText: string): EventGamble =>
  ({ chance: Math.round(clamp(chance, 0.1, 0.9) * 100) / 100, success, successText, failure, failureText });

// ───────────── Atalhos para escalar o elenco ─────────────

const top = <T>(items: readonly T[], score: (item: T) => number): T | undefined => [...items].sort((x, y) => score(y) - score(x))[0];
const byId = (ctx: StoryContext, id: string | null): FMPlayer | undefined => ctx.roster.find((p) => p.id === id);
const one = (player: FMPlayer | undefined): Cast | null => (player ? { a: player } : null);
const starOf = (ctx: StoryContext): FMPlayer | undefined => top(ctx.starters, (p) => p.ovr);
const worstPair = (ctx: StoryContext): [FMPlayer, FMPlayer] | undefined => top(pairsOf(ctx.roster), ([a, b]) => -relationOf(a, b));
const bestPair = (ctx: StoryContext): [FMPlayer, FMPlayer] | undefined => top(pairsOf(ctx.roster), ([a, b]) => relationOf(a, b));
const A = (cast: Cast): FMPlayer => cast.a as FMPlayer;
const B = (cast: Cast): FMPlayer => cast.b as FMPlayer;
const always = (): Cast => ({});
const rivalName = (ctx: StoryContext): string => (ctx.lastMatch ? (ctx.state.teams[ctx.lastMatch.opponentId]?.name ?? 'o adversário') : 'o adversário');
const scoreline = (ctx: StoryContext): string => (ctx.lastMatch ? ctx.lastMatch.mapsWon.join(' x ') : '');

const BOARD: [string, string] = ['Diretoria', 'Conselho da organização'];
const COACH_STAFF: [string, string] = ['Comissão técnica', 'Relatório interno'];
const PRESS: [string, string] = ['Assessoria de imprensa', 'Comunicação'];

export const STORY_LIBRARY: StoryTemplate[] = [
  // ═════════════ Vestiário ═════════════
  {
    id: 'mutiny', category: 'dressing_room', urgency: 'critical', cooldown: 6,
    cast: (ctx) => (ctx.morale < 45 ? one(top(ctx.starters, (p) => p.ego + p.igl)) : null),
    weight: (ctx) => 6 + (45 - ctx.morale) * 0.4,
    write: (ctx, c) => ({
      title: 'O vestiário rachou', headline: `${A(c).nick} pede uma reunião sem você na sala`, sender: [A(c).nick, 'Porta-voz do elenco'],
      body: `O treino parou na metade. ${A(c).nick} diz que o grupo perdeu a confiança no projeto e quer ouvir um plano hoje, não na semana que vem.`,
      choices: [
        choice('listen', 'Sentar e ouvir todo mundo, sem defesa', 'Moral sobe, você perde um dia de treino', [squad('morale', 10), club('chemistry', 5), train('all', -1)], 'Foram três horas duras. No fim, alguém fez piada e a sala respirou.', `Fontes: reunião longa no ${ctx.team.name} termina com clima melhor do que começou.`),
        choice('ultimatum', 'Quem não quiser ficar, a porta é ali', 'Pode unir ou implodir o grupo', [], 'Silêncio na sala.', `Clima tenso: técnico do ${ctx.team.name} dá ultimato ao elenco.`,
          risk(0.35 + average(ctx.roster.map((p) => p.professionalism)) / 250, [squad('morale', 14), club('chemistry', 8)], 'O choque funcionou. O treino seguinte foi o melhor do mês.', [squad('morale', -10), club('chemistry', -9), club('boardConfidence', -5)], 'Dois jogadores saíram da sala antes de você terminar a frase.')),
        choice('bonus', 'Oferecer um bônus pelo próximo resultado', 'Custa caixa, acalma na hora', [cash(-ctx.cost(0.35)), squad('morale', 8), ...ctx.roster.map((p) => trait(p, 'loyalty', -1))], 'O dinheiro acalmou. A dúvida é por quanto tempo.'),
      ],
    }),
  },
  {
    id: 'star_demands', category: 'dressing_room', urgency: 'high', cooldown: 7,
    cast: (ctx) => { const s = starOf(ctx); return s && s.ego >= 62 ? { a: s } : null; },
    weight: (_ctx, c) => 1 + (A(c).ego - 62) * 0.12,
    write: (ctx, c) => ({
      title: 'O ego do astro', headline: `${A(c).nick} quer o time jogando em função dos seus rounds`, sender: [A(c).nick, 'Estrela do time'],
      body: `"Eu resolvo jogo. Me dá as armas, me dá o espaço e para de me fazer entrar primeiro." ${A(c).nick} chegou com clipes separados e uma planilha.`,
      choices: [
        choice('grant', 'Montar o sistema em volta dele', 'A estrela brilha, os outros engolem', [on(A(c), 'morale', 12), on(A(c), 'form', 8), trait(A(c), 'ego', 3), ...mates(ctx, A(c), 'morale', -5), later('star_bill', 3, A(c))], `${A(c).nick} sorriu. O resto da mesa olhou para o teclado.`, `${ctx.team.name} muda o sistema: tudo passa por ${A(c).nick}.`),
        choice('balance', 'Negociar: liberdade no T, disciplina no CT', 'Meio-termo que pede jogo de cintura', [on(A(c), 'morale', 3), club('chemistry', 3)], 'Ninguém saiu radiante, todo mundo saiu entendendo.'),
        choice('deny', 'Aqui ninguém é maior que o time', 'O grupo respeita, a estrela fecha a cara', [on(A(c), 'morale', -12), ...mates(ctx, A(c), 'morale', 5), club('chemistry', 4), trait(A(c), 'ego', -2)], `${A(c).nick} ouviu calado. O grupo ouviu com atenção.`, `"Ninguém é maior que o time": recado no ${ctx.team.name} teria endereço certo.`),
      ],
    }),
  },
  {
    id: 'feud', category: 'dressing_room', urgency: 'high', cooldown: 5,
    cast: (ctx) => { const p = worstPair(ctx); return p && relationOf(p[0], p[1]) <= -10 ? { a: p[0], b: p[1] } : null; },
    weight: (_ctx, c) => 2 + Math.abs(relationOf(A(c), B(c))) * 0.06,
    write: (ctx, c) => ({
      title: 'Dois jogadores, um microfone mutado', headline: `${A(c).nick} e ${B(c).nick} pararam de se falar fora dos rounds`, sender: COACH_STAFF,
      body: `Começou com uma granada mal jogada no treino e virou coisa antiga. ${A(c).nick} dá a call, ${B(c).nick} finge que não ouviu. Os dois acham que você já escolheu um lado.`,
      choices: [
        choice('mediate', 'Trancar os dois numa sala com você', 'Aproxima os dois, com chance de piorar', [], 'A porta fechou.', null,
          risk(0.45 + (A(c).professionalism + B(c).professionalism) / 500, [bond(A(c), B(c), 32), club('chemistry', 6)], 'Saíram rindo de uma história que ninguém mais entendeu.', [bond(A(c), B(c), -12), club('chemistry', -4), later('feud_boils', 2, A(c))], 'Falaram tudo o que não deviam. Agora é oficial.')),
        choice('side_a', `Dar razão a ${A(c).nick}`, `${B(c).nick} não vai esquecer`, [on(A(c), 'morale', 8), on(B(c), 'morale', -14), bond(A(c), B(c), -8)], `${B(c).nick} só disse "beleza".`),
        choice('side_b', `Dar razão a ${B(c).nick}`, `${A(c).nick} não vai esquecer`, [on(B(c), 'morale', 8), on(A(c), 'morale', -14), bond(A(c), B(c), -8)], `${A(c).nick} fechou o notebook sem falar nada.`),
        choice('paintball', 'Paintball: os dois no mesmo time', 'Custa pouco, une o grupo', [cash(-ctx.cost(0.05)), bond(A(c), B(c), 12), squad('morale', 4), squad('fatigue', 4)], 'Perderam feio e culparam o equipamento. Juntos.', `${ctx.team.name} troca o servidor pelo paintball. Terapia de grupo é isso.`),
      ],
    }),
  },
  {
    id: 'feud_boils', category: 'dressing_room', urgency: 'critical', cooldown: 6, scripted: true,
    cast: (ctx, id) => { const a = byId(ctx, id); const b = a && top(ctx.roster.filter((p) => p !== a), (p) => -relationOf(a, p)); return a && b ? { a, b } : null; },
    weight: () => 1,
    write: (ctx, c) => ({
      title: 'Agora é público', headline: `Discussão entre ${A(c).nick} e ${B(c).nick} vaza de um treino`, sender: PRESS,
      body: 'Vinte segundos de áudio, três milhões de visualizações. Metade da torcida escolheu um lado, a outra metade fez remix.',
      choices: [
        choice('statement', 'Os dois gravam um vídeo juntos', 'Desarma a crise se eles aceitarem', [bond(A(c), B(c), 14), club('fanHype', 5), squad('morale', 2)], 'O vídeo ficou constrangedor. Funcionou justamente por isso.', `${A(c).nick} e ${B(c).nick} aparecem juntos e pedem para a torcida seguir o jogo.`),
        choice('bench', `Afastar ${B(c).nick} dos treinos por uma semana`, 'Mostra pulso, custa entrosamento', [on(B(c), 'morale', -16), club('chemistry', -6), club('boardConfidence', 4), on(B(c), 'fatigue', -15)], 'A diretoria gostou da firmeza. O vestiário, nem tanto.', `${B(c).nick} fica fora dos treinos do ${ctx.team.name} nesta semana.`),
        choice('laugh', 'Entrar na brincadeira e lançar o remix oficial', 'Tudo ou nada', [], 'O social media esperou seu ok com o dedo no botão.', `${ctx.team.name} transformou a própria crise em remix.`,
          risk(0.55, [club('fanHype', 14), squad('morale', 6), bond(A(c), B(c), 10)], 'Virou o som da semana. Até os dois compartilharam.', [club('fanHype', -6), squad('morale', -7), club('boardConfidence', -6)], 'Ninguém dentro do time achou graça.')),
      ],
    }),
  },
  {
    id: 'star_bill', category: 'dressing_room', urgency: 'high', cooldown: 8, scripted: true,
    cast: (ctx, id) => one(byId(ctx, id)),
    weight: () => 1,
    write: (ctx, c, rng) => {
      const other = rng.pick(ctx.roster.filter((p) => p !== A(c)));
      return {
        title: 'A conta do sistema novo', headline: `${other.nick} cansou de jogar para ${A(c).nick}`, sender: [other.nick, 'Jogador'],
        body: `"Faz três semanas que eu só compro smoke e morro primeiro." ${other.nick} não quer sair. Quer saber se isso tem prazo.`,
        choices: [
          choice('rotate', 'Dividir os recursos de novo', `${A(c).nick} perde espaço`, [on(A(c), 'morale', -9), ...mates(ctx, A(c), 'morale', 6), club('chemistry', 5)], 'O time voltou a ter cinco jogadores.'),
          choice('results', 'Apontar para a tabela: está funcionando', 'Só cola se o time estiver ganhando', ctx.losingStreak === 0 ? [on(other, 'morale', 2), club('chemistry', 2)] : [on(other, 'morale', -12), club('chemistry', -5)], ctx.losingStreak === 0 ? 'Contra vitória não há argumento.' : `${other.nick} olhou para a tabela e riu sem humor.`),
          choice('raise', `Aumento para ${other.nick}`, 'Compra paciência com salário', [{ kind: 'salary', playerId: other.id, multiplier: 1.15 }, on(other, 'morale', 10)], 'Contrato novo, mesmas smokes.'),
        ],
      };
    },
  },
  {
    id: 'loyal_duo', category: 'dressing_room', urgency: 'medium', cooldown: 7,
    cast: (ctx) => { const p = bestPair(ctx); if (!p || relationOf(p[0], p[1]) < 55) return null; const [a, b] = p[0].form <= p[1].form ? p : [p[1], p[0]]; return a.form < 50 ? { a, b } : null; },
    weight: (_ctx, c) => 1.5 + (50 - A(c).form) * 0.08,
    write: (ctx, c) => ({
      title: 'Mexeu com um, mexeu com os dois', headline: `${B(c).nick} sai em defesa de ${A(c).nick}`, sender: [B(c).nick, 'Jogador'],
      body: `${A(c).nick} vive má fase e o chat pede banco. ${B(c).nick} foi direto: "Se ele sai, eu penso no meu futuro também."`,
      choices: [
        choice('back', `Bancar ${A(c).nick} publicamente`, 'Fortalece a dupla, a diretoria observa', [on(A(c), 'morale', 14), on(A(c), 'form', 8), on(B(c), 'morale', 8), bond(A(c), B(c), 8), club('boardConfidence', -3)], 'Titular, sem asterisco.', `"${A(c).nick} é titular e ponto": recado do técnico do ${ctx.team.name}.`),
        choice('work', `Treino extra com ${A(c).nick}, sem alarde`, 'Recupera a forma, cansa', [on(A(c), 'form', 13), on(A(c), 'fatigue', 12)], 'Duas semanas de deathmatch às sete da manhã.'),
        choice('cold', 'Vaga se ganha no servidor', 'Mensagem dura para os dois', [on(A(c), 'morale', -10), on(B(c), 'morale', -8), club('boardConfidence', 4), trait(A(c), 'tiltResistance', 2)], 'A dupla passou a almoçar em outra mesa.'),
      ],
    }),
  },
  {
    id: 'broken_promise', category: 'dressing_room', urgency: 'high', cooldown: 5,
    cast: (ctx) => one(ctx.roster.find((p) => p.role !== p.contract.promisedRole)),
    weight: (_ctx, c) => 3 + (A(c).ego - 50) * 0.05,
    write: (_ctx, c) => ({
      title: 'Não foi isso que combinamos', headline: `${A(c).nick} cobra a função prometida em contrato`, sender: [A(c).nick, 'Jogador'],
      body: 'O contrato está aberto na tela, com a cláusula marcada em amarelo. A função no servidor é outra.',
      choices: [
        choice('honour', 'Cumprir o contrato a partir de hoje', 'Volta para a função prometida', [{ kind: 'role', playerId: A(c).id, role: A(c).contract.promisedRole }, on(A(c), 'morale', 14), club('chemistry', -2)], 'Palavra cumprida. O sistema se adapta.'),
        choice('explain', 'Mostrar por que a função nova é melhor', 'Depende do profissionalismo dele', [], 'Você abriu os números.', null,
          risk(0.25 + A(c).professionalism / 160, [on(A(c), 'morale', 6), trait(A(c), 'professionalism', 2)], 'Os dados convenceram.', [on(A(c), 'morale', -14), trait(A(c), 'loyalty', -6)], '"Então rasga o contrato", foi a resposta.')),
        choice('compensate', 'Pagar pela mudança', 'Reajuste de 12%', [{ kind: 'salary', playerId: A(c).id, multiplier: 1.12 }, on(A(c), 'morale', 8)], 'O agente mandou um joinha.'),
      ],
    }),
  },
  {
    id: 'bench_blues', category: 'dressing_room', urgency: 'medium', cooldown: 6,
    cast: (ctx) => one(ctx.roster.slice(5).find((p) => p.morale < 62)),
    weight: () => 2.5,
    write: (_ctx, c) => ({
      title: 'Vida de reserva', headline: `${A(c).nick} pergunta o que falta para jogar`, sender: [A(c).nick, 'Reserva'],
      body: '"Eu chego antes de todo mundo e saio depois. Só queria saber se isso conta para alguma coisa."',
      choices: [
        choice('promise', 'Garantir minutos nas próximas semanas', 'Anima agora, cobra depois', [on(A(c), 'morale', 14), later('bench_deadline', 3, A(c))], 'O treino do dia seguinte começou uma hora mais cedo.'),
        choice('honest', 'Dizer a verdade: hoje a vaga não existe', 'Dói, mas constrói respeito', [on(A(c), 'morale', -6), trait(A(c), 'professionalism', 3)], 'Agradeceu a franqueza. Demorou a responder, mas agradeceu.'),
        choice('coach', 'Colocar para estudar adversários', 'O time ganha leitura', [on(A(c), 'morale', 3), train('all', 1)], 'Descobriu um padrão que ninguém tinha visto.'),
      ],
    }),
  },
  {
    id: 'bench_deadline', category: 'dressing_room', urgency: 'high', cooldown: 8, scripted: true,
    cast: (ctx, id) => { const a = byId(ctx, id); return a && ctx.roster.indexOf(a) >= 5 ? { a } : null; },
    weight: () => 1,
    write: (ctx, c) => ({
      title: 'A promessa venceu', headline: `${A(c).nick} continua no banco e lembra do combinado`, sender: [A(c).nick, 'Reserva'],
      body: 'Três semanas, zero mapas. Dessa vez não teve pergunta, teve cobrança.',
      choices: [
        choice('apologise', 'Pedir desculpa e pagar um bônus', 'Contém o estrago', [cash(-ctx.cost(0.06)), on(A(c), 'morale', 2)], 'Aceitou o dinheiro. A desculpa ficou no ar.'),
        choice('shrug', 'Explicar que o futebol é assim', 'Também não ajudou dizer futebol', [on(A(c), 'morale', -18), trait(A(c), 'loyalty', -8), club('chemistry', -3)], '"Isso é CS", respondeu. E saiu.'),
      ],
    }),
  },
  {
    id: 'babel', category: 'dressing_room', urgency: 'medium', cooldown: 9,
    cast: (ctx) => (new Set(ctx.starters.map((p) => p.country)).size >= 4 && ctx.team.chemistry < 70 ? {} : null),
    weight: () => 2,
    write: (ctx) => ({
      title: 'Cinco sotaques, uma call', headline: 'Informação se perde no meio dos rounds', sender: COACH_STAFF,
      body: 'Na revisão do último treino, a mesma posição foi chamada de quatro jeitos. Um deles não existe em nenhum idioma.',
      choices: [
        choice('teacher', 'Contratar aulas de inglês para todos', 'Investimento que rende química', [cash(-ctx.cost(0.12)), club('chemistry', 9), squad('fatigue', 3)], 'Primeira lição: "one HP" quase nunca é um HP.'),
        choice('codes', 'Criar um dicionário próprio de calls', 'Barato, rende memes', [club('chemistry', 5), club('fanHype', 3)], '"Geladeira" agora é uma posição oficial.', `${ctx.team.name} chama uma posição de "geladeira" e ninguém sabe qual é.`),
        choice('ignore', 'No calor do jogo eles se entendem', 'Economiza tempo, mantém o ruído', [club('chemistry', -4), train('all', 1)], 'Às vezes se entendem mesmo. Às vezes.'),
      ],
    }),
  },
  {
    id: 'late_again', category: 'dressing_room', urgency: 'medium', cooldown: 6,
    cast: (ctx) => { const p = top(ctx.roster, (x) => -x.professionalism); return p && p.professionalism <= 52 ? { a: p } : null; },
    weight: (_ctx, c) => 1 + (52 - A(c).professionalism) * 0.12,
    write: (ctx, c) => ({
      title: 'Atrasado de novo', headline: `${A(c).nick} perde o começo do treino pela terceira vez`, sender: COACH_STAFF,
      body: 'O despertador, o trânsito, o gato do vizinho. A lista de motivos está melhor que a de presenças.',
      choices: [
        choice('fine', 'Multar conforme o regulamento', 'Disciplina com custo de humor', [cash(Math.round(A(c).contract.salary * 0.1)), on(A(c), 'morale', -8), trait(A(c), 'professionalism', 4), ...mates(ctx, A(c), 'morale', 2)], 'A multa virou caixinha do churrasco.'),
        choice('buddy', 'Um colega fica responsável por buscá-lo', 'Lento, mas muda hábito', [trait(A(c), 'professionalism', 6), club('chemistry', 2), on(A(c), 'morale', -2)], 'Chegaram juntos. Atrasados, mas juntos. Na semana seguinte, no horário.'),
        choice('talent', 'Quem joga assim pode chegar quando quiser', 'Ele adora, o grupo não', [on(A(c), 'morale', 8), trait(A(c), 'professionalism', -4), ...mates(ctx, A(c), 'morale', -6)], 'Alguém comentou: "bom saber que a regra é essa".'),
      ],
    }),
  },
  {
    id: 'barbecue', category: 'dressing_room', urgency: 'low', cooldown: 8,
    cast: (ctx) => (ctx.morale >= 60 && ctx.team.chemistry >= 60 ? one(top(ctx.roster, (p) => p.loyalty)) : null),
    weight: () => 1.4,
    write: (ctx, c) => ({
      title: 'Churrasco na gaming house', headline: `${A(c).nick} comprou carvão para trinta pessoas`, sender: [A(c).nick, 'Mestre da churrasqueira'],
      body: 'O elenco está leve e quer uma noite sem demo, sem scrim e sem ranking. O convite inclui você. A louça também.',
      choices: [
        choice('go', 'Ir e lavar a louça', 'Laços mais fortes, um treino a menos', [club('chemistry', 6), squad('morale', 6), squad('fatigue', -6), train('all', -1)], 'Você lavou a louça. Isso vale mais que dez palestras.', `Domingo de churrasco no ${ctx.team.name}. O IGL queimou a linguiça.`),
        choice('stream', 'Transmitir ao vivo', 'A torcida ama, a intimidade some', [club('fanHype', 9), squad('morale', 2), club('chemistry', 1)], 'Quarenta mil pessoas assistiram alguém virar picanha.', `Tem 40 mil pessoas vendo o churrasco do ${ctx.team.name}. O CS é maravilhoso.`),
        choice('cancel', 'Descanso é depois do Major', 'Treino em dia, clima pesado', [train('all', 2), squad('morale', -6)], 'O carvão continua na garagem.'),
      ],
    }),
  },
  {
    id: 'two_captains', category: 'dressing_room', urgency: 'high', cooldown: 10,
    cast: (ctx) => {
      const igl = ctx.starters.find((p) => p.role === 'IGL');
      const other = igl && top(ctx.starters.filter((p) => p !== igl), (p) => p.igl + p.ego * 0.2);
      return igl && other && other.igl >= igl.igl - 24 && ctx.losingStreak >= 1 ? { a: igl, b: other } : null;
    },
    weight: (ctx) => 1 + ctx.losingStreak,
    write: (ctx, c) => ({
      title: 'Duas vozes no mesmo round', headline: `${B(c).nick} passou a corrigir as calls de ${A(c).nick}`, sender: COACH_STAFF,
      body: 'Meio time vai para a A, meio time vai para a B. Os dois tinham razão. O placar, não.',
      choices: [
        choice('igl', `A call é de ${A(c).nick}. Fim.`, 'Hierarquia clara', [on(A(c), 'morale', 10), on(B(c), 'morale', -8), club('chemistry', 5)], 'Uma voz só. Às vezes errada, mas uma só.'),
        choice('mid', `${B(c).nick} assume as calls no meio do round`, 'Arriscado e potente', [], 'Testaram a ideia no treino da noite.', null,
          risk(0.35 + (B(c).gameSense + ctx.team.chemistry) / 400, [club('chemistry', 9), on(B(c), 'form', 8), bond(A(c), B(c), 15)], 'Encaixou. O adversário não entende o que está vendo.', [club('chemistry', -8), bond(A(c), B(c), -18), on(A(c), 'morale', -10)], 'Agora são três vozes, contando a sua.')),
        choice('vote', 'Deixar o elenco decidir', 'Democracia tem preço', [bond(A(c), B(c), -10), squad('morale', 4), club('boardConfidence', -2)], 'Três votos a dois. Ninguém contou quem votou em quem. Todo mundo sabe.'),
      ],
    }),
  },
  {
    id: 'burnout', category: 'dressing_room', urgency: 'critical', cooldown: 6,
    cast: (ctx) => { const p = top(ctx.roster, (x) => x.fatigue); return p && p.fatigue >= 58 ? { a: p } : null; },
    weight: (_ctx, c) => 3 + (A(c).fatigue - 58) * 0.2,
    write: (ctx, c) => ({
      title: 'Tela preta', headline: `${A(c).nick} admite que não consegue mais desligar`, sender: ['Departamento de performance', 'Saúde e rotina'],
      body: `Dorme com o jogo na cabeça, acorda pior. ${A(c).nick} pediu sigilo e ajuda, nessa ordem.`,
      choices: [
        choice('rest', 'Uma semana inteira longe do servidor', 'Recupera a pessoa, custa ritmo', [on(A(c), 'fatigue', -40), on(A(c), 'morale', 12), on(A(c), 'form', -8), trait(A(c), 'loyalty', 6)], 'Voltou falando de uma trilha e de um cachorro. Voltou.', `${A(c).nick} tira uns dias de descanso. ${ctx.team.name} pede respeito à privacidade.`),
        choice('light', 'Cortar a carga pela metade', 'Equilíbrio possível', [on(A(c), 'fatigue', -20), on(A(c), 'morale', 4), club('chemistry', -2)], 'Meio período, meio alívio.'),
        choice('push', 'Aguenta só até o próximo jogo', 'Aposta perigosa', [], 'Você viu nos olhos dele que a resposta certa era outra.', null,
          risk(0.3 + A(c).tiltResistance / 300, [on(A(c), 'form', 5), on(A(c), 'morale', -4)], 'Aguentou. Desta vez.', [on(A(c), 'fatigue', 22), on(A(c), 'morale', -24), on(A(c), 'form', -18), club('fanHype', -5), squad('morale', -6)], 'Travou no meio do treino. O grupo inteiro viu.')),
      ],
    }),
  },
  {
    id: 'wrist', category: 'dressing_room', urgency: 'high', cooldown: 9,
    cast: (ctx) => { const p = top(ctx.starters.filter((x) => x.age >= 28 && x.fatigue >= 30), (x) => x.age); return p ? { a: p } : null; },
    weight: (_ctx, c) => 1 + (A(c).age - 27) * 0.25,
    write: (ctx, c) => ({
      title: 'Dor no pulso', headline: `${A(c).nick} joga com faixa e diz que não é nada`, sender: ['Fisioterapia', 'Departamento de performance'],
      body: 'É alguma coisa. O exame é simples, o tratamento é chato e o calendário não espera.',
      choices: [
        choice('treat', 'Fisioterapia completa já', 'Custa caixa e ritmo, protege a carreira', [cash(-ctx.cost(0.1)), on(A(c), 'fatigue', -22), on(A(c), 'form', -6), on(A(c), 'morale', 5)], 'O pulso agradece. O mouse novo também.'),
        choice('manage', 'Treinos curtos e gelo', 'Segura as pontas', [on(A(c), 'fatigue', -8), on(A(c), 'form', -2)], 'Funciona enquanto funcionar.'),
        choice('play', 'Decisão dele: quer jogar', 'Pode agravar', [on(A(c), 'morale', 6)], 'Apertou a faixa e entrou no servidor.', null,
          risk(0.5, [on(A(c), 'form', 4)], 'A adrenalina resolveu por esta semana.', [on(A(c), 'form', -20), on(A(c), 'fatigue', 18), { kind: 'attribute', playerId: A(c).id, key: 'reflex', delta: -2 }], 'Piorou. Agora o reflexo sente.')),
      ],
    }),
  },

  // ═════════════ Imprensa ═════════════
  {
    id: 'press_win', category: 'press', urgency: 'low', cooldown: 0, scripted: true, cast: always, weight: () => 1,
    write: (ctx) => {
      const mvp = ctx.roster.find((p) => p.id === ctx.lastMatch?.mvpId);
      const star = mvp ?? ctx.starters[0];
      return {
        title: 'Coletiva pós-jogo', headline: `${ctx.team.name} ${scoreline(ctx)} ${rivalName(ctx)}: o que faltava provar?`, sender: PRESS,
        body: `Sala cheia, café frio. A primeira pergunta é sobre ${star.nick}. A segunda é se o time já pode se chamar de favorito.`,
        choices: [
          choice('humble', 'Mérito do grupo, próximo jogo', 'União no vestiário', [club('chemistry', 3), squad('morale', 2)], 'Resposta de manual, dita com convicção.'),
          choice('star', `Exaltar ${star.nick}`, 'A estrela cresce, o ego também', [on(star, 'morale', 8), on(star, 'form', 4), trait(star, 'ego', 1), club('fanHype', 3)], `${star.nick} printou a manchete.`, `"${star.nick} está em outro nível", diz técnico do ${ctx.team.name}.`),
          choice('boast', 'Podem escrever: vamos ao Major', 'Hype alto, pressão também', [club('fanHype', 8), club('boardConfidence', -2), squad('morale', 3)], 'Os jornalistas pararam de digitar por um segundo.', `"Podem escrever: vamos ao Major". ${ctx.team.name} não veio brincar.`),
        ],
      };
    },
  },
  {
    id: 'press_loss', category: 'press', urgency: 'medium', cooldown: 0, scripted: true, cast: always, weight: () => 1,
    write: (ctx) => {
      const low = top(ctx.starters, (p) => -p.form) as FMPlayer;
      return {
        title: 'Coletiva depois da derrota', headline: `${rivalName(ctx)} venceu. Quem explica?`, sender: PRESS,
        body: `O placar de ${scoreline(ctx)} está projetado atrás de você. Perguntam sobre ${low.nick}, sobre o veto e sobre o seu emprego.`,
        choices: [
          choice('blame_me', 'A culpa é minha', 'Protege o elenco, desgasta você', [squad('morale', 6), club('boardConfidence', -4), club('chemistry', 3)], 'O elenco assistiu do ônibus. Em silêncio, depois em aplauso.', `"A culpa é minha." Técnico do ${ctx.team.name} assume a derrota.`),
          choice('demand', 'Cobrar o time em público', 'Choque de realidade', [], 'A sala ficou mais quieta.', `Técnico do ${ctx.team.name} cobra o elenco na frente das câmeras.`,
            risk(0.3 + average(ctx.starters.map((p) => p.professionalism)) / 220, [squad('form', 6), club('boardConfidence', 4)], 'Doeu no lugar certo. O treino seguinte foi outro.', [squad('morale', -9), club('chemistry', -6)], 'O grupo achou que roupa suja se lava em casa.')),
          choice('joke', 'Responder com humor', 'A torcida decide se tem graça', [], 'Você fez a piada.', null,
            risk(0.5, [club('fanHype', 6), squad('morale', 4)], 'Até o jornalista mais sério riu.', [club('fanHype', -7), club('boardConfidence', -3)], 'Envelheceu mal em quinze minutos.')),
        ],
      };
    },
  },
  {
    id: 'press_upset', category: 'press', urgency: 'medium', cooldown: 0, scripted: true, cast: always, weight: () => 1,
    write: (ctx) => ({
      title: 'O mundo parou para perguntar quem são vocês', headline: `Zebra: ${ctx.team.name} derruba ${rivalName(ctx)}`, sender: PRESS,
      body: 'O nome do time está nos assuntos do momento em quatro países. Um deles soletrou errado.',
      choices: [
        choice('ride', 'Aproveitar: entrevista para todo mundo', 'Hype e cansaço', [club('fanHype', 13), squad('fatigue', 6), squad('morale', 4)], 'Dezessete entrevistas. A mesma pergunta dezessete vezes.', `Quem é ${ctx.team.name}? A zebra do dia explica em 17 entrevistas.`),
        choice('focus', 'Celulares desligados, demo do próximo jogo', 'Foco total', [squad('form', 5), club('chemistry', 3), club('fanHype', 3)], 'Comemoraram quinze minutos. Cronometrados.'),
        choice('party', 'Hoje pode', 'Noite histórica, manhã difícil', [squad('morale', 14), squad('fatigue', 9), club('chemistry', 6)], 'Ninguém postou nada. É assim que se sabe que foi boa.'),
      ],
    }),
  },
  {
    id: 'podcast', category: 'press', urgency: 'low', cooldown: 7,
    cast: (ctx) => (ctx.team.fanHype >= 45 ? one(top(ctx.roster, (p) => p.ego)) : null), weight: () => 1.2,
    write: (_ctx, c) => ({
      title: 'Convite de podcast', headline: `Três horas de conversa com ${A(c).nick}, sem corte`, sender: PRESS,
      body: 'O maior podcast da cena quer gravar amanhã. Sem roteiro, sem assessor na sala e com um apresentador que sabe puxar assunto.',
      choices: [
        choice('go', `Liberar ${A(c).nick}`, 'Pode viralizar para os dois lados', [], 'Luz vermelha acesa.', null,
          risk(0.35 + A(c).composure / 200, [club('fanHype', 11), on(A(c), 'morale', 5)], 'O corte sobre a infância passou de cinco milhões.', [club('fanHype', 4), club('chemistry', -6), on(A(c), 'morale', -5)], 'Falou do time por quarenta minutos. Trinta a mais do que devia.')),
        choice('you', 'Ir no lugar dele', 'Seguro, com menos alcance', [club('fanHype', 4), club('boardConfidence', 3)], 'Você contou a história do veto. Todo mundo dormiu bem.'),
        choice('no', 'Recusar: semana de treino', 'Foco', [train('all', 1), club('fanHype', -2)], 'O convite foi para o rival.'),
      ],
    }),
  },
  {
    id: 'viral_clip', category: 'press', urgency: 'low', cooldown: 6,
    cast: (ctx) => { const p = top(ctx.starters.filter((x) => x.seasonStats.maps >= 2), seasonRating); return p && seasonRating(p) >= 1.12 ? { a: p } : null; },
    weight: () => 2,
    write: (ctx, c) => ({
      title: 'O clipe que não para de tocar', headline: `Clutch de ${A(c).nick} vira febre`, sender: PRESS,
      body: `Rating ${seasonRating(A(c)).toFixed(2)} na temporada e um clipe com trilha de funk. A marca do clube nunca apareceu tanto.`,
      choices: [
        choice('merch', 'Camiseta com o frame do clutch', 'Receita imediata', [cash(ctx.cost(0.25)), club('fanHype', 4), trait(A(c), 'ego', 2)], 'Esgotou em seis horas. A segunda leva veio com o nick errado.', `Camiseta do clutch de ${A(c).nick} esgota em seis horas.`),
        choice('shield', 'Blindar o jogador do barulho', 'Mantém a fase', [on(A(c), 'form', 7), club('chemistry', 2)], 'Desinstalou os aplicativos. Rating agradece.'),
        choice('team', 'Postar o clipe com as cinco telas', 'O grupo se sente visto', [club('chemistry', 5), club('fanHype', 5), squad('morale', 3)], 'A flash perfeita do suporte finalmente ganhou legenda.', `Repare na flash antes do clutch de ${A(c).nick}. É disso que o ${ctx.team.name} é feito.`),
      ],
    }),
  },
  {
    id: 'analyst', category: 'press', urgency: 'medium', cooldown: 5,
    cast: (ctx) => (ctx.losingStreak >= 2 ? one(top(ctx.starters, (p) => -p.ovr)) : null), weight: (ctx) => 2 + ctx.losingStreak,
    write: (ctx, c) => ({
      title: 'A mesa redonda escolheu um alvo', headline: `Comentaristas pedem a saída de ${A(c).nick}`, sender: PRESS,
      body: `${ctx.losingStreak} derrotas seguidas e um quadro inteiro do programa dedicado aos erros de ${A(c).nick}. Com setinhas.`,
      choices: [
        choice('defend', 'Responder com dados', 'Protege o jogador', [on(A(c), 'morale', 10), club('chemistry', 4), club('fanHype', -2)], 'Você mostrou o que as setinhas não mostram.', `Técnico do ${ctx.team.name} rebate críticas a ${A(c).nick} com dados de utilitária.`),
        choice('silence', 'Silêncio e treino', 'Resposta no servidor', [on(A(c), 'morale', -4), squad('form', 4)], 'O silêncio durou até o próximo jogo.'),
        choice('agree', 'Admitir que a vaga está em aberto', 'Sacode o elenco', [on(A(c), 'morale', -16), club('boardConfidence', 5), ...mates(ctx, A(c), 'form', 2)], `${A(c).nick} soube pela televisão.`, `Vaga em aberto no ${ctx.team.name}? Técnico não garante ${A(c).nick}.`),
      ],
    }),
  },
  {
    id: 'costream', category: 'press', urgency: 'low', cooldown: 8,
    cast: (ctx) => (ctx.state.pendingFixture && ctx.team.fanHype < 85 ? {} : null), weight: () => 1.1,
    write: (ctx) => ({
      title: 'Costream liberado?', headline: 'Um grande streamer quer transmitir o próximo jogo com a voz do time', sender: PRESS,
      body: 'Audiência garantida, desde que o áudio interno do time vá ao ar com quinze minutos de atraso. O adversário também tem internet.',
      choices: [
        choice('open', 'Liberar áudio e bastidores', 'Hype alto, estratégia exposta', [club('fanHype', 12), train('all', -2)], 'Duzentas mil pessoas ouviram alguém pedir drop educadamente.', `O áudio interno do ${ctx.team.name} é melhor que muita série.`),
        choice('partial', 'Só as reações depois de cada mapa', 'Equilíbrio', [club('fanHype', 6)], 'O suficiente para virar três cortes por semana.'),
        choice('deny', 'Recusar', 'Segredo guardado', [club('chemistry', 2), club('fanHype', -3)], 'O chat reclamou. O servidor agradeceu.'),
      ],
    }),
  },

  // ═════════════ Mercado e vazamentos ═════════════
  {
    id: 'buyout_bid', category: 'transfer_leak', urgency: 'critical', cooldown: 7,
    cast: (ctx) => {
      if (ctx.state.twist === 'no_transfers') return null;
      const level = average(ctx.starters.map((p) => p.ovr));
      const target = top(ctx.starters.filter((p) => p.ovr >= level + 2 || seasonRating(p) >= 1.12), (p) => p.ovr + seasonRating(p) * 10 + p.ego * 0.1);
      const buyers = Object.values(ctx.state.teams).filter((t) => !t.isUser && t.worldRank < ctx.team.worldRank && t.worldRank <= 40);
      const rival = target && top(buyers.filter((t) => startersOf(t, ctx.state.players).some((p) => p.role === target.role && p.ovr <= target.ovr + 2)), (t) => -t.worldRank);
      return target && rival ? { a: target, rival } : null;
    },
    weight: (_ctx, c) => 1.5 + (A(c).ego - 50) * 0.04 + (seasonRating(A(c)) >= 1.12 ? 2.5 : 0),
    write: (ctx, c) => {
      const rival = c.rival as FMTeam;
      const fee = Math.round((Math.max(A(c).contract.buyout, marketValue(A(c))) * 1.15) / 1000) * 1000;
      return {
        title: 'Vazou na HLTV', headline: `${rival.name} prepara oferta de ${money(fee)} por ${A(c).nick}`, sender: [rival.name, `#${rival.worldRank} do mundo`],
        body: `A notícia saiu antes do e-mail. ${A(c).nick} já leu, o agente já respondeu e a diretoria já fez a conta.`,
        choices: [
          choice('sell', `Vender por ${money(fee)}`, 'Caixa cheio, buraco no elenco', [{ kind: 'sell', playerId: A(c).id, toTeamId: rival.id, fee }, club('fanHype', -9), club('boardConfidence', 7), squad('morale', -5)], `${A(c).nick} se despediu no grupo com um áudio de quatro minutos.`),
          choice('reject', 'Recusar e segurar a estrela', 'Ele pode não gostar', [on(A(c), 'morale', A(c).loyalty >= 60 ? 4 : -13), club('fanHype', 7), club('boardConfidence', -4)], A(c).loyalty >= 60 ? '"Eu nem queria ir", disse. E pareceu verdade.' : 'Disse que entendia. O tom dizia outra coisa.', `${ctx.team.name} recusa ${money(fee)}: ${A(c).nick} fica.`),
          choice('renew', 'Recusar e dar aumento de 25%', 'Prende com carinho e folha maior', [{ kind: 'salary', playerId: A(c).id, multiplier: 1.25 }, on(A(c), 'morale', 13), trait(A(c), 'loyalty', 4), club('boardConfidence', -2)], 'Contrato novo na mesa antes do jantar.', `${A(c).nick} recusa sair e ganha aumento no ${ctx.team.name}.`),
        ],
      };
    },
  },
  {
    id: 'underpaid', category: 'transfer_leak', urgency: 'high', cooldown: 6,
    cast: (ctx) => { const p = top(ctx.roster, (x) => expectedSalary(x) / x.contract.salary); return p && expectedSalary(p) > p.contract.salary * 1.15 ? { a: p } : null; },
    weight: (_ctx, c) => 1 + (expectedSalary(A(c)) / A(c).contract.salary - 1) * 4,
    write: (ctx, c) => {
      const fair = expectedSalary(A(c)) / A(c).contract.salary;
      return {
        title: 'O agente ligou', headline: `Estafe de ${A(c).nick} acha o salário baixo`, sender: [`Agente de ${A(c).nick}`, 'Representante'],
        body: `Recebe ${money(A(c).contract.salary)} por mês. No mercado valeria perto de ${money(expectedSalary(A(c)))}. O agente falou isso três vezes, a última para um jornalista.`,
        choices: [
          choice('match', 'Pagar o valor de mercado', 'Resolve de vez', [{ kind: 'salary', playerId: A(c).id, multiplier: Math.round(fair * 100) / 100 }, on(A(c), 'morale', 13), trait(A(c), 'loyalty', 4)], 'O agente mudou até a foto do perfil.'),
          choice('half', 'Oferecer metade da diferença', 'Ganha tempo', [{ kind: 'salary', playerId: A(c).id, multiplier: Math.round((1 + (fair - 1) / 2) * 100) / 100 }, on(A(c), 'morale', 3)], 'Aceito por enquanto. "Por enquanto" foi dito duas vezes.'),
          choice('no', 'Contrato assinado é contrato', 'Economia hoje, problema amanhã', [on(A(c), 'morale', -12), trait(A(c), 'loyalty', -7), club('boardConfidence', 2)], 'O agente agradeceu e desligou rápido demais.', `Agente de ${A(c).nick} na bronca com o ${ctx.team.name}: "tem fila".`),
        ],
      };
    },
  },
  {
    id: 'contract_year', category: 'transfer_leak', urgency: 'high', cooldown: 6,
    cast: (ctx) => (ctx.state.week >= 7 ? one(top(ctx.roster.filter((p) => p.contract.endSeason <= ctx.state.season), (p) => p.ovr)) : null),
    weight: (ctx) => 1 + ctx.state.week * 0.2,
    write: (ctx, c) => ({
      title: 'Último ano de contrato', headline: `${A(c).nick} pode sair de graça no fim da temporada`, sender: BOARD,
      body: 'O contrato termina com a temporada. Quem chega na última semana sem renovar escolhe o próximo time sozinho. A mesa de negociação completa está no Mercado.',
      choices: [
        choice('talk', 'Dizer que a renovação é prioridade', 'Prepara o terreno', [on(A(c), 'morale', 9), trait(A(c), 'loyalty', 5)], 'Gostou de ouvir. Agora falta assinar.'),
        choice('extend', 'Extensão rápida de uma temporada, +18%', 'Simples e mais caro', [{ kind: 'salary', playerId: A(c).id, multiplier: 1.18 }, { kind: 'extend', playerId: A(c).id, seasons: 1 }, trait(A(c), 'loyalty', 2), on(A(c), 'morale', 5)], 'Uma página, duas assinaturas.', `${A(c).nick} e ${ctx.team.name} acertam extensão rápida.`),
        choice('wait', 'Esperar o fim da temporada', 'Risco de perder de graça', [on(A(c), 'morale', -7), trait(A(c), 'loyalty', -4)], 'O agente anotou a data num calendário grande.'),
      ],
    }),
  },
  {
    id: 'homesick', category: 'transfer_leak', urgency: 'medium', cooldown: 10,
    cast: (ctx) => one(ctx.roster.find((p) => p.region !== ctx.team.region && p.loyalty < 65)), weight: () => 1.6,
    write: (ctx, c) => ({
      title: 'Longe de casa', headline: `${A(c).nick} sente falta de casa e o rival sabe`, sender: [A(c).nick, 'Jogador'],
      body: 'A comida é outra, o fuso é outro e a família aparece numa tela. Uma equipe da região natal mandou mensagem no aniversário.',
      choices: [
        choice('family', 'Trazer a família por uma semana', 'Gesto que não se esquece', [cash(-ctx.cost(0.08)), on(A(c), 'morale', 16), trait(A(c), 'loyalty', 9)], 'A mãe dele agora manda bom-dia para você também.'),
        choice('trip', 'Liberar uma viagem curta', 'Descanso com custo de treino', [on(A(c), 'morale', 9), on(A(c), 'fatigue', -10), club('chemistry', -3)], 'Voltou com doce para todo mundo.'),
        choice('tough', 'Faz parte da profissão', 'Verdade que não ajuda', [on(A(c), 'morale', -9), trait(A(c), 'loyalty', -5)], 'Ele concordou. Isso foi o pior.'),
      ],
    }),
  },
  {
    id: 'replacement_rumour', category: 'transfer_leak', urgency: 'medium', cooldown: 7,
    cast: (ctx) => one(top(ctx.starters.filter((p) => p.form < 48 || p.morale < 50), (p) => -p.ovr)), weight: () => 1.6,
    write: (ctx, c) => ({
      title: 'Sua lista vazou', headline: `Site publica nomes para o lugar de ${A(c).nick}`, sender: PRESS,
      body: 'Três nomes. Dois você nunca procurou. O terceiro você procurou ontem à noite.',
      choices: [
        choice('deny', `Negar e abraçar ${A(c).nick}`, 'Acalma quem está em campo', [on(A(c), 'morale', 9), club('fanHype', -2)], 'Negou com firmeza. O jogador escolheu acreditar.', `${ctx.team.name} nega busca por substituto de ${A(c).nick}.`),
        choice('confirm', 'O mercado está sempre aberto', 'Honestidade que arde', [on(A(c), 'morale', -13), on(A(c), 'form', 6), club('boardConfidence', 4)], 'Treinou com raiva. Treinou bem.'),
        choice('hunt', 'Caçar quem vazou', 'Clima de investigação', [club('chemistry', -6), squad('morale', -3), club('boardConfidence', 5)], 'Não era ninguém do time. Agora todo mundo desconfia de todo mundo.'),
      ],
    }),
  },

  // ═════════════ Patrocínio ═════════════
  {
    id: 'sponsor_ultimatum', category: 'sponsor', urgency: 'critical', cooldown: 5,
    cast: (ctx) => {
      const sponsor = top(ctx.team.sponsors, (s) => -s.patience);
      const poor = ctx.team.budget < ctx.cost(2);
      return sponsor && (poor || sponsor.patience < 45 || ctx.team.fanHype < sponsor.minFanHype) ? { sponsor } : null;
    },
    weight: (ctx, c) => 3 + (ctx.team.budget < ctx.cost(1) ? 4 : 0) + (50 - (c.sponsor as Sponsor).patience) * 0.05,
    write: (ctx, c) => {
      const s = c.sponsor as Sponsor;
      return {
        title: 'Ultimato do patrocinador', headline: `${s.name} quer retorno ou quer sair`, sender: [s.name, 'Patrocinador'],
        body: `São ${money(s.monthly)} por mês em jogo. O gerente de marca abriu a reunião com um gráfico em queda e uma cadeira vazia do lado.`,
        choices: [
          choice('campaign', 'Semana de gravações com o elenco', 'Salva o contrato, cansa o time', [{ kind: 'sponsorPatience', sponsorId: s.id, delta: 35 }, squad('fatigue', 9), squad('morale', -3), cash(Math.round(s.monthly * 0.5))], 'Vinte e oito tomadas dizendo o slogan. A última foi usada.', `${ctx.team.name} grava campanha com ${s.name}. A atuação é melhor no servidor.`),
          choice('promise', 'Prometer vitória no próximo jogo', 'Aposta com o dinheiro dos outros', [], 'Aperto de mão longo demais.', null,
            risk(0.5, [{ kind: 'sponsorPatience', sponsorId: s.id, delta: 25 }, club('boardConfidence', 4)], 'Eles gostam de confiança. Compraram a sua.', [{ kind: 'sponsorPatience', sponsorId: s.id, delta: -20 }, club('boardConfidence', -6)], 'Pediram a promessa por escrito. Você hesitou.')),
          choice('letgo', 'Deixar o contrato acabar', 'Perde receita, ganha paz', [{ kind: 'sponsorDrop', sponsorId: s.id }, squad('morale', 4), club('boardConfidence', -9)], 'A logo saiu da camisa no mesmo dia.', `${s.name} deixa de patrocinar ${ctx.team.name}.`),
        ],
      };
    },
  },
  {
    id: 'activation', category: 'sponsor', urgency: 'low', cooldown: 6,
    cast: (ctx) => { const s = ctx.team.sponsors[0]; return s ? { sponsor: s } : null; }, weight: () => 1,
    write: (_ctx, c) => {
      const s = c.sponsor as Sponsor;
      return {
        title: 'Ação de marketing', headline: `${s.name} quer o time num evento na sexta`, sender: [s.name, 'Patrocinador'],
        body: 'Fotos, autógrafos e um campeonato de x1 contra clientes. Um dos clientes é global.',
        choices: [
          choice('full', 'Elenco completo no evento', 'Dinheiro e cansaço', [cash(Math.round(s.monthly * 0.8)), { kind: 'sponsorPatience', sponsorId: s.id, delta: 15 }, squad('fatigue', 7), club('fanHype', 4)], 'O cliente global perdeu de 16 a 14 e quer contrato.'),
          choice('two', 'Mandar dois jogadores', 'Meio cachê, meio cansaço', [cash(Math.round(s.monthly * 0.35)), { kind: 'sponsorPatience', sponsorId: s.id, delta: 5 }, squad('fatigue', 2)], 'Os dois voltaram com brindes para todos.'),
          choice('no', 'Semana de treino é sagrada', 'O patrocinador anota', [{ kind: 'sponsorPatience', sponsorId: s.id, delta: -18 }, train('all', 2)], 'Anotaram mesmo. Você viu.'),
        ],
      };
    },
  },
  {
    id: 'new_sponsor', category: 'sponsor', urgency: 'medium', cooldown: 5,
    cast: (ctx) => (ctx.team.sponsors.length < 3 ? {} : null), weight: (ctx) => 1 + ctx.team.fanHype * 0.03,
    write: (ctx, _c, rng) => {
      const monthly = Math.max(1_500, ctx.team.monthlyBurn * 0.16 * (0.6 + ctx.team.fanHype / 100));
      const taken = ctx.team.sponsors.map((s) => s.name);
      const id = `spo_s${ctx.state.season}w${ctx.state.week}`;
      const steady = fakeSponsor(id, monthly, ctx.state.season + 1, taken, rng);
      const greedy: Sponsor = { ...steady, monthly: Math.round((steady.monthly * 1.6) / 100) * 100, endSeason: ctx.state.season, minFanHype: Math.min(90, Math.round(ctx.team.fanHype + 5)), patience: 45 };
      return {
        title: 'Uma marca bateu na porta', headline: `${steady.name} quer espaço na camisa`, sender: [steady.name, 'Possível patrocinador'],
        body: `Duas propostas na mesa: ${money(steady.monthly)} por mês com calma, ou ${money(greedy.monthly)} por mês com meta de torcida e pavio curto.`,
        choices: [
          choice('steady', 'Contrato estável', `${money(steady.monthly)}/mês até o fim da próxima temporada`, [{ kind: 'sponsorSign', sponsor: steady }], 'Assinado. O logo ficou até bonito.', `${steady.name} é a nova parceira do ${ctx.team.name}.`),
          choice('greedy', 'Contrato agressivo', `${money(greedy.monthly)}/mês, exige hype ${greedy.minFanHype}`, [{ kind: 'sponsorSign', sponsor: greedy }, club('boardConfidence', 3)], 'O valor é ótimo. O gerente deles já pediu relatório semanal.', `${steady.name} aposta alto no ${ctx.team.name}.`),
          choice('no', 'Camisa limpa', 'A torcida gosta', [club('fanHype', 6), club('boardConfidence', -4)], 'A camisa limpa virou a mais vendida. A diretoria não achou poético.'),
        ],
      };
    },
  },
  {
    id: 'betting_money', category: 'sponsor', urgency: 'high', cooldown: 12,
    cast: (ctx) => (ctx.team.budget < ctx.cost(5) ? {} : null), weight: (ctx) => (ctx.team.budget < ctx.cost(2) ? 3 : 1),
    write: (ctx) => ({
      title: 'Dinheiro rápido', headline: 'Uma casa de apostas oferece três meses de folha à vista', sender: BOARD,
      body: 'A diretoria já fez as contas e gostou. Parte do elenco tem público menor de idade e não gostou. O contrato pede só uma assinatura sua.',
      choices: [
        choice('take', 'Assinar', 'Salva o caixa, divide a torcida', [cash(ctx.cost(3)), club('fanHype', -14), squad('morale', -6), club('boardConfidence', 9)], 'O dinheiro caiu em minutos. Os unfollows também.', `${ctx.team.name} fecha com casa de apostas e a torcida racha.`),
        choice('refuse', 'Recusar em público', 'Orgulho no vestiário, bronca na diretoria', [club('fanHype', 12), squad('morale', 7), club('boardConfidence', -10)], 'Uma decisão cara. O elenco soube o preço e agradeceu.', `${ctx.team.name} recusa dinheiro de apostas. "Tem criança na nossa torcida."`),
        choice('quiet', 'Recusar em silêncio e pedir uma vaquinha', 'Um terço do valor, zero polêmica', [cash(ctx.cost(1)), club('fanHype', 3), club('boardConfidence', -4)], 'A torcida doou em moedinhas. Muitas moedinhas.'),
      ],
    }),
  },

  // ═════════════ Diretoria ═════════════
  {
    id: 'kickoff', category: 'board', urgency: 'medium', cooldown: 0, scripted: true, cast: always, weight: () => 1,
    write: (ctx) => ({
      title: 'Primeira reunião da temporada', headline: 'O que podemos esperar de você este ano?', sender: BOARD, body: KICKOFF_BODY[ctx.state.scenarioId],
      choices: [
        choice('bold', 'Vamos ao Major. Pode cobrar.', 'Verba e pressão', [cash(ctx.cost(0.6)), club('boardConfidence', -8), club('fanHype', 8), squad('morale', 5)], 'Alguém na mesa anotou a frase com data e hora.', `${ctx.state.managerName} promete Major no comando do ${ctx.team.name}.`),
        choice('steady', 'Um degrau por vez', 'Expectativa sob controle', [club('boardConfidence', 5), club('chemistry', 3)], 'Resposta madura. A sala relaxou um pouco.'),
        choice('youth', 'Quero tempo para formar gente', 'A base agradece', [club('boardConfidence', -3), club('chemistry', 6), squad('morale', 4)], 'Concordaram com a cabeça. O financeiro perguntou quanto tempo.'),
      ],
    }),
  },
  {
    id: 'board_ultimatum', category: 'board', urgency: 'critical', cooldown: 4,
    cast: (ctx) => (ctx.team.boardConfidence < 38 ? {} : null), weight: (ctx) => 4 + (38 - ctx.team.boardConfidence) * 0.3,
    write: (ctx) => ({
      title: 'A cadeira está quente', headline: 'Diretoria discute o seu cargo', sender: BOARD,
      body: `Confiança em ${Math.round(ctx.team.boardConfidence)} de 100. Um nome já circula nos corredores, e não é o seu.`,
      choices: [
        choice('plan', 'Apresentar um plano com metas semanais', 'Ganha fôlego, perde sono', [club('boardConfidence', 12), squad('fatigue', 6)], 'Aprovado por quatro votos a três.', `${ctx.state.managerName} ganha mais tempo no ${ctx.team.name}.`),
        choice('stake', 'Colocar o cargo à disposição', 'Tudo ou nada', [], 'O presidente tirou os óculos.', null,
          risk(0.4 + ctx.team.fanHype / 250, [club('boardConfidence', 24), squad('morale', 8)], 'Ninguém quis assinar a sua saída.', [club('boardConfidence', -10), squad('morale', -4)], 'Aceitaram pensar no assunto. Isso não era o combinado.')),
        choice('cut', 'Cortar custos', 'A diretoria aplaude, o elenco sente', [cash(ctx.cost(0.4)), club('boardConfidence', 9), squad('morale', -8)], 'Primeiro cortaram o lanche. Foi o corte que mais doeu.'),
      ],
    }),
  },
  {
    id: 'board_praise', category: 'board', urgency: 'low', cooldown: 8,
    cast: (ctx) => (ctx.team.boardConfidence >= 78 ? {} : null), weight: () => 1.5,
    write: (ctx) => ({
      title: 'A diretoria está sorrindo', headline: 'Verba extra aprovada: onde colocar?', sender: BOARD,
      body: 'Quando a fase é boa, o cartão corporativo tem mais limite. Escolha antes que alguém compre um letreiro de LED.',
      choices: [
        choice('house', 'Reformar a gaming house', 'Descanso e química', [squad('fatigue', -14), club('chemistry', 5), squad('morale', 5)], 'Cadeiras novas. A cafeteira também foi promovida.'),
        choice('save', 'Guardar no caixa', 'Fôlego financeiro', [cash(ctx.cost(0.9))], 'O financeiro mandou um coração. Nunca tinha acontecido.'),
        choice('analyst', 'Contratar um analista', 'Leitura de mapa', [train('all', 4)], 'Ele assiste demo em velocidade dobrada e entende tudo.'),
      ],
    }),
  },
  {
    id: 'payroll', category: 'board', urgency: 'critical', cooldown: 4,
    cast: (ctx) => (ctx.team.budget < ctx.cost(1) ? {} : null), weight: () => 7,
    write: (ctx) => ({
      title: 'A folha não fecha', headline: 'Salários podem atrasar este mês', sender: ['Financeiro', 'Administração'],
      body: `Restam ${money(ctx.team.budget)} e a folha pede ${money(ctx.team.monthlyBurn)}. O elenco ainda não sabe. Ou finge que não sabe.`,
      choices: [
        choice('truth', 'Contar tudo ao elenco e pedir um mês', 'Depende da lealdade do grupo', [], 'Você projetou a planilha inteira na parede.', null,
          risk(0.2 + average(ctx.roster.map((p) => p.loyalty)) / 130, [cash(ctx.cost(0.7)), club('chemistry', 8)], 'Aceitaram. Um deles se ofereceu para esperar dois meses.', [squad('morale', -13), club('fanHype', -5)], 'A notícia estava na internet antes do fim da reunião.')),
        choice('loan', 'Empréstimo da diretoria', 'Dinheiro agora, confiança depois', [cash(ctx.cost(1.4)), club('boardConfidence', -14)], 'O dinheiro entrou com um olhar que valia juros.'),
        choice('garage', 'Vender equipamento antigo', 'Pouco, mas honesto', [cash(ctx.cost(0.45)), squad('morale', -4), club('fanHype', 4)], 'O mouse do primeiro título foi leiloado. Um fã pagou caro.', `${ctx.team.name} leiloa equipamento histórico para fechar as contas.`),
      ],
    }),
  },
  {
    id: 'meddling', category: 'board', urgency: 'medium', cooldown: 9,
    cast: (ctx) => one(top(ctx.starters, (p) => -p.form)), weight: (ctx) => (ctx.losingStreak >= 1 ? 1.8 : 0.6),
    write: (_ctx, c) => ({
      title: 'O diretor virou comentarista', headline: `Conselheiro sugere tirar ${A(c).nick} do time`, sender: BOARD,
      body: 'O e-mail tem prints de placar, um emoji de caveira e a frase "eu joguei 1.6". Está com cópia para todo o conselho.',
      choices: [
        choice('firm', 'Escalação é assunto da comissão', 'Autonomia que custa simpatia', [club('boardConfidence', -7), on(A(c), 'morale', 11), club('chemistry', 4)], 'O elenco soube. Ninguém comentou, todo mundo soube.'),
        choice('data', 'Convidar o conselheiro para um treino', 'Transforma crítico em aliado', [club('boardConfidence', 6), squad('morale', -2)], 'Levou três granadas na cara e saiu convertido.'),
        choice('obey', 'Prometer avaliar', 'Política interna', [club('boardConfidence', 9), on(A(c), 'morale', -13)], `${A(c).nick} recebeu o e-mail encaminhado por engano.`),
      ],
    }),
  },

  // ═════════════ Bootcamp ═════════════
  {
    id: 'europe_invite', category: 'bootcamp', urgency: 'medium', cooldown: 10,
    cast: (ctx) => {
      if (ctx.team.region === 'EU' || ctx.state.week < 4 || ctx.state.week > 13) return null;
      const rival = top(Object.values(ctx.state.teams).filter((t) => t.region === 'EU' && t.worldRank <= 20), (t) => t.fanHype);
      return rival ? { rival } : null;
    },
    weight: () => 2.5,
    write: (ctx, c) => {
      const rival = c.rival as FMTeam;
      return {
        title: 'Convite de bootcamp na Europa', headline: `${rival.name} oferece uma semana de treinos em Belgrado`, sender: [rival.name, `#${rival.worldRank} do mundo`],
        body: 'Ping de 9 ms, adversário de elite todo dia e um apartamento com cinco camas para sete pessoas.',
        choices: [
          choice('go', 'Fazer as malas', 'Evolução cara e cansativa', [cash(-ctx.cost(0.55)), train('all', 5), squad('fatigue', 10), { kind: 'jetlag', delta: 35 }, club('chemistry', 4)], 'Perderam doze treinos seguidos. No décimo terceiro, não.', `${ctx.team.name} em bootcamp na Europa com ${rival.name}.`),
          choice('online', 'Pedir treinos online', 'Parte do ganho, sem viagem', [train('all', 2), squad('fatigue', 3)], 'Com 190 de ping, toda smoke é arte abstrata.'),
          choice('no', 'Ficar em casa', 'Descanso e economia', [squad('fatigue', -8), squad('morale', 3)], 'O convite foi para outro time da região.'),
        ],
      };
    },
  },
  {
    id: 'bootcamp_fight', category: 'bootcamp', urgency: 'critical', cooldown: 6,
    cast: (ctx) => {
      if (ctx.state.lastBootcampWeek === null || ctx.state.week - ctx.state.lastBootcampWeek > 2) return null;
      const p = worstPair(ctx); return p ? { a: p[0], b: p[1] } : null;
    },
    weight: (ctx) => 5 + average(ctx.roster.map((p) => p.fatigue)) * 0.05,
    write: (ctx, c) => ({
      title: 'Briga no bootcamp', headline: `${A(c).nick} e ${B(c).nick} quase resolveram no braço`, sender: COACH_STAFF,
      body: 'Dia seis, mesma casa, mesmo banheiro. Começou com quem lava a louça e terminou com uma cadeira no jardim. A cadeira passa bem.',
      choices: [
        choice('separate', 'Quartos separados e um dia de folga', 'Esfria os ânimos', [bond(A(c), B(c), 6), squad('fatigue', -8), train('all', -1)], 'A cadeira voltou para a cozinha.'),
        choice('punish', 'Multa para os dois', 'Exemplo para o grupo', [on(A(c), 'morale', -8), on(B(c), 'morale', -8), bond(A(c), B(c), 9), club('boardConfidence', 4)], 'Nada une dois jogadores como a raiva do mesmo técnico.'),
        choice('x1', 'Resolver no x1, valendo a louça do mês', 'Do jeito CS', [], 'O time inteiro em volta de duas telas.', `Briga no ${ctx.team.name} foi resolvida no x1. Valendo louça.`,
          risk(0.62, [bond(A(c), B(c), 28), squad('morale', 9), club('chemistry', 5)], '30 a 28. Abraço no fim. Louça limpa até o Major.', [bond(A(c), B(c), -16), squad('morale', -5)], 'Alguém reclamou do mouse. Recomeçou tudo.')),
      ],
    }),
  },
  {
    id: 'strat_leak', category: 'bootcamp', urgency: 'high', cooldown: 9,
    cast: (ctx) => (ctx.state.pendingFixture ? {} : null), weight: () => 1.1,
    write: (ctx) => {
      const best = (Object.entries(ctx.team.mapMastery) as [MapId, number][]).sort((x, y) => y[1] - x[1])[0][0];
      const label = MAP_LABELS[best];
      return {
        title: 'O caderno vazou', headline: `Suas jogadas de ${label} estão num servidor de Discord`, sender: COACH_STAFF,
        body: 'Trinta e duas páginas, com setas. Alguém deixou o link público. O próximo adversário já entrou no documento. Duas vezes.',
        choices: [
          choice('rebuild', `Reescrever o livro de ${label}`, 'Trabalho dobrado', [train(best, -2), squad('fatigue', 9), club('chemistry', 3)], 'Quatro noites. O livro novo é melhor que o antigo.'),
          choice('trap', 'Usar o vazamento como isca', 'Genial ou desastroso', [], 'Você editou três páginas e deixou o link aberto.', null,
            risk(0.5 + (average(ctx.starters.map((p) => p.gameSense)) - 70) / 200, [train(best, 8), squad('morale', 6)], 'Eles estudaram a mentira inteira.', [train(best, -8), squad('morale', -5)], 'Eles perceberam na segunda seta.')),
          choice('accept', 'Trocar a prioridade de mapas', 'Perde um, ganha os outros', [train(best, -7), train('all', 2)], 'O veto ficou mais interessante.'),
        ],
      };
    },
  },
  {
    id: 'bad_internet', category: 'bootcamp', urgency: 'medium', cooldown: 10,
    cast: (ctx) => (ctx.team.tier === 3 ? {} : null), weight: () => 1.6,
    write: (ctx) => ({
      title: 'A internet caiu no 11 a 11', headline: 'O provedor promete visita entre 8h e 18h', sender: COACH_STAFF,
      body: 'Terceira queda na semana. O vizinho ofereceu a senha do wi-fi. A senha é o nome do cachorro.',
      choices: [
        choice('fiber', 'Contratar link dedicado', 'Resolve para sempre', [cash(-ctx.cost(0.15)), squad('morale', 7), train('all', 2)], 'O técnico chegou às 17h59.'),
        choice('lanhouse', 'Treinar numa lan house', 'Raiz, e a torcida ama', [cash(-ctx.cost(0.03)), club('fanHype', 8), club('chemistry', 3), squad('fatigue', 4)], 'Um garoto de doze anos eliminou o seu entry. Duas vezes.', `${ctx.team.name} treinando em lan house. Isso é CS.`),
        choice('neighbour', 'Usar o wi-fi do vizinho', 'De graça, com ping', [train('all', -2), squad('morale', -3), club('chemistry', 2)], 'O cachorro se chama Dust2. Era um sinal.'),
      ],
    }),
  },

  // ═════════════ Drama de LAN ═════════════
  {
    id: 'stage_fright', category: 'lan_drama', urgency: 'high', cooldown: 5,
    cast: (ctx) => { if (!ctx.lanAhead) return null; const p = top(ctx.starters, (x) => -(x.composure + x.tiltResistance)); return p && p.composure < 78 ? { a: p } : null; },
    weight: (_ctx, c) => 3 + (78 - A(c).composure) * 0.1,
    write: (ctx, c) => ({
      title: 'Mãos geladas', headline: `${A(c).nick} não dormiu pensando no palco`, sender: ['Psicologia do esporte', 'Departamento de performance'],
      body: `O treino é ótimo, a mira está em dia. Só que ${A(c).nick} perguntou três vezes se dá para ouvir a torcida de dentro da cabine.`,
      choices: [
        choice('psych', 'Sessões com a psicóloga', 'Evolução real', [cash(-ctx.cost(0.05)), trait(A(c), 'composure', 5), on(A(c), 'morale', 6)], 'Aprendeu a respirar em quatro tempos. Parece bobo. Não é.'),
        choice('noise', 'Treinar com torcida gravada no volume máximo', 'Terapia de choque', [], 'Os vizinhos não foram consultados.', null,
          risk(0.55, [trait(A(c), 'composure', 7), trait(A(c), 'tiltResistance', 4)], 'No terceiro dia, pediu para aumentar.', [on(A(c), 'morale', -11), on(A(c), 'fatigue', 8)], 'Agora ele ouve a torcida até no banho.')),
        choice('trust', 'Dizer que a vaga é dele, jogue como jogar', 'Confiança pura', [on(A(c), 'morale', 9), trait(A(c), 'loyalty', 4)], 'Dormiu oito horas naquela noite.'),
      ],
    }),
  },
  {
    id: 'visa', category: 'lan_drama', urgency: 'critical', cooldown: 14,
    cast: (ctx) => (ctx.lanAhead && ctx.team.region !== 'EU' && ctx.state.week >= 9 ? one(top(ctx.starters, (p) => p.ovr)) : null), weight: () => 2,
    write: (ctx, c) => ({
      title: 'Problema com o visto', headline: `Passaporte de ${A(c).nick} está preso na embaixada`, sender: ['Logística', 'Operações'],
      body: 'O voo é em quatro dias. A embaixada responde em cinco. A atendente gosta de CS, mas torce para o rival.',
      choices: [
        choice('lawyer', 'Pagar o processo de urgência', 'Caro e garantido', [cash(-ctx.cost(0.22)), on(A(c), 'fatigue', 3)], 'Carimbo às 16h52. O balcão fechava às 17h.'),
        choice('public', 'Fazer campanha pública', 'A torcida resolve?', [], 'A hashtag subiu em vinte minutos.', `#Libera${A(c).nick.replace(/[^A-Za-z0-9]/g, '')}: torcida se mobiliza pelo visto.`,
          risk(0.3 + ctx.team.fanHype / 200, [club('fanHype', 12), on(A(c), 'morale', 8)], 'Um deputado que nunca viu CS postou uma foto com o pôster do time.', [cash(-ctx.cost(0.3)), on(A(c), 'fatigue', 14), squad('morale', -5)], 'Teve que pagar a urgência e remarcar três voos.')),
        choice('later', 'Ele viaja depois, direto para o jogo', 'Economiza, chega quebrado', [on(A(c), 'fatigue', 20), on(A(c), 'form', -6)], 'Do aeroporto para a cabine. A mochila entrou junto.'),
      ],
    }),
  },
  {
    id: 'crowd', category: 'lan_drama', urgency: 'medium', cooldown: 6,
    cast: (ctx) => (ctx.lanAhead ? {} : null), weight: () => 2,
    write: (ctx) => ({
      title: 'A arena escolheu o rival', headline: 'Torcida local promete barulho do primeiro ao último round', sender: PRESS,
      body: 'Bandeiras, buzinas e um cartaz com o seu rosto. O retrato é até generoso.',
      choices: [
        choice('villain', 'Assumir o papel de vilão', 'Quem tem ego cresce', [club('fanHype', 9), ...ctx.starters.map((p) => on(p, 'form', p.ego >= 65 ? 7 : -3))], 'Você acenou para a vaia. A vaia adorou.', `${ctx.team.name} acena para a vaia. Nasce um vilão.`),
        choice('bubble', 'Fone, bolha e rotina', 'Estabilidade', [club('chemistry', 4), squad('morale', 2)], 'Ninguém viu o cartaz. Quase ninguém.'),
        choice('charm', 'Entrar com a bandeira do país-sede', 'Pode conquistar a arena', [], 'O silêncio durou dois segundos.', null,
          risk(0.6, [club('fanHype', 13), squad('morale', 6)], 'Metade da arena trocou de lado.', [club('fanHype', -5), squad('morale', -4)], 'Era a bandeira do país vizinho.')),
      ],
    }),
  },
  {
    id: 'jetlag', category: 'lan_drama', urgency: 'medium', cooldown: 4,
    cast: (ctx) => (ctx.state.jetlag >= 25 ? {} : null), weight: (ctx) => 2 + ctx.state.jetlag * 0.05,
    write: (ctx) => ({
      title: 'Quatro da manhã no corpo', headline: 'Metade do elenco acordada, metade dormindo em pé', sender: ['Departamento de performance', 'Saúde e rotina'],
      body: 'O relógio diz almoço, o corpo diz madrugada. O café do hotel já pediu reforço.',
      choices: [
        choice('protocol', 'Protocolo de sono e luz', 'Resolve boa parte', [cash(-ctx.cost(0.04)), { kind: 'jetlag', delta: -35 }, squad('fatigue', -6)], 'Óculos laranja às oito da noite. Ridículo e eficaz.'),
        choice('train', 'Treinar no horário do jogo e aguentar', 'Adapta sofrendo', [{ kind: 'jetlag', delta: -20 }, squad('fatigue', 8), train('all', 2)], 'No terceiro dia pararam de bocejar na call.'),
        choice('free', 'Cada um se vira', 'Sorte e café', [{ kind: 'jetlag', delta: -8 }, squad('morale', 3), club('chemistry', -3)], 'Dois se viraram. Três viraram a noite.'),
      ],
    }),
  },
  {
    id: 'hotel', category: 'lan_drama', urgency: 'low', cooldown: 9,
    cast: (ctx) => (ctx.lanAhead && ctx.roster.length >= 5 ? {} : null), weight: () => 1.2,
    write: (ctx) => ({
      title: 'O hotel errou a reserva', headline: 'Dois quartos para o time inteiro', sender: ['Logística', 'Operações'],
      body: 'Há uma convenção de dentistas na cidade. Os dentistas chegaram antes.',
      choices: [
        choice('upgrade', 'Mudar para um hotel melhor', 'Descanso garantido', [cash(-ctx.cost(0.1)), squad('fatigue', -8), squad('morale', 5)], 'Travesseiro com cardápio. Ninguém entendeu, todos pediram.'),
        choice('camp', 'Dormir todo mundo junto', 'Química no colchão inflável', [club('chemistry', 7), squad('fatigue', 6)], 'Às três da manhã alguém deu call dormindo. Era uma boa call.', `O ${ctx.team.name} dormiu em dois quartos e diz que foi a melhor noite do ano.`),
      ],
    }),
  },

  // ═════════════ Academy ═════════════
  {
    id: 'wonderkid', category: 'academy', urgency: 'high', cooldown: 8,
    cast: (ctx) => { const prospect = top(ctx.state.academy, (p) => p.readiness); return prospect && prospect.readiness >= 28 ? { prospect, a: ctx.state.players[prospect.playerId] } : null; },
    weight: (_ctx, c) => 1.5 + ((c.prospect as AcademyProspect).readiness - 28) * 0.06,
    write: (ctx, c) => {
      const kid = A(c);
      const canPromote = ctx.roster.length < 7;
      return {
        title: 'O garoto quer jogar', headline: `${kid.nick}, ${kid.age} anos, pede uma chance no principal`, sender: [kid.nick, 'Academy'],
        body: `Destruiu o treino contra os titulares e perguntou, sem ironia, que horas começa o próximo. Os olheiros falam em potencial de ${(c.prospect as AcademyProspect).potentialRange.join(' a ')}.`,
        choices: [
          canPromote
            ? choice('promote', 'Subir para o elenco agora', 'Entra no banco, ganha moral', [{ kind: 'promote', prospectId: kid.id }, club('fanHype', 6)], `${kid.nick} ligou para casa antes de sair da sala.`)
            : choice('scrim', 'Dar vaga fixa nos treinos do principal', 'O elenco está cheio', [on(kid, 'morale', 10), on(kid, 'form', 6), club('fanHype', 2)], 'Chegou uma hora antes. Todos os dias.'),
          choice('wait', 'Mais um semestre na base', 'Crescimento sem pressa', [on(kid, 'morale', -6), trait(kid, 'professionalism', 4)], 'Fez uma cara de dezessete anos. Tem dezessete anos.'),
          choice('mentor', 'Colocar ao lado de um veterano', 'Aprende com quem já viveu', [on(kid, 'morale', 7), trait(kid, 'composure', 4), trait(top(ctx.roster, (p) => p.age) as FMPlayer, 'loyalty', 3)], `${(top(ctx.roster, (p) => p.age) as FMPlayer).nick} fingiu que era um fardo. Não era.`),
        ],
      };
    },
  },
  {
    id: 'school', category: 'academy', urgency: 'low', cooldown: 10,
    cast: (ctx) => { const p = ctx.state.academy.map((x) => ctx.state.players[x.playerId]).find((x) => x.age <= 17); return p ? { a: p } : null; }, weight: () => 1.3,
    write: (ctx, c) => ({
      title: 'Prova de matemática', headline: `A mãe de ${A(c).nick} quer falar com você`, sender: [`Mãe de ${A(c).nick}`, 'Família'],
      body: '"Ele disse que tirou quatro porque estava rushando B. Eu quero saber quem é B."',
      choices: [
        choice('school', 'Escola primeiro, treino depois', 'Forma a pessoa', [trait(A(c), 'professionalism', 7), on(A(c), 'morale', -3), club('fanHype', 3)], 'Tirou oito. Mandou foto da prova no grupo do time.'),
        choice('tutor', 'Pagar um professor particular', 'Os dois mundos', [cash(-ctx.cost(0.04)), trait(A(c), 'professionalism', 4), trait(A(c), 'loyalty', 7), on(A(c), 'morale', 5)], 'O professor agora entende de economia. De CS.'),
        choice('grind', 'Talento assim não espera', 'Evolui rápido, a família não gosta', [on(A(c), 'form', 9), trait(A(c), 'loyalty', -8), club('fanHype', -4)], 'A mãe sabe quem é B. E está vindo aí.'),
      ],
    }),
  },
  {
    id: 'poached_kid', category: 'academy', urgency: 'high', cooldown: 9,
    cast: (ctx) => {
      const prospect = top(ctx.state.academy, (p) => ctx.state.players[p.playerId].potential);
      const rival = top(Object.values(ctx.state.teams).filter((t) => t.region === ctx.team.region && !t.isUser), (t) => t.vrsPoints);
      return prospect && rival && ctx.state.players[prospect.playerId].potential >= 80 ? { a: ctx.state.players[prospect.playerId], prospect, rival } : null;
    },
    weight: () => 1.8,
    write: (ctx, c) => ({
      title: 'Estão de olho na sua joia', headline: `${(c.rival as FMTeam).name} sondou ${A(c).nick}`, sender: ['Coordenação da base', 'Academy'],
      body: 'Ofereceram um computador novo e a promessa de "olhar com carinho". O garoto contou tudo. Isso já diz muito.',
      choices: [
        choice('contract', 'Bolsa maior e plano de carreira', 'Segura com projeto', [cash(-ctx.cost(0.06)), trait(A(c), 'loyalty', 12), on(A(c), 'morale', 8)], 'Assinou com a caneta que vocês usaram na estreia do time.'),
        choice('trust', 'Conversa franca, sem dinheiro', 'Depende da lealdade', [], 'Você perguntou o que ele queria de verdade.', null,
          risk(0.35 + A(c).loyalty / 180, [trait(A(c), 'loyalty', 9), trait(A(c), 'ambition', 3)], '"Quero subir por aqui." Simples assim.', [on(A(c), 'morale', -12), trait(A(c), 'loyalty', -10)], 'Respondeu que ia pensar. Pensou alto demais.')),
      ],
    }),
  },
  {
    id: 'mentor', category: 'academy', urgency: 'low', cooldown: 10,
    cast: (ctx) => {
      const veteran = top(ctx.roster.filter((p) => p.age >= 28), (p) => p.professionalism);
      const kid = ctx.state.academy[0];
      return veteran && kid ? { a: veteran, b: ctx.state.players[kid.playerId], prospect: kid } : null;
    },
    weight: () => 1.5,
    write: (ctx, c) => ({
      title: 'O veterano quer ensinar', headline: `${A(c).nick} se oferece para orientar ${B(c).nick}`, sender: [A(c).nick, 'Veterano'],
      body: '"Quando eu comecei, ninguém me explicou nada. Deixa eu explicar para ele."',
      choices: [
        choice('yes', 'Oficializar a mentoria', 'O garoto cresce, o veterano se motiva', [trait(B(c), 'composure', 6), trait(B(c), 'professionalism', 5), on(A(c), 'morale', 8), bond(A(c), B(c), 30)], 'Primeira aula: como perder um clutch sem quebrar o teclado.', `${A(c).nick} vira mentor de ${B(c).nick} na base do ${ctx.team.name}.`),
        choice('later', 'Depois da temporada', 'Foco nos jogos', [on(A(c), 'form', 4), on(A(c), 'morale', -4)], 'Entendeu. Mas ficou na porta mais um pouco.'),
      ],
    }),
  },
];

const KICKOFF_BODY: Record<CareerState['scenarioId'], string> = {
  open_qualifier: 'A sala de reunião é a cozinha. O conselho são dois sócios e uma cafeteira. Eles venderam um carro para bancar esta temporada e querem saber em que estrada estão entrando.',
  fallen_giant: 'Na parede, os troféus. Na tela, o ranking. Ninguém comenta a distância entre as duas coisas. Todos querem saber quanto tempo leva para encurtar.',
  br_last_dance: 'Cinco nomes que pararam um país. Um deles brincou que o joelho estala mais alto que a AWP. A diretoria não riu: os ingressos já esgotaram.',
  club_title_race: 'O cheque foi assinado antes do cafezinho chegar. O presidente só fez uma pergunta: a data dos playoffs do Major. O camarote já está reservado.',
  club_rebuild: 'A planilha tem duas abas: o que falta pagar e quem pode valer dinheiro daqui a dois anos. O conselho pede paciência à torcida e pressa a você.',
  weekly_challenge: 'Você tem uma temporada, uma regra maluca e milhares de técnicos com exatamente o mesmo problema. O conselho só quer saber se você é melhor que eles.',
  pro_bankrupt_giant: 'O elenco custa como campeão. A conta bancária discorda. O diretor financeiro trouxe a própria cadeira porque as da sala foram vendidas.',
  pro_historic_2016: 'O time a ser batido. Cada adversário estudou cada smoke de vocês. O conselho quer o topo, e só o topo.',
};
