// Textos da sala. Ficam fora do catálogo do jogo, que pede as chaves nos dez idiomas: por ora há português e inglês.
import { useI18n } from "../../i18n";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const PT = {
  room: "Sala", back: "Voltar ao jogo", light: "Usar tema claro", dark: "Usar tema escuro",
  week: (s: number, w: number) => `Temporada ${s} · semana ${w}`,
  tabs: { semana: "Semana", elenco: "Elenco", mercado: "Mercado", amigo: "Amigo", classico: "Clássico" },
  entry: {
    createTitle: "Carreira com um amigo", createLead: "Cada um comanda um clube no mesmo circuito. A semana vira quando os dois dão Pronto.",
    joinTitle: (host: string) => `${host} chamou você`, joinLead: "Escolha um clube e comece no mesmo circuito.",
    nick: "Seu apelido", nickHint: "De 3 a 16 letras. É como o seu amigo vai ver você.", club: "Seu clube", search: "Buscar clube", taken: "Do seu amigo",
    create: "Criar sala", join: "Entrar na sala", pick: "Escolha um clube", none: "Nenhum clube com esse nome.",
    codeLabel: "Já tem um código?", codeGo: "Abrir sala",
  },
  lobby: {
    title: "Chame o seu amigo", lead: "A sala começa quando ele entrar pelo link. Pode fechar esta página: ela volta neste mesmo endereço.",
    whats: "Convidar pelo WhatsApp", copy: "Copiar link", copied: "Link copiado", code: "Código da sala", yours: "Seu clube", waiting: "Esperando o seu amigo",
    invite: (club: string, link: string) => `Bora fazer uma carreira juntos no Road to Major? Eu fico com ${club}, você escolhe o seu: ${link}`,
    device: "O seu lugar fica guardado neste navegador. Em outro aparelho, você não consegue abrir a sala.",
  },
  ready: {
    go: (w: number) => `Pronto para a semana ${w}`, undo: "Tirar o Pronto", ready: "Pronto", thinking: "Decidindo", you: "Você",
    bothOpen: (left: string) => `Quando os dois derem Pronto, a semana vira. Prazo: ${left}.`,
    waiting: (nick: string, left: string) => `Falta ${nick}. Se o prazo acabar, o assistente assume em ${left}.`,
    turn: (nick: string) => `${nick} já deu Pronto. O seu Pronto vira a semana.`, late: "O prazo acabou. O próximo Pronto vira a semana na hora.",
    turning: "Virando a semana", hours: (n: number) => plural(n, "hora", "horas"), minutes: (n: number) => plural(n, "minuto", "minutos"),
    seenNow: "Na sala agora", seen: (t: string) => `Visto há ${t}`, days: (n: number) => plural(n, "dia", "dias"),
  },
  semana: {
    next: "Próximo jogo", noNext: "Nenhum jogo marcado nesta semana.", against: "Contra o seu amigo", rank: (n: number) => `#${n} no ranking`, bestOf: (n: number) => `Melhor de ${n}`,
    orders: "Preparar o jogo", last: (w: number) => `O que aconteceu na semana ${w}`, first: "A primeira semana ainda não foi jogada.",
    noGames: "Sem jogos", mine: "Seus jogos", theirs: (nick: string) => `Jogos de ${nick}`, win: "Vitória", loss: "Derrota", balance: "Caixa", ranking: "Ranking", assisted: "O assistente jogou esta semana.",
    table: "Ranking mundial", club: "Clube", points: "Pontos", mail: "Recados", noMail: "Nenhum recado.",
    pending: "Esperando você", raid: (nick: string, k: string) => `Querem pagar a multa de ${nick}: ${k}. Renove o contrato para encarecer a saída.`, trade: "Você recebeu uma proposta de troca.", challenge: (n: number) => `Você foi chamado para um amistoso, melhor de ${n}.`,
    see: "Ver", renew: "Renovar",
  },
  squad: {
    title: "Elenco", player: "Jogador", role: "Função", ovr: "Nível", form: "Rating", morale: "Moral", fatigue: "Cansaço", contract: "Contrato", salary: "Salário por mês", months: (n: number) => plural(n, "mês", "meses"),
    starter: "Titular", bench: "Reserva", swap: "Trocar com o banco", promote: "Pôr de titular", renew: "Renovar", release: "Dispensar", actions: "Ações",
    renewTitle: (n: string) => `Renovar com ${n}`, ask: (k: string) => `Ele pede ${k} por mês.`, releaseTitle: (n: string) => `Dispensar ${n}?`, releaseBody: (k: string) => `O clube paga ${k} de rescisão, e ele fica livre para qualquer clube, até o do seu amigo.`,
    offer: "Salário por mês (US$ mil)", length: "Duração", confirm: "Assinar", training: "Treino da semana", staff: "Comissão", level: (n: number) => (n ? `Nível ${n}` : "Vaga aberta"), hire: (k: string) => `Contratar por ${k}`, upgrade: (k: string) => `Subir de nível por ${k}`, top: "No máximo",
    money: "Caixa", free: "Livre para gastar", reserved: "Reservado em lances", payroll: "Folha por mês", sponsor: "Patrocínio por mês", confidence: "Confiança da diretoria",
    focus: { MAPA: "Mapa", UTILITARIO: "Granadas", RETAKE: "Retake", MIRA: "Mira", ANTI_ECO: "Anti-eco", DESCANSO: "Descanso" },
    staffRole: { ASSISTENTE_TATICO: "Assistente tático", ANALISTA_DEMO: "Analista de demo", PSICOLOGO: "Psicólogo", OLHEIRO_CHEFE: "Olheiro-chefe" },
  },
  market: {
    title: "Mercado", lead: "Os lances ficam fechados até a semana virar. O melhor leva; no empate, é sorteio.", closed: "O seu clube está em campeonato, e o mercado está fechado para ele.",
    search: "Buscar jogador ou clube", all: "Todas as funções", only: "Só quem dá para contratar", freeOnly: "Só sem clube", loading: "Abrindo o mercado", none: "Ninguém com esses filtros.",
    price: "Preço", free: "Sem clube", bid: "Fazer lance", more: "Mostrar mais", open: (n: number, max: number) => `Suas propostas · ${n} de ${max}`, noOffers: "Nenhuma proposta. O que você fizer aqui só o servidor vê.",
    bidTitle: (n: string) => `Lance por ${n}`, signTitle: (n: string) => `Proposta para ${n}`, raidTitle: (n: string) => `Pagar a multa de ${n}`,
    cash: "Para o clube (US$ mil)", salary: "Salário por mês (US$ mil)", atLeast: (k: string) => `A partir de ${k}`, send: "Enviar proposta", withdraw: "Retirar",
    sealed: "O valor sai do seu caixa livre agora e volta se você perder.", raidNote: "O seu amigo vai ver que você quer pagar a multa e pode renovar com o jogador antes da virada.",
    kind: { LANCE: "Lance", LIVRE: "Sem clube", MULTA: "Multa", TROCA: "Troca" },
    status: { ABERTA: "Aberta", RETIRADA: "Retirada", VENCEU: "Fechado", PERDEU: "Foi para o amigo", CAIU: "Não fechou", ACEITA: "Aceita", RECUSADA: "Recusada", CONTRAPROPOSTA: "Contraproposta" },
    worth: (cash: string, salary: string, m: number) => `${cash} + ${salary} por mês, ${m} meses`,
  },
  friend: {
    title: (club: string) => `Elenco: ${club}`, raid: (k: string) => `Pagar multa de ${k}`, raidSent: "Você já ofereceu a multa. O resultado sai na virada.", trade: "Propor troca", tradeTitle: "Troca entre vocês", give: "Você manda", want: "Você recebe", cash: "Dinheiro junto (US$ mil)",
    cashHint: "Positivo: você paga. Negativo: o seu amigo paga.", send: "Enviar proposta", accept: "Aceitar", refuse: "Recusar", counter: "Contrapropor", offers: "Trocas em aberto", none: "Nenhuma troca em aberto.",
    youPay: (k: string) => `Você paga ${k}`, youGet: (k: string) => `Você recebe ${k}`, nobody: "Ninguém", sent: "Enviada, esperando resposta", got: "Recebida", nothing: "Escolha pelo menos um jogador.",
  },
  duel: {
    title: "Clássico", record: (w: number, l: number) => `${w} a ${l}`, official: "Oficiais", maps: "Mapas", never: "Vocês ainda não se enfrentaram.", history: "Confrontos", friendly: "Amistoso", play: "Chamar para um amistoso", bestOf: "Formato",
    note: "Vale só para o placar de vocês: não mexe em ranking, caixa nem cansaço. Até três por semana.", open: "Convite enviado. O jogo sai quando o seu amigo aceitar.", got: (n: number) => `Convite para um amistoso, melhor de ${n}.`, accept: "Aceitar e jogar", refuse: "Recusar", cancel: "Cancelar convite",
    plan: "Seu plano para o clássico", planNote: "Serve para o próximo amistoso e para o jogo oficial entre vocês. O seu amigo não vê.", ban: "Vetar primeiro", pick: "Escolher primeiro", auto: "O assistente decide", style: "Jeito de jogar", save: "Guardar plano", saved: "Plano guardado",
    styles: { PADRAO: "Padrão", AGRESSIVO: "Agressivo", LENTO: "Lento", ANTI_STRAT: "Anti-strat" },
    beats: { PADRAO: "Não ganha nem perde de nenhum outro.", AGRESSIVO: "Pega o lento desarmado. Sofre contra anti-strat.", LENTO: "Fura o anti-strat. Sofre contra o agressivo.", ANTI_STRAT: "Lê o agressivo. Sofre contra o lento." },
    ban2: "vetou", pick2: "escolheu", decider: "Decisivo", you: "Você", best: (n: string, r: string) => `Melhor em campo: ${n}, ${r}`, veto: "Veto",
  },
  months: (n: number) => `${n} meses`, close: "Fechar", cancel: "Cancelar", loading: "Abrindo a sala",
  offline: "Sem conexão. A sala volta sozinha quando a internet voltar.",
  gone: { SALA_NAO_EXISTE: "Esta sala não existe. Confira o código com o seu amigo.", ASSENTO: "Este navegador não tem lugar nesta sala.", ATUALIZE: "A sala é de uma versão mais nova do jogo. Recarregue a página." } as Record<string, string>,
  errors: {
    REDE: "Sem conexão. Tente de novo.", CALMA: "Muitos pedidos seguidos. Espere um pouco.", ERRO: "Não deu certo. Tente de novo.", TENTE_DE_NOVO: "O seu amigo mexeu na sala ao mesmo tempo. Tente de novo.",
    APELIDO: "Use de 3 a 16 letras, sem palavrão.", APELIDO_REPETIDO: "O seu amigo já usa esse apelido.", CLUBE: "Escolha um clube da lista.", CLUBE_OCUPADO: "Esse clube já é do seu amigo.", SALA_CHEIA: "A sala já tem dois técnicos.", SALA_NAO_EXISTE: "Esta sala não existe.", ASSENTO: "Este navegador não tem lugar nesta sala.", ATUALIZE: "Recarregue a página para abrir a versão nova.",
  } as Record<string, string>,
  refusals: {
    INVALIDO: "Este pedido não vale mais.", CAIXA: "O caixa livre não cobre.", SEM_EFEITO: "O clube não consegue fazer isso agora.", LIMITE_AMISTOSO: "Já há um convite aberto, ou vocês jogaram três nesta semana.", SEMANA_VIROU: "A semana já virou. Confira a nova antes de dar Pronto.",
    JOGADOR: "Ele não está mais disponível.", TERMOS: "Confira os valores.", ELENCO: "O seu elenco não comporta.", FECHADO: "Mercado fechado: um dos clubes está em campeonato.", ULTIMATO: "A diretoria bloqueou contratações.", EMPRESTADO: "Ele está emprestado.", RANKING: "Ele só sai para um clube mais bem colocado.",
    ABAIXO: "O valor está abaixo do pedido.", SALARIO: "O salário está abaixo do pedido.", LIMITE: "Você já tem quatro propostas abertas, ou uma para este jogador.", RECENTE: "Ainda não: há pouco houve uma multa, ou ele acabou de chegar.", ELENCO_AMIGO: "O elenco do seu amigo ficaria fora do limite.", SEGUROU: "O seu amigo renovou com ele antes.", JA_SAIU: "Ele já assinou com um clube.",
  } as Record<string, string>,
};
export type RoomText = typeof PT;

export const EN: RoomText = {
  room: "Room", back: "Back to the game", light: "Use light theme", dark: "Use dark theme",
  week: (s, w) => `Season ${s} · week ${w}`,
  tabs: { semana: "Week", elenco: "Roster", mercado: "Market", amigo: "Friend", classico: "Derby" },
  entry: {
    createTitle: "Career with a friend", createLead: "Each of you runs a club on the same circuit. The week moves on when you are both ready.",
    joinTitle: (host) => `${host} invited you`, joinLead: "Pick a club and start on the same circuit.",
    nick: "Your nickname", nickHint: "3 to 16 characters. This is how your friend sees you.", club: "Your club", search: "Find a club", taken: "Your friend's",
    create: "Create room", join: "Join room", pick: "Pick a club", none: "No club with that name.", codeLabel: "Already have a code?", codeGo: "Open room",
  },
  lobby: {
    title: "Invite your friend", lead: "The room starts when they join through the link. You can close this page: it comes back at this address.",
    whats: "Invite on WhatsApp", copy: "Copy link", copied: "Link copied", code: "Room code", yours: "Your club", waiting: "Waiting for your friend",
    invite: (club, link) => `Want to run a Road to Major career together? I have ${club}, you pick yours: ${link}`,
    device: "Your seat is kept in this browser. You cannot open the room on another device.",
  },
  ready: {
    go: (w) => `Ready for week ${w}`, undo: "Not ready after all", ready: "Ready", thinking: "Deciding", you: "You",
    bothOpen: (left) => `The week moves on when you are both ready. Time left: ${left}.`, waiting: (nick, left) => `Waiting for ${nick}. If time runs out, the assistant takes over in ${left}.`,
    turn: (nick) => `${nick} is ready. The week moves on when you are.`, late: "Time is up. The next Ready moves the week on right away.",
    turning: "Playing the week", hours: (n) => plural(n, "hour", "hours"), minutes: (n) => plural(n, "minute", "minutes"), seenNow: "In the room now", seen: (t) => `Seen ${t} ago`, days: (n) => plural(n, "day", "days"),
  },
  semana: {
    next: "Next match", noNext: "No match scheduled this week.", against: "Against your friend", rank: (n) => `#${n} in the ranking`, bestOf: (n) => `Best of ${n}`,
    orders: "Prepare the match", last: (w) => `What happened in week ${w}`, first: "The first week has not been played yet.", noGames: "No matches", mine: "Your matches", theirs: (nick) => `${nick}'s matches`, win: "Win", loss: "Loss", balance: "Balance", ranking: "Ranking", assisted: "The assistant played this week.",
    table: "World ranking", club: "Club", points: "Points", mail: "Messages", noMail: "No messages.", pending: "Waiting for you", raid: (nick, k) => `Someone wants to pay ${nick}'s buyout: ${k}. Renew the contract to raise the price.`, trade: "You received a trade offer.", challenge: (n) => `You were challenged to a friendly, best of ${n}.`, see: "View", renew: "Renew",
  },
  squad: {
    title: "Roster", player: "Player", role: "Role", ovr: "Level", form: "Rating", morale: "Morale", fatigue: "Fatigue", contract: "Contract", salary: "Monthly salary", months: (n) => plural(n, "month", "months"),
    starter: "Starter", bench: "Bench", swap: "Swap with the bench", promote: "Make a starter", renew: "Renew", release: "Release", actions: "Actions",
    renewTitle: (n) => `Renew with ${n}`, ask: (k) => `They ask for ${k} a month.`, releaseTitle: (n) => `Release ${n}?`, releaseBody: (k) => `The club pays ${k} in severance and the player is free to join anyone, even your friend.`,
    offer: "Monthly salary (US$ k)", length: "Length", confirm: "Sign", training: "Training this week", staff: "Staff", level: (n) => (n ? `Level ${n}` : "Vacant"), hire: (k) => `Hire for ${k}`, upgrade: (k) => `Upgrade for ${k}`, top: "Maxed out",
    money: "Balance", free: "Free to spend", reserved: "Held in bids", payroll: "Monthly payroll", sponsor: "Monthly sponsorship", confidence: "Board confidence",
    focus: { MAPA: "Map", UTILITARIO: "Utility", RETAKE: "Retake", MIRA: "Aim", ANTI_ECO: "Anti-eco", DESCANSO: "Rest" },
    staffRole: { ASSISTENTE_TATICO: "Tactical assistant", ANALISTA_DEMO: "Demo analyst", PSICOLOGO: "Psychologist", OLHEIRO_CHEFE: "Head scout" },
  },
  market: {
    title: "Market", lead: "Bids stay sealed until the week moves on. The best one wins; a tie is drawn.", closed: "Your club is at an event, so the market is closed for it.",
    search: "Find a player or club", all: "All roles", only: "Only players you can sign", freeOnly: "Only free agents", loading: "Opening the market", none: "Nobody matches these filters.",
    price: "Price", free: "Free agent", bid: "Place bid", more: "Show more", open: (n, max) => `Your offers · ${n} of ${max}`, noOffers: "No offers. Only the server sees what you do here.",
    bidTitle: (n) => `Bid for ${n}`, signTitle: (n) => `Offer to ${n}`, raidTitle: (n) => `Pay ${n}'s buyout`, cash: "To the club (US$ k)", salary: "Monthly salary (US$ k)", atLeast: (k) => `From ${k}`, send: "Send offer", withdraw: "Withdraw",
    sealed: "The amount leaves your free balance now and comes back if you lose.", raidNote: "Your friend will see that you want to pay the buyout and can renew with the player before the week moves on.",
    kind: { LANCE: "Bid", LIVRE: "Free agent", MULTA: "Buyout", TROCA: "Trade" }, status: { ABERTA: "Open", RETIRADA: "Withdrawn", VENCEU: "Done", PERDEU: "Went to your friend", CAIU: "Fell through", ACEITA: "Accepted", RECUSADA: "Refused", CONTRAPROPOSTA: "Countered" },
    worth: (cash, salary, m) => `${cash} + ${salary} a month, ${m} months`,
  },
  friend: {
    title: (club) => `Roster: ${club}`, raid: (k) => `Pay buyout of ${k}`, raidSent: "You already offered the buyout. You will know when the week moves on.", trade: "Offer a trade", tradeTitle: "Trade between you", give: "You send", want: "You get", cash: "Cash included (US$ k)", cashHint: "Positive: you pay. Negative: your friend pays.", send: "Send offer", accept: "Accept", refuse: "Refuse", counter: "Counter", offers: "Open trades", none: "No open trades.",
    youPay: (k) => `You pay ${k}`, youGet: (k) => `You get ${k}`, nobody: "Nobody", sent: "Sent, waiting for an answer", got: "Received", nothing: "Pick at least one player.",
  },
  duel: {
    title: "Derby", record: (w, l) => `${w} to ${l}`, official: "Official", maps: "Maps", never: "You have not met yet.", history: "Meetings", friendly: "Friendly", play: "Challenge to a friendly", bestOf: "Format", note: "It only counts for your head-to-head: ranking, balance and fatigue stay the same. Up to three a week.", open: "Challenge sent. The match is played when your friend accepts.", got: (n) => `Friendly challenge, best of ${n}.`, accept: "Accept and play", refuse: "Refuse", cancel: "Cancel challenge",
    plan: "Your derby plan", planNote: "Used in the next friendly and in official matches between you. Your friend cannot see it.", ban: "Ban first", pick: "Pick first", auto: "The assistant decides", style: "Style", save: "Save plan", saved: "Plan saved",
    styles: { PADRAO: "Default", AGRESSIVO: "Aggressive", LENTO: "Slow", ANTI_STRAT: "Anti-strat" }, beats: { PADRAO: "Neither beats nor loses to any other.", AGRESSIVO: "Catches a slow team off guard. Struggles against anti-strat.", LENTO: "Gets through anti-strat. Struggles against aggression.", ANTI_STRAT: "Reads aggression. Struggles against a slow team." },
    ban2: "banned", pick2: "picked", decider: "Decider", you: "You", best: (n, r) => `Best player: ${n}, ${r}`, veto: "Veto",
  },
  months: (n) => `${n} months`, close: "Close", cancel: "Cancel", loading: "Opening the room", offline: "No connection. The room comes back on its own when you are online.",
  gone: { SALA_NAO_EXISTE: "This room does not exist. Check the code with your friend.", ASSENTO: "This browser has no seat in this room.", ATUALIZE: "This room is from a newer version of the game. Reload the page." },
  errors: {
    REDE: "No connection. Try again.", CALMA: "Too many requests. Wait a moment.", ERRO: "That did not work. Try again.", TENTE_DE_NOVO: "Your friend changed the room at the same time. Try again.", APELIDO: "Use 3 to 16 characters, no swearing.", APELIDO_REPETIDO: "Your friend already uses that nickname.", CLUBE: "Pick a club from the list.", CLUBE_OCUPADO: "That club is your friend's.", SALA_CHEIA: "The room already has two coaches.", SALA_NAO_EXISTE: "This room does not exist.", ASSENTO: "This browser has no seat in this room.", ATUALIZE: "Reload the page to open the new version.",
  },
  refusals: {
    INVALIDO: "This request is no longer valid.", CAIXA: "Your free balance does not cover it.", SEM_EFEITO: "The club cannot do that right now.", LIMITE_AMISTOSO: "There is an open challenge, or you already played three this week.", SEMANA_VIROU: "The week already moved on. Check the new one before you are ready.", JOGADOR: "The player is no longer available.", TERMOS: "Check the values.", ELENCO: "Your roster has no room.", FECHADO: "Market closed: one of the clubs is at an event.", ULTIMATO: "The board blocked signings.", EMPRESTADO: "The player is on loan.", RANKING: "The player only leaves for a higher-ranked club.", ABAIXO: "The amount is below the asking price.", SALARIO: "The salary is below what they ask.", LIMITE: "You have four open offers, or one for this player.", RECENTE: "Not yet: there was a recent buyout, or the player just arrived.", ELENCO_AMIGO: "Your friend's roster would go over the limit.", SEGUROU: "Your friend renewed first.", JA_SAIU: "The player already signed with a club.",
  },
};

export function useRoomText(): RoomText {
  const { locale } = useI18n();
  return locale.startsWith("pt") ? PT : EN;
}
export const failText = (t: RoomText, f: { error: string; reason?: string }): string => (f.reason && t.refusals[f.reason]) || t.errors[f.error] || t.errors.ERRO;
