# Road to Major v3 · Visão Geral e Avançar

**Especificação de produto, interação e motor para o Manager**

Base inspecionada em 22/12/2026 · `feat/road-to-major-v3-fm-overview-avancar` · `80ce8a9`, mesmo commit local de `origin/feat/road-to-major-v3-consolidado` (PR #225). Destino de implementação para Claude Opus 5.6. Nenhuma alteração de runtime faz parte deste documento.

[Estado atual](#1-estado-atual) · [Primeiro acesso](#2-primeiro-acesso) · [Tempo e save](#3-tempo-e-save) · [Decisões](#4-decisões) · [Interação](#5-interação) · [Visão Geral](#6-visão-geral) · [Torneios](#7-torneios) · [Idiomas](#8-idiomas) · [Implementação](#9-implementação) · [Aceite](#10-aceite) · [Riscos e limites](#11-riscos-e-limites)

## A experiência em 20 segundos

Segunda, primeiro expediente na FURIA. O topo diz **Avançar**. A primeira linha diz **“A estreia é sábado contra a MGLZ”**. Logo abaixo, “Você tem uma sessão livre. Nuke é o mapa previsto.” Há um link discreto **Preparar Nuke** e a garantia “Avançar para nas decisões e antes da partida”. Dá para seguir sem abrir seis cartas.

O treinador pressiona Espaço. Terça passa com um lembrete da sessão livre. Na quarta chega uma oferta pelo reserva. O relógio para na quarta, a caixa abre na proposta e mostra quanto entra, quem ficaria sem substituto e até quando responder. Recusar mantém a escalação. Aceitar exige confirmação. Em ambos os casos o resultado fica visível até o próximo comando. Sábado, a cabine abre o pré-jogo. **Só o treinador decide jogar ou delegar.**

Essa sequência é um exemplo de teste com oferta controlada. Em produção, uma semana tranquila pode levar da segunda ao pré-jogo com um toque. As decisões precisam ter consequências reconhecíveis. Uma promessa feita hoje volta com o progresso do jogador, um prazo e uma consequência no vestiário.

## 1. Estado atual

Os caminhos abaixo partem de `src/v3/`, salvo indicação. Esta seção descreve a base. As seções seguintes especificam a mudança.

### 1.1 Entrada, rotas e tempo

| Ponto inspecionado | Comportamento observado e consequência |
|---|---|
| `RoadToMajorV3.tsx` · `Game` | Lê `location.hash` em `mode, tab = "hub", sub = ""`, escuta `hashchange` e salva `f` em efeito com `F.saveFmCareer(f)`. Ignora o booleano de falha. Oculta o cabeçalho global na gestão com save, exceto `novo`, `brasil` e `partida`. `Live` carrega sob demanda com checkpoint por ID. `finish` chama `finishFmCareerMatch`, registra no perfil e volta a `#carreira/hub`. |
| `components/LandingPage.tsx` · `Modes`, `CentralHub.tsx`, `HubScreen.tsx` | O modo aponta a `#carreira`. O atalho de retomada aponta a `#carreira/partida` quando existe `liveMatch` e a `#carreira/hub` nos demais casos. `HubScreen` lê o próximo rival mesmo quando o jogo da semana já acabou. |
| `components/CareerFmShell.tsx` · `Manager`, `Selection`, `PAGES`, `ALIAS`, `pageOf` | Sem save, `novo` ou `brasil` mostram seleção. Começar manda ao hub. Hoje `inbox` é alias de `hub`, `demo` de `sala` e o destino padrão é `FmInboxScreen`. `#carreira/inbox/<id>` já fornece `focusId`. Elenco recebe ID, tática recebe mapa, calendário recebe semana e o portal usa `sub` como seção. |
| `FmShell`, `SideNav`, `TopBar`, `useWeekCommand` no mesmo arquivo | No hub, `page !== "hub"` suprime confronto, indicadores e comando da barra. O comando fica em `Context` de `components/career/FmInboxScreen.tsx`, que pode sair da vista na leitura compacta. Nas demais telas, a barra mostra “Dia de jogo” quando há rival. O bloqueio por `requestAnimationFrame` cobre um quadro. Delegar confirma e chama a virada inteira. |
| `components/career/fmWeek.ts` · `fmWeek` | Deriva rival, titulares, médias, diretoria, mapa, estimativa, Pick’Em e `RETOMAR / RESULTADO / AVANCAR_JOGADO / JOGAR / AVANCAR_PAUSA`. Se há torneio e rival, já se pode jogar. A ordem do mapa é ao vivo → histórico da semana → primeiro pick concluído → selecionado. |
| `engine/career/types.ts`, `shared.ts`, `fmCareer.ts` | `FmCareerState` estende `CalendarState`. `absWeek = (season − 1) × SEASON_WEEKS + week` começa em 1. `hasPlayedThisWeek` compara `lastMatchAbsWeek` com `absWeek`. `prepareWeek` escolhe um `nextOpponentId` com `chooseOpponent`, reinicia veto e abre demo. Não há cursor diário na carreira. A entrada pública é `engine/career/fmCareer.ts`. |
| `engine/career/fmCareer.ts` · `advanceCareerWeek` | Bloqueia partida em andamento. Roda `runWeeklySchedule`, finaliza live encerrada ou chama `simulateUserMatch`, simula rivais, desenvolve jogadores, aplica bootcamp e química, empréstimos, scouting, `closeDepthWeek` e marcos. Vira semana ou temporada, fecha o mês a cada quatro semanas absolutas, prepara o rival, credita a fase de Major, executa `advanceFmWorld`, `sendWeeklyInbox` e `openDepthWeek`. Usar essa função a cada dia simularia jogos e cobraria contas indevidamente. |
| `engine/career/depth/state.ts`, `depth/staff.ts` e `components/career/StaffSchedulePanel.tsx` | A agenda já tem cinco blocos indexados de 0 a 4, começa inativa, pode ser executada manualmente e é repetida em lote. `canRunSchedule`, `lastRunAbsWeek` e `weeklyPlan.lastTrainedAbsWeek` evitam acumular a sessão de `setWeeklyTraining` com a agenda. `runBlock` é interno. Scrim sem adversário válido vira interna. |

### 1.2 Mensagens, vestiário e mercado

- `engine/career/inbox.ts` cria até seis cartas de abertura pelo `sendWelcomeInbox` no cenário inicial com rival. `sendWeeklyInbox` cuida de banco, renovação e reunião mensal. `shared.ts/pushInbox` usa `msg-<nextSerial>`, põe a mais nova à frente e retém 50. Notícias e lançamentos também usam o serial. `markInboxRead` e `answerInboxMessage` têm efeitos diferentes. A tela filtra pendentes por `!answered && choices.length > 0`, marca leitura quando o corpo aparece e calcula a prévia `impact` pela função pura de resposta.
- `engine/career/depth/press.ts` liga coletiva e carta por `pressId`. `sendPreMatchPress` cobre clássico, Legends ou pressão máxima. `sendPressConference` vem de `applyUserResult`. `answerPressConference` registra o tom e atualiza a carta, inclusive via `Press` de `components/career/Pressure.tsx` em Diretoria. Uma entrevista HLTV é outra entidade. Hoje o atalho pós-jogo “Ler coletiva” de `Context` aponta genericamente a entrevistas.
- `engine/career/depth/lockerRoom.ts` já tem `getLockerRoomSnapshot`, hierarquia, duplas, idioma, `makePlayerPromise` e `evaluatePromisesWeekly`. Quebra pode afetar colegas e gera informe sem escolhas. `RealPlayer.morale` é a medida individual disponível. `components/career/Depth.tsx/LockerRoomPanel` inicia a seleção pelo primeiro jogador.
- `engine/career/depthMechanics.ts` guarda vazamentos em `s.comms`, com tom, escolhas e validade. `DemoRoomPanel.tsx` lista só os quatro primeiros. `engine/career/living.ts` integra `answerFmInterview`, `answerFmPhone`, `readFmPhone`, `spreadFmMatch` e `advanceFmWorld`. `engine/immersion/immersion.ts` compõe telefone, Hall, stickers, grafites e palpites. `backstagePhone.ts` já usa fatos e respostas com pressão, hype e moral. `components/BackstageOverlays.tsx/PhonePanel` escolhe conversa localmente.
- `engine/career/market.ts` faz propostas do usuário. `depth/deals.ts` inclui testes, cláusulas e leilões. `interestedClubs` e `moveToRival` são internos. `checkReleaseClauses` pode transferir automaticamente mediante multa e só então avisar. Falta uma oferta recebida negociável pelo nosso jogador. `RosterScreen.tsx` oferece link para o mercado.

### 1.3 Competição e estatísticas

- `data/tournaments.ts` define 26 semanas, pausas 10 e 19, RMR nas semanas 6/14/23, Majors em 8–9, 17–18 e 25–26. `getEligibleTournamentsForClub` ordena opções por tier e premiação. `getActiveTournamentForWeek` considera região, VRS, `majorSpot` e `majorRun`. Pode haver semana livre fora da pausa. Os IDs incluem a semana. Repetir o nome em duas semanas não cria uma chave.
- `components/career/FmCalendarScreen.tsx` tem régua semanal, elegibilidade, resultados e Jornada Brasil. `components/HltvPortalPanel.tsx/Tournaments` usa `world.coverage`. `engine/hltv/hltvEngine.ts/buildCoverage` lista até 16 candidatos por evento, o confronto do usuário e resultados do circuito. `simulateRivalMatches` pareia clubes do mundo por proximidade no ranking. Esses pares não trazem uma árvore de classificação do torneio.
- `applyUserResult` registra um único mapa em `FmMatchRecord`, retém 200 partidas e aplica prêmio, VRS, moral, forma, química, diretoria, profundidade e coletiva. Vitória no RMR dá vaga. Vitória em Challengers leva a Legends. Vitória em Legends dá `CHAMPIONS` e o prêmio do título. `reachMajorStage` paga a diferença de stickers. Mesmo com veto BO3 o fluxo aqui liquida um mapa.
- `engine/immersion/pickemBoard.ts` contém `majorField`, `playSwiss` interno e `simulateMajorSwiss`. O suíço de 16 termina em três vitórias ou derrotas. `settleBoards` resolve cartelas travadas após Challengers e pode condicionar a classificação ao resultado do usuário. Guarda `standings` finais, sem histórico de pares. A lista travada pode diferir do campo atual. Não há chave persistida de playoffs do Manager.
- `components/portal/worlds.ts/fmWorld` expõe `getFmWorldRanking`, `getFmStatLeaders` e `getFmCoverage` de `living.ts`. `buildWorldRanking` usa VRS e `previousRanks`, inicialmente estimados a partir da forma. `getStatLeaders` usa titulares e alterna carreira e temporada segundo amostra e limite. `data/realTeams.ts` combina `src/data/bo3-2026.json`, `src/data/bo3-ages.json` e elencos curados. `buildStats` e a forma inicial usam geração do jogo. **HLTV Vivo representa o mundo do save.** Não requer rede nem promete dados oficiais em tempo real.

### 1.4 Conferência de referência

Executei os módulos atuais em memória com Node 24, sem escrever em storage. Em `createFmCareer("furia")`, T1/S1 abre `w01-blast-premier-copenhagen` contra `mongolz` (MGLZ), `de_nuke`, VRS #4 com 1.932 pontos. A forma inicial do clube é VVDVV. A estimativa arredondada é **63%**, público **57%**. O valor de 61% do estudo anterior ficou desatualizado. Seis mensagens, três decisões, uma entrevista e uma comunicação aberta coexistem. O histórico do save está vazio.

Ao iterar `advanceCareerWeek` 26 vezes sem intervenção, observei queda em Austin na S8, S9 livre e S10 de pausa, e avanço a Legends em Xangai na S18. A T2 começou na S1 com 23 registros de partida. Usar essa distinção nos estados vazios. Esses valores documentam a base para testes e nunca entram como constantes na interface.

## 2. Primeiro acesso

**Decisão de navegação.** `#carreira`, `#carreira/hub` e o retorno da seleção abrem **Visão Geral**. `hub` ganha item próprio acima de **Caixa de Entrada**. Remover o alias `inbox → hub`, dar a `inbox` página própria e mover para ela o contador de não lidas. Aceitar `#carreira/visao-geral` como alias de leitura. Manter `demo → sala`, todas as outras páginas e o acesso ao celular. `#hub` continua sendo a Central global.

1. Sem save, conservar `Selection`, organização própria, confirmação de substituição e `#carreira/brasil`. Cancelar não altera o estado. A retomada explícita da Central com live preserva o atalho direto. Entrada comum com live mostra “Retomar partida” ou “Ver resultado”.
2. Primeira dobra com save normal. O olho encontra o verbo no alto à direita, depois **o que merece atenção hoje**, depois a trajetória no torneio e a escalação que pode mudá-la. A faixa sugere uma ação opcional fundamentada. Abrir a home não lê cartas, responde mensagens ou sorteia fatos.
3. Ordem da sugestão quando o tempo está livre — sessão disponível com fadiga média acima de 65 → planejar descanso, veto iniciado → concluir veto, sessão disponível → preparar mapa, confronto definido → estudar adversário, pausa → conferir próximo evento. Após partida, placar e variação do VRS com link da coletiva real. Pendência urgente substitui a sugestão por motivo, prazo e ação.
4. Só existe **um comando global de tempo**, em `TopBar`, inclusive na inbox e no celular. Remover o CTA duplicado de `Context` e compactar ali o confronto. Conservar `Wire` e a leitura com ações fixas. Links da home abrem tarefas, nunca disparam partida ou tempo.
5. Um save retomado com decisão aberta mostra a pendência no topo, sem salto ao carregar. O salto acontece ao tentar avançar ou quando o avanço em curso encontra o evento. Sair para consultar elenco, agenda ou mercado é sempre possível.

## 3. Tempo e save

### 3.1 Um cursor dentro da semana

Manter 26 semanas de sete dias e uma partida oficial do clube por semana no máximo. Dia 0 = segunda, 4 = sexta, 5 = sábado de jogo, 6 = domingo de balanço. É o calendário esportivo comprimido da carreira. Mostrar “Qua · T1 · S08/26” e “Sábado · em 3 dias”. Evitar datas gregorianas, fusos do computador e o relógio real. O sábado fixo deixa os cinco blocos existentes antes da partida e reserva o domingo para repercussão. Eventos e prazos variam.

`absDay(s) = 7 * (absWeek(s) - 1) + day`, desde zero. A S26 termina em 181, T2/S1 começa em 182. Derivar temporada, semana, rótulo, proximidade e prazo dessa conta. Nunca persistir outra data de calendário. Prazo semanal inclusivo `W` termina no dia `7*W - 1`, respeitando o momento em que cada função atual expira seu próprio registro.

Contrato proposto em `engine/career/types.ts`. Campos opcionais na borda do save, normalizados no domínio. Os trechos de tipos descrevem contratos, sem implementar o runtime.

```ts
type FmDay = 0 | 1 | 2 | 3 | 4 | 5 | 6
type EventState = "OPEN" | "DEFERRED" | "RESOLVED" | "EXPIRED" | "VOID"
type DecisionRef =
  | { kind: "SALE", messageId: string, playerId: string, buyerId: string, priceK: number }
  | { kind: "MORALE", playerId: string, before: number, after: number, promiseId?: string }
  | { kind: "DRAW", tournamentId: string, opponentId: string }
  | { kind: "TRAINING", block: 0|1|2|3|4, cause: "SCRIM"|"FATIGUE" }
  | { kind: "MAIL"|"COMMS"|"PHONE"|"INTERVIEW"|"WAR"|"TRIAL", sourceId: string }
  | { kind: "BOARD", startedAbsWeek: number }
  | { kind: "CONTRACT", playerId: string }

interface FmDecision {
  id: string
  ref: DecisionRef
  openedDay: number
  dueDay?: number                 // só existe quando o domínio tem prazo
  wakeDay?: number
  status: EventState
  outcome?: string                // código semântico, ex. DECLINED ou DISMISSED
}
interface FmDiary {
  version: 1
  day: FmDay
  enteredThrough: number           // último absDay com abertura processada
  events: FmDecision[]
  cooldownUntil: Record<string, number>
  weekTraining?: { weekAbs: number, doneMask: number, applied: TrainingBlock[] }
  legacyBatchDue?: boolean
  moraleArmed: Record<string, boolean>
  lastMorale: Record<string, number>
  log: Array<{ at: number, code: string, refId?: string, delta?: number }>
}
// FmCareerState.diary?: FmDiary
// FmCareerState.competitions?: FmCompetition[]       (§7)
// InboxMessage.decisionId?: string
// FmMatchRecord.day?: FmDay
```

Importar `TrainingBlock` de `depth/types.ts`. `enteredThrough` marca processamento e não concorre com o cursor. Interface transitória — rodando, velocidade, foco, rascunho, origem do salto, filtros e animação ficam fora do save. Confronto, live, resultado e escalação inválida são travas derivadas, sem cópia na fila. Eventos ligados a entidades persistem apenas a referência e o controle de apresentação. A verdade de uma resposta continua no módulo de origem.

### 3.2 Contratos puros e ordem de execução

Expor pelo módulo `F` os novos `getDayContext(s)`, `getAdvanceStops(s)`, `stepCareerDay(s)`, `resolveDecision(s,id,choice)` e `delegateCurrentFixture(s,fixtureKey)`. `fmWeek(s)` continua como adaptador da apresentação, usando o mesmo contexto. O motor devolve códigos, IDs e parâmetros. O shell resolve texto e rota. Os seletores não alteram estado nem consomem sorteios.

| Operação | Pré-condição e retorno |
|---|---|
| `getDayContext` | Usa `absWeek`, `day`, rival, torneio, resultado e live para distinguir preparação, dia de jogo, pós-jogo, folga e pausa. Após jogar, usar o torneio e adversário do registro daquela semana, mesmo após queda de VRS. `fixtureKey` combina temporada, semana, ID do evento e rival. |
| `getAdvanceStops` | Lê contexto e referências ainda acionáveis, ordena conforme §4 e retorna a fila do dia. A primeira entrada alimenta simultaneamente botão, faixa e interrupção. |
| `stepCareerDay` | Recebe o estado mais recente. Retorna `{ state, moved, stop?, notes[] }`. Avança zero ou um dia. Em trava prévia retorna o mesmo save. Jamais cria live, delega, responde ou pula dia por conta própria. |
| `resolveDecision` | Revalida ID, estado, origem, prazo, elegibilidade e escolha. Devolve `{ state, resultCode }`, com referência idêntica se repetida. A prévia usa a mesma transformação pura sobre cópia lógica, sem gravar. |
| `delegateCurrentFixture` | Exige confirmação, chave ainda válida, dia de jogo, cinco titulares, sem trava anterior ao jogo, sem live ou resultado. Chama `simulateUserMatch` internamente uma vez e fica no mesmo sábado. |

**Uma transição de dia**

1. Sincronizar respostas feitas por outra tela, dispensas, referências inválidas e mudanças de moral ao concluir cada comando do Manager. Antes de avançar, consultar novamente a fila. Se algo exige ação, devolver a parada sem mover o cursor. Não usar `read` como condição de resolução.
2. Ao encerrar um dia útil, consumir apenas o bloco devido, se habilitado. Registrar efeitos, reconciliar fatos criados pelo bloco e verificar novamente as travas **ainda nesse dia**. Se parar, o bloco consumido fica marcado. Ao retomar, não repetir seus efeitos.
3. De segunda a sábado, incrementar `day` uma vez. No sábado com confronto pendente, o passo 1 já impede a saída. No domingo, testar de novo se houve liquidação ou se a semana está livre. Só então rodar o fechamento semanal abaixo. Se a semana não mudou exatamente em +1 absoluto, interromper com erro recuperável.
4. Na entrada do novo dia, instalar o cursor e executar `enterDay` uma vez se `enteredThrough < absDay`. Reconciliar fontes nativas, vencimentos e adiamentos, atualizar a competição, avaliar gatilhos objetivos e por último o sorteio opcional. Gravar o selo e o lote de eventos juntos. Um fato criado por resposta posterior no mesmo dia passa pela reconciliação, sem refazer o sorteio.
5. Calcular a nova fila, publicar uma única versão do save, aguardar a confirmação de persistência e só depois navegar ou armar o próximo passo. A parada tem precedência sobre limite de dias, suspensão e animação. Se um comando gerar zero progresso e nenhuma parada, cancelar o ciclo e oferecer “Voltar à Visão Geral”.

**Fechamento semanal único.** Em `fmCareer.ts` extrair a cauda de `advanceCareerWeek`, de `simulateRivalMatches` até `openDepthWeek`, para `closeSettledWeek` interna. Preservar a ordem da base, o par `ended` da semana anterior, o fechamento `(absWeek(next) - 1) % 4 === 0`, a aposentadoria e a preparação após a mudança de ano. O calendário diário só chama essa cauda no domingo liquidado ou livre, sem passar pelo trecho que delega. Instalar segunda e zerar controle semanal antes de abrir os eventos do novo período. Não carimbar notícias da semana nova como domingo anterior.

Manter `advanceCareerWeek` como operação em lote para compatibilidade e testes antigos, com a mesma política explícita de assistência que tem hoje. Compartilhar a cauda e as proteções de treino. Ao usá-la, posicionar o diário na segunda nova e reconciliar registros sem escolher respostas de eventos. Nenhum botão, hotkey ou link de produção chama essa operação. Manter os contratos públicos antigos de `startFmCareerMatch` e `finishFmCareerMatch` para os testes que iniciam diretamente uma semana. Na gestão, só o novo comando validado de pré-jogo pode chamar o primeiro.

**Jogo ao vivo.** Não mexer na cena. Na entrada, validar `fixtureKey` e mapa novamente e navegar apenas se `next.liveMatch` existir. No retorno, `finishFmCareerMatch` permanece a única liquidação ao vivo. Integrar resultado à competição e ao diário em ambos os caminhos de `spreadFmMatch`. No ramo Manager de `Game.finish`, registrar perfil só quando o ID passou de live a registro novo, com proteção contra callback repetido. Assistência conserva a política atual, sem inventar estatística de perfil 3D. Ao sair sem terminar, o ID continua bloqueando o calendário. Voltar ao hub mostra o placar e a carta ligada a `pressId`. Nenhum dos dois caminhos sai do sábado automaticamente.

### 3.3 Agenda, descanso e scrims

- Reusar o `runBlock` atual, inclusive tópicos aleatórios por índice, `creditIndividualTraining`, custos e `canScrimAgainst`. Separar execução individual e resumo de `runWeeklySchedule`. Antes de um bloco, fixar mapa e alvo efetivamente usados. Bit `1 << day` em `doneMask` identifica consumo na semana. Guardar os blocos aplicados em ordem, sem reler a programação editável para gerar o resumo.
- A agenda automática começa inativa como hoje. No sábado e no domingo, editar blocos prepara a próxima segunda, sem executar sessões retroativas. Ligá-la no meio da semana afeta só dias úteis ainda abertos. Dias passados ficam em modo de consulta. A sessão manual única continua disponível até o pré-jogo se a semana estiver livre de blocos, inclusive em semana de pausa até o domingo. Se já houve bloco, bloquear sessão única e troca para manual até a próxima segunda. Permitir pôr descanso nos dias restantes. `setWeeklyTraining` continua imediato uma vez, se ainda não houve bloco. Confirmá-lo cancela a agenda daquela semana. Manter a configuração para a próxima.
- Na gestão diária, substituir “Executar semana” por “Usar agenda” e mostrar o próximo bloco. O botão de treino manual da Tática e os comandos do motor consultam a mesma trava. Em lote, `runWeeklySchedule` continua disponível e respeita consumo parcial. Se `lastRunAbsWeek` ou `lastTrainedAbsWeek` já for o atual em save legado, nenhum bloco adicional.
- Na sexta após o bloco final, concluir uma vez o resumo existente (foco, mapas distintos, evolução de winrate, notícia e dois carimbos). O jogo de sábado já recebe a preparação. Um bloco com oponente que deixou de ser válido oferece troca ou treino interno explícito. Nunca lançar scrim no histórico oficial.
- Se o time está sem jogo, os dias úteis e a rotina de treino continuam. Bootcamp europeu, recuperação semanal, viagem, adaptação, promessas, folha, empréstimos, VRS dos rivais e nova pauta do portal mantêm frequência semanal ou mensal original.

### 3.4 Hidratação e persistência

Manter `FM_SAVE_KEY = "rtm-v3-manager"`, `readSave`, `writeSave` e a validação existente em `loadFmCareer` (40 clubes, clube do usuário, veto, histórico). Em `living.ts/migrateFmCareer` aplicar `hydrateDiary` nos **dois** retornos após `hydrateDepth`, inclusive o curto quando os módulos vivos já existem. Em criação, distinção explícita entre carreira nova e legado. Inicializar a nova segunda após `sendWelcomeInbox` e abrir o dia uma vez. Sem mutações ou aleatoriedade no render.

| Save encontrado | Regra de entrada |
|---|---|
| Novo | Segunda da S1, abertura processada, sem interrupção obrigatória por boas-vindas. Não reordenar nem recriar as seis cartas. |
| Antigo antes do jogo, sem torneio ou em pausa | Segunda da semana salva. Tratar abertura como consumida, indexar só pendências atuais válidas, sem sortear fatos retroativos. Preservar adversário, mapa, demo, veto, treino, IDs e finanças. |
| Antigo com live em andamento ou encerrada sem liquidação | Sábado e prioridade absoluta para o mesmo ID. Preservar checkpoint e preview de sede. Não reexecutar treino para a partida já aberta. |
| Antigo com `lastMatchAbsWeek` atual | Domingo de balanço com resultado existente. Se agenda automática válida ainda não rodou, preservar o lote legado devido uma vez no fechamento, depois do jogo como no save anterior. Usar flag opcional `legacyBatchDue` no diário. Sem histórico compatível, mostrar “Resultado indisponível”, sem repetir o jogo. |
| Parcial ou inconsistente | Validar inteiros, limites, IDs e relações. Dia inválido usa as regras acima. Se o cursor legado não concordar com o selo, preservar o dia válido, reindexar fontes e marcar abertura consumida. Live prevalece. Registro inequívoco desta semana sem carimbo restaura o carimbo. Domingo com jogo esquecido abre pré-jogo em atraso no dia corrente. |
| Completo e válido | Migração idempotente, preservar referência se nada mudou. Reabrir parado. Não guardar timers nem retomar processamento em segundo plano. Versão futura desconhecida não deve ser sobrescrita silenciosamente. |

Para uma semana antiga com partida já aberta, marcar os treinos anteriores como indisponíveis e preservar o mesmo `legacyBatchDue` se aplicável. `hydrateDiary` não chama `prepareWeek`, `advanceCareerWeek`, `reachMajorStage` nem `createFmCareer`. Usar `lastMorale` inicial dos atletas que pertencem ao clube. IDs sem fonte passam a `VOID` com aviso no registro. Preservar histórico e a campanha antiga em modo resumido (§7).

**Uma escrita por transição confirmada.** Substituir o efeito cego de `f` por um único coordenador na raiz, com revisão crescente da sessão e confirmação para o controlador. Usar o mesmo caminho para ações de portal e checkpoint. Sem gravar dentro de updater React. Se `saveFmCareer` retornar `false`, parar imediatamente, manter o estado novo em memória, informar “Quarta ainda não foi salva” e oferecer **Tentar salvar** sobre a mesma revisão, sem repetir o passo. Depois de salvar, exibir eventual parada antes de permitir avanço. Permitir continuar só nesta sessão com aviso persistente se o usuário assim escolher. Cancelar timers obsoletos ao trocar save, inclusive pelo mesmo clube. Em alteração externa da chave, suspender antes da próxima escrita e oferecer recarga.

Limitar o diário a 40 notas e 32 decisões fechadas recentes, além das abertas. Eliminar cooldowns vencidos e referências de atletas que saíram. Manter ID de origem ou marca de apresentação pelo período acionável. Proteger mensagens com oferta aberta ao podar os 50 itens de `pushInbox`. Se a origem já se perdeu, invalidar a parada sem recriar um negócio. Medir o tamanho serializado com cinco temporadas e histórico cheio.

## 4. Decisões

### 4.1 Quem interrompe

**Obrigatória** impede mudar de dia até a condição desaparecer. **Com prazo** interrompe na chegada, permite um adiamento explícito até o vencimento e volta obrigatória no prazo. **Pontual** para uma vez e aceita “Seguir sem responder”, com consequência explicada. **Informe** entra no registro, sem foco ou navegação automática. Ver uma notificação não equivale a aceitá-la.

Ordem crescente de prioridade. Dentro de cada nível ordenar por `dueDay`, `openedDay` e ID estável comparado por código, sem depender do idioma. Prazo ausente ordena por último. Só uma decisão explicitamente classificada como “Com prazo” sobe para P2. Uma entrevista ou vazamento com expiração própria continua pontual. Adiamentos dormem até `wakeDay`. Antes de ordenar, remover referências inválidas, já respondidas ou expiradas. A mesma origem não cria dois itens. `pressId` é a identidade de coletiva tanto na caixa quanto em Diretoria.

| P | Quando parar | Destino e foco | O que libera |
|---|---|---|---|
| 0 | Qualquer `liveMatch`, mesmo encerrada | `#carreira/partida` com o checkpoint | Retomar ou ver resultado e concluir. Não permitir edição que altere o jogo aberto, nem delegação. |
| 1 | Confronto devido com número de titulares diferente de cinco ou IDs repetidos | `#carreira/elenco`, bloco Titulares | Corrigir e revalidar no motor. Oferecer “Completar quinteto” com prévia do banco e da base usando `ensureFiveStarters` para faltas. Excesso exige retirar o excedente, sem depender do toggle que só troca pares. |
| 2 | Qualquer decisão com prazo vencendo hoje, inclusive proposta adiada, contrato no último domingo antes da baixa ou leilão na última semana | Tela específica abaixo, prazo visível | Resolver ou declarar a alternativa de deixar vencer. Jogo e fechamento aguardam. Nunca autoaceitar nem ultrapassar uma data em silêncio. |
| 3 | Nova oferta de compra elegível | `#carreira/inbox/<messageId>`, abrir carta e termos | Aceitar, recusar ou adiar até o último dia. Negócio inválido vira `VOID` e explica a retirada. |
| 3 | Moral crítica ou promessa quebrada | `#carreira/vestiario/<playerId>`, selecionar atleta e abrir conversa | Conversar, assumir promessa válida ou encerrar sem compromisso. Obrigatória para quebra ou moral abaixo de 35, pontual nas demais quedas. |
| 4 | Definição do RMR ou fase do Major na abertura da semana | `#carreira/torneio/<competitionId>`, destacar confronto e consequência | “Confirmar preparação” reconhece a definição. “Preparar veto” reconhece e abre Tática. Obrigatória uma vez por fase disputada. |
| 4 | Scrim decisiva ou carga crítica antes do bloco | `#carreira/staff/<0..4>`, linha do dia expandida | Confirmar plano, mudar adversário válido, substituir por descanso ou treino interno. Obrigatória antes de executar o bloco. |
| 4 | Renovação no último fechamento ou guerra de lances | `#carreira/elenco/<playerId>` na renovação ou `#carreira/mercado/<warId>` na disputa | Renovar de fato ou aceitar saída ao fim do contrato. Em leilão, `respondBiddingWar` ou manter lance até o fechamento, explicando o risco. |
| 5 | Sábado com evento e rival, sem resultado | `#carreira/pre-jogo/<fixtureKey>`, título com escudos e mapa | Jogar ou delegar explicitamente. Obrigatória. Retornar de Tática sem jogo mantém esta parada. |
| 6 | Vazamento tenso novo, bastidor selecionado, entrevista relevante | `#carreira/sala/<commsId>`, `#carreira/hltv/celular/<dmId>` ou `#carreira/hltv/entrevistas/<interviewId>` | `answerLeakedComms`, `answerFmPhone` ou `answerFmInterview`. Pontual. Dispensa só silencia o salto. A fonte conserva prazo e efeitos de expiração. |
| 6 | Ultimato recém-aberto, teste concluído ou coletiva importante selecionada | `#carreira/diretoria/ultimato`, `#carreira/mercado/<trialId>`, `#carreira/inbox/<messageId>` | Ler e reconhecer meta, `resolvePlayerTrial` ou responder pela carta. Pontual. Reconhecer ultimato não desbloqueia o mercado. |
| — | Informes, scout, resultado de outro clube, rumor sem ação, carta comum, boas-vindas, entrevista de apresentação, áudio de liderança inicial | Histórico do ticker, inbox ou fonte, por escolha | Nunca travam. O contador reflete cada canal. Não obrigar a zerar a caixa. |

Não elevar toda a pauta semanal a urgência. Na segunda de uma semana de fechamento (`absWeek(s) % 4 === 0`), avisar sobre cada contrato próprio com um mês restante. Só interromper no domingo dessa semana se o contrato ainda tiver um mês e o jogador não estiver emprestado. Leilão aberto avisa no começo da última semana e interrompe só no domingo de `deadlineAbsWeek`. Conferir status antes de cada aviso. Carta “Meu contrato” com resposta “Vamos sentar” não efetiva renovação. Usar `negotiateContractRenewal` ou `submitContractOffer` e conferir o novo prazo.

**Colisões.** Se na sexta há oferta adiada vencendo e scrim, primeiro a oferta. Ao vender, revalidar atleta do treino e a escalação. Exibir “A seguir · confirmar scrim” sem sair sozinho da resposta. Segundo clique leva ao treino ainda na sexta. No sábado o pré-jogo precede assuntos pontuais. Uma coletiva pós-jogo não é outra partida. A faixa pode oferecê-la diretamente, e o próximo Avançar encaminha apenas as selecionadas. Se já respondida, o relógio segue.

### 4.2 Geração determinística e cadência

Reaproveitar `shared.ts/rngFor`, que deriva a sequência de clube, semana absoluta e tópico via `makeRng(hashSeed(...))`. A versão inicial aceita a mesma sequência para dois saves idênticos do mesmo clube. Isso facilita reproduzir bugs. Nenhum `Math.random`, `Date.now`, idioma, contador de render ou índice da lista participa da geração.

- Canal independente por operação, por exemplo `rngFor(s, "diary:v1:d2:sale:gate")`, `...:sale:player:<id>`, `...:sale:price:<id>` e `...:story:gate`. Ordenar candidatos por ID antes do sorteio. `nextSerial` continua fornecendo IDs das fontes nativas, sem entrar no sorteio diário. Decisão identificada por versão, clube, semana absoluta, dia, tipo e origem. Para entidades existentes, chave única adicional `tipo + sourceId` durante toda sua validade. Inserir por chave e persistir antes de redirecionar.
- Primeiro processar eventos indispensáveis de calendário e domínio. Para novidades vindas de `advanceFmWorld`, `openDepthWeek`, partida ou ação manual, comparar os IDs e estados antes/depois. Não chamar produtores semanais de novo. Acumular no máximo **uma interrupção narrativa opcional por semana**, entre terça e sexta ou no pós-jogo. Uma por dia, com dois dias completos de intervalo desde a última narrativa. Prazos e travas reais não sofrem corte. Os demais fatos permanecem acessíveis como informes.
- Terça a quinta, com nenhuma oferta ativa e intervalo de 21 dias desde a última, testar `u < 0,10` por dia elegível. Multiplicador 1,5 se houver reserva com rating de carreira ≥ 1,10 ou destaque elegível com três vitórias recentes. Não sortear no dia de uma trava esportiva ou se já há uma novidade narrativa naquele dia. Limite de uma proposta por semana e 42 dias para o mesmo atleta. Se não há comprador, nada acontece.
- Para bastidor, trabalhar sobre fontes reais ainda acionáveis da semana. Vazamento `TENSAO` novo ocupa primeiro a vaga narrativa. Senão, numa terça a sexta livre com `u < 0,22`, priorizar mensagem de agente com `replies.length > 0 && !answeredId` sob pressão do telefone acima de 60, depois entrevista `ABERTA` fora de apresentação, depois carta de jogador pedindo espaço. Sem candidato, silêncio. No pós-jogo de clássico, Major ou terceira derrota seguida, a coletiva vinculada tem preferência sobre entrevista da mesma partida. Um `pressId` já respondido nunca volta. Não repetir o mesmo tema opcional durante 14 dias.
- Moral é verificada inclusive após jogo, troca, resposta e virada. Comparar `lastMorale[id]` com o valor atual. Acionar ao cruzar de ≥45 para <45, cair ≥12 de uma vez terminando abaixo de 55, ou receber promessa recém-`QUEBRADA`. Um caso por atleta, juntar causas relacionadas. Priorizar quebras e menor moral. Intervalo de 14 dias por atleta, salvo nova quebra ou primeira queda abaixo de 35. Reabilitar o limiar após voltar a ≥50. Guardar o rearme por atleta em `moraleArmed`. Ao abrir o caso, desarmar o limiar de 45 até a recuperação. Atleta que saiu encerra o caso.
- Treino decisivo exige agenda ativa, bloco ainda livre e pelo menos uma condição. Scrim contra time top 10 em mapa do confronto de RMR/Major, adversário da scrim que virou rival oficial ou bloco com fadiga positiva e média dos titulares >65. No máximo um aviso de carga por semana. Se o bloco já foi confirmado, a resposta não o executa. A saída do dia o executa uma vez. Uma mudança material posterior remove a confirmação se o plano ficou inválido.
- Definição de competição é disparada por `prepareWeek` depois de conhecida a fase e o adversário. Vaga garantida, convite pelo VRS ou fase conquistada têm textos diferentes. A regra vigente é inscrição automática. O treinador confirma a preparação e pode consultar o regulamento. Não oferecer “Recusar convite” sem uma regra de desistência. Em LAN comum a definição é informativa.

Parâmetros acima são hipóteses de balanceamento. Medir, em 100 temporadas com clubes e escolhas variados, média de paradas entre jogos, semanas sem ocorrência, proporção de propostas válidas e vezes em que uma tela abre sem ação viável. Alvo inicial de 0–2 interrupções extras na maioria das semanas comuns e zero becos sem saída. Ajustar primeiro os sorteios opcionais.

### 4.3 Uma oferta que pode mudar o quinteto

**Exemplo controlado.** “A Aurora oferece US$ 310 mil por trovz. Responda até sexta.” Mostrar escudo do comprador, retrato com a camisa atual, titularidade, função, rating, moral, meses restantes e efeito líquido no caixa. “Se sair, YEKINDAR fica sem reserva de entrada.” O total do clube passa de US$ 4,35 mi para US$ 4,66 mi neste cenário. Mensagens de impacto são calculadas comparando os estados.

1. Em `depth/deals.ts` criar uma seleção diária sobre jogadores próprios, com contrato ativo, sem empréstimo, fora de live e com ao menos cinco profissionais restantes. Peso de seleção = 1 + 2 se reserva + 1 se venceu pelo menos três das últimas cinco. Escolher pela menor chave `-ln(max(u, 1e-9)) / peso` com um sorteio independente por jogador e desempate por ID. Se ninguém puder comprar, tentar o próximo candidato na mesma ordem. Base `buyoutK` positiva, arredondar a mil dólares `buyoutK × (0,90 + 0,25 × u)`. Se houver cláusula de saída positiva, exigir preço abaixo dela ou pular candidato. Evitar o próximo adversário. Reutilizar restrições de `interestedClubs` (saldo, vaga e força compatível) e respeitar `isMarketFrozen`. Data final = menor entre abertura + 2 e sexta corrente.
2. Criar em uma transação uma `FmDecision` com `ref.kind === "SALE"` e uma carta de `OLHEIRO` com `link: "MERCADO"`, `playerId`, `decisionId` e termos imutáveis. Oferecer **Analisar venda**, **Recusar** e **Responder em {dia do prazo}** se ainda possível, com a preposição localizada (“Responder na sexta” neste exemplo). O leitor abre a análise já na interrupção. Incluir ações específicas no filtro PENDENTES mesmo com `choices: []`. O estado de negócio vem da decisão. Impedir que `answerInboxMessage` comum liquide uma venda.
3. **Confirmar venda** abre uma confirmação com atleta, comprador, valor e reposição. Foco inicial em Cancelar. Para titular, mostrar antes o reserva que `ensureFiveStarters` promoveria. Revalidar posse, preço, prazo, disponibilidade, saldo das duas partes, espaço do comprador, bloqueio da diretoria e live. Se a venda perdeu validade, encerrar como retirada e mostrar o motivo. Sem substituto real, não criar jovem para viabilizar venda voluntária.
4. Reaproveitar `moveToRival` em comando protegido. Uma transferência, um débito, um crédito `book(..., "TRANSFERENCIA")` e `syncFinances`. Limpar cláusulas, cancelar promessas do atleta que saiu, reconciliar treino individual e a seleção tática. Preservar histórico de resultados. Política proposta de química −2 pela saída de titular, zero por reserva. Marcar a carta lida, respondida e com resumo. Manter registro da saída separado de compras, pois `living.ts/publishTransfers` anuncia as negociações aceitas como chegadas. Se houver manchete, identificar corretamente o comprador.
5. Recusar mantém posse e caixa. Adiar mantém a carta pendente e apenas muda `wakeDay`. No vencimento, “Deixar vencer” encerra sem venda. `checkReleaseClauses` continua sendo saída compulsória independente. Uma multa paga ou troca anterior torna a oferta inválida. Repetir a confirmação não altera nada. Ao criar a carta, capturar o ID devolvido pela inserção, nunca prever o valor de `nextSerial` a partir do tamanho da lista.

### 4.4 Consequências visíveis

| Situação | Alternativas e efeito verificável |
|---|---|
| Titular cai de 47 para 42 após derrota | A ficha no Vestiário mostra a queda e sua origem conhecida. “Conversar em particular” dá +3 de moral individual uma vez. “Prometer titularidade” chama `makePlayerPromise(...,"TITULAR_FIXO")` e exibe prazo e progresso reais. “Manter decisão” não altera valores. Se a promessa for inválida, explicar por quê e manter alternativa neutra. |
| Promessa quebrada por um líder | Exibir a repercussão já aplicada por `evaluatePromisesWeekly`, sem nova penalidade. Relacionar o informe do jogador ao caso. A conversa pode recuperar parte da moral individual, sem apagar o histórico do compromisso. |
| Scrim antes do Major com quinteto cansado | Comparar efeito do bloco atual com `TRAINING_BLOCKS.DESCANSO`. “Poupar titulares” troca o bloco por descanso. Na passagem, mostrar fadiga antes/depois e o relatório da scrim somente se ocorreu. |
| Áudio tenso vazado | Abrir o trecho e as próprias escolhas com os impactos do motor. Ao dispensar, mostrar o prazo e o risco de perder química se expirar. `expireComms` permanece responsável pela penalidade. |

Registrar no rodapé da decisão o que realmente mudou, levando em conta limites de 0–100. Um informe sem escolha pode levar ao assunto relacionado. O assunto do e-mail, o texto traduzido e a posição em uma lista nunca servem de chave de negócio.

**Ciclo de vida.** Uma decisão nasce `OPEN`. Ao adiar, persistir `DEFERRED` e `wakeDay`, retomando `OPEN` no dia combinado. Resposta antecipada a partir de qualquer tela encerra até uma decisão adiada. Ao resolver ou dispensar um aviso pontual, usar `RESOLVED` com o código da escolha ou `DISMISSED` em `outcome`. A dispensa não responde pela fonte. Se o prazo nativo passou, usar `EXPIRED`. Se a fonte perdeu validade, usar `VOID`. Nenhum estado terminal bloqueia ou sorteia uma substituição no mesmo dia. Um compromisso duradouro, como renovar o contrato ou conseguir vitórias no ultimato, continua existindo em seu próprio módulo.

## 5. Interação

### 5.1 O botão que conduz a carreira

Substituir `useWeekCommand` por `useAdvanceController` no shell. A ação é derivada do save confirmado e da rota. O treinador sempre consegue ler o motivo de uma mudança de verbo.

| Estado | Botão / sublinha | Entrada e saída |
|---|---|---|
| Livre | **Avançar** / Até a próxima decisão | Validar dia atual antes do primeiro passo. Clique ou Espaço inicia sequência até parada, pausa solicitada ou sete transições. |
| Rodando | **Pausar** / Qua · S08 | O mesmo botão fica no mesmo lugar. Clique, Espaço ou Esc para no último dia confirmado. Uma gravação em curso termina antes da pausa. |
| Pausa manual ou limite | **Avançar** / Retomar de quinta | Preservar posição e últimas notas. Mostrar “7 dias passados” no limite. Novo toque inicia outro ciclo. Sem espera artificial para chegar ao próximo mês. |
| Pendência em outra página | **Resolver** / Oferta por trovz | Abrir o item prioritário, sem consumir dia. A faixa anuncia “Avanço pausado · 1 de 2”. Mostrar em texto qual decisão impede Avançar. |
| No item pendente | **Ver decisão** / Tempo parado | Focar o título e revelar as escolhas se ocultas. Sem recarregar, aceitar, recusar ou saltar. A escolha explícita ou a dispensa válida destrava. |
| Dia de jogo | **Pré-jogo** / FURIA × MGLZ | O avanço já abre o pré-jogo. Se o treinador sair, o comando retorna ao mesmo confronto. |
| Dentro do pré-jogo | **Jogar** / Nuke · 3D | Botão explícito abre o 3D. Secundários “Concluir veto” e “Delegar ao assistente”. Espaço global só leva ao bloco de preparação. |
| Live | **Retomar** ou **Ver resultado** / mapa | Reabrir `#carreira/partida`. Nenhum timer na arena. |
| Resposta concluída | **Avançar** ou **Resolver** / próxima razão | Manter página e resumo de impacto. Se houver outra parada aplicável, o próximo toque a abre sem avançar. Caso contrário, voltar a contar dias só sob comando. |
| Falha de gravação | **Tentar salvar** / Progresso local | Regravar a revisão pendente antes de retomar a navegação. Erro de domínio mantém saída para o item corrigível. |

**Feedback de passagem.** Enquanto roda, trocar a linha central da barra por uma régua Seg–Dom de sete posições. Dia passado recebe um pequeno traço, dia atual recebe sublinhado e nome em peso 700, jogo recebe a tag do rival. No hub, a faixa “Hoje” vira registro de duas linhas. Nas demais páginas, usar o mesmo registro numa região temporária abaixo da barra que reserva altura no fluxo. Exibir um dia a cada 420 ms no mínimo, aguardando a gravação. Uma nota relevante fica por pelo menos 800 ms. Preferir uma troca de texto com 120 ms de opacidade, sem letreiro correndo. “Ter · Scrim interna concluída”, “Qua · A Aurora fez uma proposta”. Não usar frases de atividade quando nada ocorreu.

No celular, dia corrente no centro do topo, uma linha de nota abaixo e botão sempre acessível. Na interrupção, fixar “Qua · Avanço interrompido” acima do assunto e recolher o histórico em “Últimos dias”. A pessoa pode rever os dias mesmo sem animação. Com `prefers-reduced-motion`, trocar texto sem deslocamento e manter pausa. `role="status"` anuncia início, mudança de semana e resumo final, nunca sete interrupções do leitor de tela.

**Controle de concorrência.** Um `setTimeout` após cada confirmação, sem `setInterval` ou simulação antecipada. Token da execução + revisão esperada + chave do save da sessão, trava síncrona no primeiro evento e descarte de callback obsoleto. Coalescer duplo clique do mesmo gesto, sem transformar o segundo em ação na tela de chegada. Se mudar rota manualmente, perder visibilidade, abrir modal, desmontar shell ou iniciar outra edição, cancelar antes do próximo passo. Nenhuma compensação de dias por tempo de aba inativa. Preservar rascunhos da prancheta ao redirecionar ou oferecer salvar/descartar antes de sair. Cancelar mantém o tempo parado.

**Teclado.** Esc fecha primeiro o diálogo mais interno, depois cancela avanço. Capturar `keydown` de Espaço só na gestão ativa, sem modificadores, composição, repetição ou evento já tratado. Excluir inputs, áreas editáveis, selects, links, botões, summary, widgets de teclado, controle de radar, drawer e modal. Em um botão focado, respeitar ativação nativa única. `preventDefault` só ao consumir o atalho. Exigir soltar a tecla antes de outro disparo. Nunca mapear Espaço global para assinar, vender, treinar, simular ou jogar. Foco ao interromper vai ao título, jamais sobre uma ação irreversível.

### 5.2 Navegação até a decisão

Estender a leitura do hash apenas para o Manager. Separar segmentos antes de decodificar, usar `encodeURIComponent` por ID e decodificação segura uma vez (remover a segunda em `RosterScreen` se centralizada). Admitir um quarto segmento em `#carreira/hltv/<seção>/<id>`. `tab` e `sub` atuais permanecem válidos inclusive em `#hltv/...` global. Aceitar somente páginas, seções, IDs e intervalos que existam. Não traduzir hashes. ID inexistente ou percent-encoding inválido volta à lista correspondente com aviso e sem escolher outro item para resolver.

- `#carreira/torneio/<competitionId>` e `#carreira/resultado/<matchId>` são páginas internas de Calendário. `#carreira/pre-jogo/<fixtureKey>` tem Visão Geral como pai na barra lateral. Tratar as três no dispatch antes de `pageOf` cair no hub. Não adicionar três linhas de menu. `#carreira/calendario/<semana>` continua consultivo. `#carreira/partida` sem live volta ao hub antes de decidir a visibilidade do cabeçalho global.
- Usar uma entrada de histórico para o primeiro salto. Guardar origem, item e rolagem da `.fm-work` em `history.state` ou memória da sessão. Para correções de alias e saltos subsequentes da mesma sequência usar `replaceState` com atualização explícita de `route`, pois não emite `hashchange`. Voltar não aciona o relógio nem responde. Ao recarregar, derivar seleção do hash. Se o hash já é o mesmo, incrementar uma solicitação de foco local. Na troca pelo mesmo hash, não remontar a seleção nem perder um rascunho.
- Depois de montar a página, fechar drawer, abrir painel ou aba de destino, incluir o alvo mesmo fora do filtro ou do recorte inicial, rolar no contêiner correto e focar o título com `tabIndex=-1`. Filete de 3 px, `--selected` e texto “Requer decisão”. O destaque persiste até resolução ou saída. Sem pulsação. Suprimir o reset de scroll de `FmShell` depois desse foco. Ao voltar, restaurar o controle de origem se ainda existir.
- Reagir a mudanças de `sub` sem depender de `useState(initial...)`. Aplicar a ID da mensagem em `FmInboxScreen`, semana em `FmCalendarScreen`, mapa e painel em `FmTacticsScreen`, atleta em `LockerRoomPanel`, bloco em `StaffSchedulePanel`, caso em `Deals`, vazamento em `Comms` e ID em `Interviews` e `PhonePanel`. Na caixa compacta abrir diretamente o leitor, suspender filtro incompatível e retornar à lista preservada. Em portal, levar o ID passando por `HltvPortalPanel`. No telefone fixar `picked` antes de marcar leitura para evitar salto à próxima não lida.
- O usuário pode abrir qualquer pendência da lista por conta própria. A fila sempre recalcula antes de liberar o tempo. Abrir uma pendência de prioridade inferior não concede permissão para jogar antes de resolver uma superior.

### 5.3 O sábado

O pré-jogo reaproveita o confronto hoje desenhado por `Context`. Mostrar torneio e implicação esportiva, arena real, adversário, mapa previsto ou confirmado, formato **do veto**, cinco titulares, cansaço e links para escalação, Tática, Demo e chave. Uma frase explica o custo de perder. Exemplo em Challengers, “Vitória leva a Legends. Derrota encerra sua campanha em Austin.”

Com veto parcial, tanto Jogar quanto Delegar oferecem **Concluir veto** em `#carreira/tatica/<mapId>` com painel `pool` selecionado, **Usar Nuke prevista** ou Cancelar. Delegação tem confirmação final “O assistente joga contra MGLZ agora. Você verá o resultado ainda no sábado.” Ao vivo, só navegar após ID válido. A estimativa do assistente e o palpite do público têm rótulos separados e somem sem dado. Acesso precoce ao hash abre a preparação consultiva, sem bypass do dia. Depois de liquidado, o mesmo link leva ao resultado.

## 6. Visão Geral

### 6.1 Linguagem da cabine

Seguir a organização de `design/manager-fm-redesign-spec.md` com as medidas efetivas de `styles/cabine.css` e o acabamento mais recente de `design/DESIGN-LOG.md` e `design/wave4-polish-spec.md`. A nova home assume o papel de início que o estudo dava à caixa. A referência FM orienta ritmo, leitura e decisão. A assinatura do RTM é a linha contínua do confronto até o próximo nó da chave, interrompida onde falta um resultado.

- Manter a moldura `.fm-shell` em `100dvh` com um único topo e rolagem de `.fm-work`. Preservar `--bg`, `--panel`, `--raised`, `--line`, `--text` e `--muted` nos dois modos. Botão principal `--cta / --on-cta`, escuro `#83BBFF / #08182A` e claro `#154EA7 / #FFF`. Foco de 2 px com afastamento 2. Cores de desempenho só em pequenos sinais com letra, número ou palavra.
- O shell redefine `--accent` em azul. Para manter a paleta por sede, passar `--fm-venue` e `--fm-venue-soft` da raiz a partir do tema selecionado, antes da redefinição. Reservar o matiz da sede ao filete de 3 px do nome da arena e à marca curta do dia de jogo. `--accent` conduz foco e caminho ativo. Cor do clube somente no cabeçalho e uniforme. Prévia de Rio não muda a Royal Arena nem o rival. Conservar Auto, as nove sedes e as preferências de perfil.
- Superfície contínua para torneio e caixa urgente, barra de escalação alinhada aos retratos, resultados em pauta aberta, HLTV como duas listas sob um único cabeçalho. Separar por espaço ou por linha de 1 px. Base de 4 px, raio máximo 6 em painéis e 4 nos controles, sem sombra em cada célula, gradientes genéricos, fileiras de cartões de indicadores, medalhas inventadas ou ícones de decoração.
- Barlow Condensed `--display` 800 para título 32/34, confronto 36/38, placar 24/26 e comando 20/20. Seções 700 22/26. Inter `--sans` 14/20 para nomes, 13/18 para células, 12/16 para tempo e sublinha, 11/14 para rótulos curtos. Algarismos tabulares, tags preservadas e nicks sem conversão em maiúsculas. `PlayerJerseyPortrait` com `playerId`, `nick`, `displayClubId` e `clubs={s.clubs}`. Reservar o recorte desde o primeiro frame. `AcademyPortraitSvg` cobre ausência ou falha da foto. `Logo` usa os clubes do save, inclusive org própria. Mostrar tag se o escudo falhar.

### 6.2 Geometria nas três janelas

Medidas em px CSS, zoom 100%, áreas seguras iguais a zero. Coordenadas nominalmente sem barra de rolagem clássica. Usar `minmax(0,…)` e proporções sobre a largura útil real de `.fm-work`. Alturas abaixo são referências mínimas para pt-BR. Permitir crescimento no fluxo por fonte ampliada e tradução.

| Região | 1440 × 900 | 1280 × 800 | 390 × 844 |
|---|---|---|---|
| Estrutura | Lateral 232, topo 52, margem 24. x=256…1416, 1160 úteis | Lateral 232, topo 52, margem 24. x=256…1256, 1000 úteis | Drawer, topo 48, margem 12. x=12…378, 366 úteis |
| Comando fixo | x=1256, 184 × 52 | x=1096, 184 × 52 | x=238, 152 × 48. Menu 44, dois espaços de 6, centro 182 |
| Título + forma do clube | y=52, h=60 | y=52, h=52 | y=48, h=48. Título 28/30 |
| Faixa Hoje | y=112, h=88 | y=104, h=80 | y=96, h=100. Até duas linhas e link de 44 |
| Colunas principais | x=256, 656 e x=928, 488. Vão 16 | x=256, 548 e x=820, 436. Vão 16 | Uma coluna, intervalo 12 |
| Torneio + caixa prioritária | y=216, 216 + 128 | y=200, 192 + 116 | y=208, h=180 para torneio. y=388, h=88 para caixa |
| Quinteto | y=216, h=344 | y=200, h=308 | y=488, h=320 |
| Resultados e HLTV | y=576, h=292. Fim em 868 | y=524, h=256. Fim em 780 | Resultados y=820, HLTV a seguir, rolagem vertical |

Manter o menu lateral rolável entre clube e ferramentas, inclusive com a linha extra. Entre 768 e 1099 px o trilho existente tem 64 px e gaveta. Abaixo de 768 só gaveta. Decidir colunas pelo contêiner `fm-work`. A partir de 960 úteis, coluna direita `clamp(436px, 42.1%, 488px)` e esquerda absorve o restante. Entre 720 e 959, duas faixas empilhadas com quinteto largo e resultados/HLTV lado a lado se couberem. Abaixo de 720, sequência única. Abaixo de 340 úteis, mover forma do atleta à segunda linha, reduzir sublinha do botão e permitir mais altura. Em 390, a primeira dobra apresenta o quinto titular e o começo de Resultados. O topo é o único elemento fixo na home.

### 6.3 Wireframes de referência

**1440 × 900 · semana inicial, dados conferidos.** Colchetes indicam uma ação. As linhas do desenho representam alinhamento e respiro.

```text
+----------------------+--------------------------------------------------------------------------+
| RTM Manager          | Seg  T1 S01/26    BLAST Premier Copenhagen       [ AVANÇAR             > ] |
|                      |                                                  [ Próxima decisão        ] |
| FURIA                | Visão Geral                                               Forma  VVDVV    |
| VRS #4   HLTV #4     |--------------------------------------------------------------------------|
| US$ 4,35 mi          | HOJE   A estreia é sábado contra a MGLZ                   [Preparar Nuke] |
| Confiança 60/100     |        Uma sessão livre. Avançar para nas decisões e antes da partida.     |
|                      |                                                                          |
| > Visão Geral        | BLAST PREMIER COPENHAGEN    [Ver torneio]   | QUINTETO           [Elenco] |
|   Caixa de Entrada 6 | Royal Arena • Copenhague • sábado           | Jogador    Função Moral Forma  Rt |
|   Elenco             |       FURIA    x    MGLZ                     | FalleN      IGL    73   DDVDV 1,01 |
|   Tática & Map Pool  |         #4          #7                      | molodoy     AWP    85   VDDVV 1,18 |
|   Calendário         | Rodada da semana  ----  Nuke prevista       | YEKINDAR    ENTRY  79   DVVDV 1,11 |
|   HLTV & Torneios    |---------------------------------------------| KSCERATO    LURKER 85   DDVDV 1,23 |
|   Olheiros           | CAIXA   3 aguardam resposta          [Abrir] | yuurih      ANCHOR 90   DVDVD 1,16 |
|   Vestiário          | Conselho     Bem-vindo à cabine              | Moral 82     Química 62           |
|   Comissão e Agenda  | FalleN       Como vamos jogar?               |                                   |
|   Mercado            |                                                                          |
|   Sala de Demo       | ÚLTIMAS PARTIDAS              [Calendário]   | HLTV VIVO                         |
|   Diretoria          |                                             | Mundial · VRS    Rating · carreira|
|                      | A estreia é sábado.                         | 1 TS     2.040   m0NESY      1,33 |
|                      | [Estudar MGLZ]                              | 2 VIT    2.004   donk        1,32 |
|   Celular            |                                             | 3 MOUZ   1.968   ZywOo       1,31 |
|   Novo save          |                                             | 4 FURIA  1.932   NiKo        1,28 |
|   Sede  Tema  Som    |                                             | 5 FLC    1.896   sh1ro       1,28 |
+----------------------+--------------------------------------------------------------------------+
```

**1280 × 800 · quarta com interrupção, antes do salto para o leitor.** A tela estável da interrupção é a carta aberta em §10.

```text
| 232 lateral | Qua · T1 S01    BLAST Premier Copenhagen            [Resolver     ] |
|             | Visão Geral                                          Oferta por trovz|
|             | PAROU NA QUARTA   A Aurora quer contratar trovz        [Ver proposta]|
|             | US$ 310 mil       Responda até sexta                                 |
|             |----------------------------------------------------------------------|
|             | 548    FURIA x MGLZ      Sáb · Nuke     | 436    Quinteto              |
|             |        Rodada da semana   [Ver torneio] | Foto  Nick   Moral  Forma Rt |
|             |-----------------------------------------|       Função sob o nick      |
|             | Caixa   Aurora · Proposta por trovz      |       cinco linhas           |
|             |         Conselho · Bem-vindo à cabine   |       moral e química        |
|             |----------------------------------------------------------------------|
|             | Últimas partidas                        | HLTV Vivo                    |
|             | Placar e mapa quando houver jogo        | Mundial       Destaques      |
```

**390 × 844 · consulta em uma coluna**

```text
| Menu | FURIA  Seg · S01 | AVANÇAR  > |
| Visão Geral                    Forma |
| HOJE                                 |
| Sábado contra MGLZ                   |
| Uma sessão livre      [Preparar Nuke]|
|--------------------------------------|
| BLAST Premier Copenhagen   [Torneio] |
| Royal Arena    Sáb       Nuke prev.  |
|          FURIA    x    MGLZ          |
| Rodada da semana    [Estudar rival]  |
|--------------------------------------|
| Caixa   3 aguardam resposta  [Todas] |
| Conselho       Bem-vindo à cabine    |
|                                      |
| Quinteto                     [Elenco]|
| Jogador        Moral    Forma     Rt |
| Foto FalleN      73     DDVDV   1,01 |
|      IGL                             |
| Foto molodoy     85     VDDVV   1,18 |
| Foto YEKINDAR    79     DVVDV   1,11 |
| Foto KSCERATO    85     DDVDV   1,23 |
| Foto yuurih      90     DVDVD   1,16 |
| Últimas partidas                     |
| ...                                  |
| HLTV Vivo                            |
| Mundial           Rating · carreira  |
```

### 6.4 Quinteto e felicidade

**A pergunta da linha é quem precisa de mim antes do próximo mapa.** Usar `F.orderedStarters(s)`, na ordem IGL, AWP, ENTRY, LURKER e ANCHOR, com desempate por nick. Compartilhar o dicionário `ROLE` de `RosterScreen`, inclusive o rótulo Support para ANCHOR. As siglas de domínio nos wireframes servem para identificar os dados. A interface usa as traduções do elenco.

| Medida | Apresentação | Ação |
|---|---|---|
| Identidade | Retrato 36 × 40, nick 14/20 peso 700, função em texto neutro. Em 1280 e 390 a função fica abaixo do nick. | Nick abre `#carreira/elenco/<playerId>` com a ficha em primeiro plano. Ao fechar, retornar ao mesmo atleta da Visão Geral. |
| Felicidade | Título **Moral** com explicação “Como o jogador se sente no time”. Valor de `p.morale` arredondado, medidor de 48 × 4, nome acessível “FalleN, moral 73 de 100”. <45 baixa, 45–69 estável, ≥70 alta. Usar “Baixa” e sinal textual de queda quando houver causa registrada. | Abrir `#carreira/vestiario/<playerId>`. Mostrar último motivo conhecido, hierarquia e promessa com prazo. Se faltar causa, mostrar apenas o valor. |
| Forma | `p.form.slice(-5)` em `FormMark`, mais recente à direita, preencher ausências à esquerda com traço. Cinco marcas 16 × 16, vão 2. Sem série, manter travessão. | Na ficha mostrar descrição por extenso e, quando houver correspondência real, dados da partida. |
| Rating | `decimal(p.stats.rating, 2)`, alinhado à direita. Rotular “Rating de carreira”. O cálculo da temporada do portal tem outra amostra. Ausente vira “—”. | Ver evolução na ficha apenas se houver série registrada. Não inventar tendências para o valor inicial. |

Alturas de referência do conjunto em 1440 — 52 de cabeçalho e rótulos, cinco linhas de 50 e 42 de resumo. Em 1280 — 48 + 5 × 44 + 40. Em 390 — 52 + 5 × 46 + 38. Nos 366 úteis do celular reservar 8 px por borda, 136 para retrato + identidade, 62 para moral, 88 para forma, 46 para rating e três vãos de 6. Nicks longos podem aumentar a linha. Função e valor de moral permanecem legíveis quando faltar espaço. Na base, médias de moral e fadiga dos titulares e química do grupo. Uma vaga real ausente ocupa uma linha “Escalar titular”. Nunca contar reserva como titular.

### 6.5 Últimas partidas

Usar `s.matchHistory.slice(0,5)` diretamente, em ordem decrescente de registro. Cada linha mostra T/S ou dia conhecido, escudo, nome do adversário, **placar nosso–deles**, mapa por `mapName(m.mapId)`, `FormMark` com `m.result` e, se `!m.playedLive`, “Assistente”. No desktop, nome do torneio e variação assinada de VRS podem ficar na segunda linha. Em 390, escudo e adversário à esquerda, placar e letra à direita, mapa e competição abaixo. Tamanho mínimo de toque 44 px.

O link abre `#carreira/resultado/<matchId>` dentro de Calendário com o registro imutável, sede, prêmio, VRS e retorno ao torneio se arquivado. Aceitar temporada anterior. Usar `opponentName` gravado se o clube não for encontrado. Sem inventar dia nos registros antigos. Mostrar replay apenas com fonte reproduzível existente. Nenhum resultado de scrim ou de rodada resumida entra na lista.

O cabeçalho da Visão Geral mostra a forma recente do clube de `club.form.slice(-5)`, com mais recente à direita. Ela pode vir preenchida na criação mesmo com histórico vazio. Explicar “Inclui a forma anterior ao save”. No início mostrar a estreia e link para a demo do rival, sem criar cinco placares para preencher a composição. Fora de competição, mostrar “Ainda sem partidas nesta carreira” e o calendário.

### 6.6 HLTV Vivo

`FmOverviewScreen` recebe a mesma instância de `world = fmWorld(s,set)` do shell. Uma seção com cabeçalho editorial, dois rankings paralelos e uma linha de contexto do clube se estiver fora do top 5. O usuário deve poder comparar o topo mundial e o seu lugar sem trocar de aba.

- **Mundial · VRS** — `world.ranking.slice(0,5)`. Posição, `Logo` de 20 px, tag, pontos inteiros localizados e `move` com sinal e descrição acessível. Destacar `isUser` pelo peso, sem segundo fundo saturado. Abrir `#carreira/hltv/ranking`. Explicar “A HLTV desta carreira acompanha o VRS”. Na primeira semana, a seta é a referência inicial do portal.
- **Jogadores · Rating** — chamar `world.leaders("RATING")` uma vez e cortar `leaders.slice(0,5)`. Exibir posição, nick, escudo ou tag atual, `decimal(value,2)` e base no cabeçalho. `CARREIRA` = estimativa de carreira, `TEMPORADA` = mapas desta temporada, com `maps` no detalhe. Abrir `#carreira/hltv/lideres` em Rating. Não reduzir o limite da consulta para cinco. `getStatLeaders` exige pelo menos o limite de atletas com `max(2, ceil(0,4 × maior número de mapas))` para mudar de base. Consultar com outro limite pode divergir do portal.
- Em 390, duas listas de 177 px e vão de 12. Preservar rank, nick/tag e valor. Movimento e clube completo podem ir para o detalhe. Abaixo de 340 úteis, empilhar listas. Atualizar após jogo, troca, transferência, virada semanal e reset anual. Sem dados, “Classificação indisponível” com link. Não consultar `previewWorld`, feed externo ou o mundo Solo como substituto.
- Aferição em T1/S1 na FURIA — TS, VIT, MOUZ, FURIA e FLC. Jogadores m0NESY 1,33, donk 1,32, ZywOo 1,31, NiKo 1,28 e sh1ro 1,28. Preservar o desempate do motor.

### 6.7 Caixa prioritária e identidade visual

A faixa sob o torneio é a entrada curta das decisões. Mostrar duas linhas no desktop e uma no celular com remetente, verbo, alvo e prazo mais próximo. Primeiro as travas atuais, depois adiadas por vencimento, depois cartas comuns com escolhas. Uma tarefa de outro canal recebe o nome de origem e leva diretamente a ele. Não duplicar a coletiva de `depth.press` nem transformar uma notificação do telefone em e-mail. Se não houver decisões, mostrar a última informação útil ou “Nenhuma resposta necessária” com acesso à caixa.

Usar contadores distintos. **Não lidas** é `!read` das cartas. **Aguardam resposta** inclui escolhas ainda válidas e ofertas acionáveis. **Param o avanço** vem de `getAdvanceStops`. O contador da barra lateral continua exclusivamente de não lidas. A linha ativa no leitor usa filete de 3 px, assunto 26/30, corpo 15/23 com medida máxima 68ch e impactos juntos às respectivas ações. Em 1440, lista e leitor de 406/754 px. Em 1280, 350/650. No celular, a leitura substitui a lista e inclui “Voltar à lista”. Usar uma só área de rolagem do corpo da carta, ações em fluxo reservado acima da área segura. Em altura insuficiente, permitir rolar o painel inteiro para alcançar todas as escolhas.

**Teste de direção de arte.** Em escala de cinza ainda se deve reconhecer a ação pelo retângulo no topo, o clube pelos escudos e retratos, a urgência pelo verbo e prazo e o caminho pela espessura do traço e nomes dos nós. Quando o jogo termina, o placar ocupa o lugar do “×” e a consequência toma a linha da estimativa. A estrutura permanece estável. Não empilhar banner de boas-vindas, tutorial modal, cartões de caixa e cards de moral sobre o conteúdo.

## 7. Torneios

### 7.1 O contrato esportivo

Ao abrir a Visão Geral, o treinador precisa localizar **onde está, contra quem joga, o que muda se ganhar e quantas decisões faltam**. Usar `FmTournamentSummary` na home e `FmTournamentScreen` em `#carreira/torneio/<competitionId>`. Os dois leem o mesmo `getCompetitionView(s,id)`. Calendário, pré-jogo e `HltvPortalPanel/Tournaments` no mundo Manager abrem essa página. Conservar o retorno à semana/seção original.

**Recorte da home.** Nos 216 px do torneio em 1440, usar 44 para nome e link, 28 para sede e prazo, 80 para o duelo com escudos de 44 e 64 para o percurso. Em 1280 usar 40/24/72/56. Em 390 usar 40/24/64/52, com escudos de 32. Quando o clube disputa o Major, desenhar uma linha horizontal de três marcos, “Challengers — Legends — Título”. Abaixo do marco ativo, informar campanha e o que vale o mapa. Se a chave está em playoffs, substituir a linha por dois ramos curtos que convergem na final, com os classificados reais. No celular, limitar o recorte a fase atual, próxima e condição de passagem. O clique em “Ver torneio” centraliza o mesmo nó no detalhe. Quando só há rodada semanal, usar a faixa inferior para mapa, estimativa do assistente e link de preparação. Não usar um traçado de chave sem uma fase confirmada.

**Escolha de escopo — campanha resumida.** A carreira continua com um mapa oficial por semana. O mapa de Challengers decide a vaga e o de Legends decide o título. O torneio amplia a cobertura esportiva ao redor desses dois resultados. Rodadas calculadas para compor a classificação recebem o rótulo **Resumo da fase**. O único placar do jogador vem do registro ou do checkpoint. A chave explica antes da partida “Você comanda o mapa decisivo. As demais rodadas são resumidas.” Evitar prometer cinco partidas jogáveis de suíço ou até três séries 3D de playoffs na mesma semana. Isso exigiria mudar `lastMatchAbsWeek`, IDs, prêmios e economia.

| Situação | Resumo na home | Detalhe e ação |
|---|---|---|
| Liga, LAN, CUP ou qualificatório com um confronto conhecido | Nome, arena, sábado, tags, mapa, posição VRS identificada, “Rodada da semana” | Faixa com o duelo real, participantes elegíveis identificados como previsão, resultados do próprio evento e agenda. Só mostrar fase ou classificação confirmada. Não deduzir mata-mata pelo nome. |
| RMR | Região, rival e “Vitória garante vaga em Austin” | Linha RMR → Challengers → Legends → título. Se perder, indicar eventual entrada via VRS como condicional, nunca anunciar eliminação definitiva antes da seleção. |
| Challengers | “Suíço · 16 equipes · 8 vagas”, campanha V–D quando apurada, confronto e condição de avanço | Matriz por campanha, caminho do clube e acesso aos playoffs. Exibir “2 decisões até o título” antes de jogar quando houver vaga em disputa. |
| Legends | “Playoffs · 8 classificados”, próximo duelo e “Uma vitória pelo título” | Quartas, semifinais e final em chave conectada. Distinguir percurso resumido de placar da carreira. |
| Classificado, eliminado ou campeão | Último placar, resultado da fase e nova situação | Foco na última série. Continuar permitindo acompanhar as demais equipes. Eliminação corta o traço do clube. Não mostrar como próximo o adversário que acabou de jogar. |
| Pausa ou sem vaga | “Pausa do circuito” ou “Sem confronto nesta semana” | Próxima janela consultada em `SEASON_CALENDAR` com elegibilidade estimada e nenhum adversário garantido. Link para a última campanha e para treino. |

Em qualquer formato, distinguir **VRS #4** de **posição na chave**. Em suíço aberto, usar “Grupo 1–1 · ainda em disputa”, nunca classificação final baseada em VRS. Depois, “Classificado 3–1”, “Eliminado 1–3”, “Vice-campeão” ou “Campeão” apenas com evidência. Derrota no RMR e derrota em Challengers têm implicações diferentes. Uma vez encerrada a final, `majorRun.stage === "LEGENDS" && eliminated` é derrota na fase decisiva. `CHAMPIONS` é título, não outra semana.

### 7.2 Modelo de competição proposto

```ts
type FmNode = {
  id: string
  round: "R1"|"R2"|"R3"|"R4"|"R5"|"QF"|"SF"|"F"|"WEEK"
  slots: [string | null, string | null]
  from?: [string | null, string | null]    // nós predecessores
  winnerId?: string
  matchId?: string                          // referência a FmMatchRecord
  origin: "SCHEDULED"|"SUMMARY"|"CAREER"
  revealDay: number
}
type FmCompetition = {
  id: string
  season: number
  eventIds: string[]
  cycle?: NonNullable<Tournament["majorCycle"]>
  format: "WEEK"|"MAJOR"|"LEGACY"
  field: Array<{ clubId: string, seed: number, points: number }>
  nodes: FmNode[]
  standings?: SwissStanding[]
  phase: "ENTRY"|"SWISS"|"PLAYOFF"|"CLOSED"
}
```

- ID de edição por `t<season>-<tournament.id>`, Major por `t<season>-major-<majorCycle>`, ex. `t1-major-austin`. Ligar RMR por temporada e ciclo. Guardar os IDs semanais de Challengers e Legends. Nunca fundir por `name`. Guardar campanha corrente e até seis Majors fechados. Eventos semanais antigos podem ser reconstruídos do registro sem reconstruir adversários desconhecidos.
- Em `prepareWeek`, fixar rival, torneio e campo antes de abrir a demo. Para Challengers novo, partir de `majorField` na entrada da fase, incluir o clube efetivamente inscrito e o rival real, trocando os últimos seeds não protegidos. Se o usuário não entrou, removê-lo e completar com o próximo elegível. Validar 16 distintos. Congelar VRS de entrada para desempate. Para o Major sem participação do clube, iniciar a edição pelo calendário mundial, resumir o suíço no sábado de Challengers e seguir os playoffs sem parar o relógio. Separar campo oficial desta edição de `coverage.events[].field`. Para jogo antigo com veto, demo ou live, conservar o emparelhamento original.
- Somente o motor escreve nós. IDs de nó determinísticos, por edição, rodada e índice. Uma aresta liga o vencedor de um nó a exatamente uma vaga posterior no mata-mata. Atualizar por ID, nunca recriar por render, idioma ou mudança de ranking. `matchId` liga ao `FmMatchRecord` imutável. Ler o placar do ponto de vista do clube, invertendo os lados quando necessário. Se o histórico for podado, reter classificação e vencedor, ocultar placar indisponível.
- Manter o caminho normal de `applyUserResult`, `recordDepthMatch`, `spreadFmMatch` e dos stickers. Nós `SUMMARY` não chamam esses módulos, `tallyStatLines`, `book` ou perfil. `living.ts/toResults` hoje escolhe um nome de evento compatível para pares globais. Para edição com chave própria, evitar atribuir esse nome a pares paralelos sem vínculo. Rotular os outros resultados como circuito e manter a evolução semanal dos rivais. Proibir duas versões do mesmo confronto no portal.

### 7.3 Suíço em detalhe

**Como obter uma classificação consistente com o número de jogos atual.** Antes do mapa, mostrar a lista de entrada congelada, a primeira rodada com o par do usuário confirmado e a trajetória possível a partir de 0–0. O mapa de sábado representa a fase inteira para a carreira. O quadro informa “Resumo pendente” até conhecer o placar. Ele também fixa o primeiro resultado do par na tabela resumida. Comunicar no regulamento curto “Neste formato, o seu mapa decide a vaga. A tabela completa resume os demais confrontos.” Depois da liquidação, produzir o restante do quadro condicionado a essa classificação, como o Pick’Em já faz com o avanço. Não animar resultados futuros como se estivessem acontecendo ao vivo.

1. Novo gerador puro do Manager em `engine/career/competition.ts`. Reaproveitar a regra de agrupamento de `pickemBoard.ts/playSwiss`. Seed fixa da edição + versão + rodada + par ordenado. Na R1 fixar a dupla conhecida e emparelhar os demais por metade superior contra inferior. Na tela de entrada não revelar vencedores. Fechar alterações de palpites segundo `canStillPick`.
2. Após o resultado, registrar o vencedor real da R1. Em R2–R5, agrupar por mesmo número de vitórias e derrotas, retirar quem atingiu três em um lado, ordenar por seed de entrada e buscar pares sem revanche. Resolver o grupo inteiro por busca limitada com desempate estável. Se inevitável, minimizar repetições e registrá-las. Cada equipe atua no máximo uma vez por rodada. Em 16 clubes, os totais de partidas são 8, 8, 8, 6 e 3. Fechar em 33 confrontos e oito classificados.
3. Nos demais pares usar a probabilidade por diferença de pontos congelados do suíço existente. Para o clube controlado, selecionar uma trajetória compatível com a vaga ou eliminação já decidida. Em cada passo permitir resultado livre enquanto for possível atingir o desfecho, forçando vitória se já tiver duas derrotas e precisar passar, ou derrota se tiver duas vitórias e precisar cair. Nenhum loop de novas sementes até sair o resultado desejado. Mostrar a origem resumida em todas essas rodadas, sem inventar mapas ou placares. Sem usuário no campo, todos os resultados vêm da simulação. Persistir os nós e a tabela resultante uma única vez.
4. Ordenar grupos finais 3–0, 3–1, 3–2, 2–3, 1–3, 0–3 e desempatar dentro de cada um pelo seed inicial. Derivar cada estágio anterior pelos nós daquela rodada. O controle “Após R3” mostra o retrospecto e a campanha naquele recorte. Nunca substituir o estado atual da carreira ao explorar rodadas passadas.
5. Na virada de Challengers, `living.ts/settlePickem` deve usar a mesma tabela para a cartela travada da edição se o conjunto dos 16 IDs coincidir. Preservar o momento de liquidação e `checked`. Quando a lista travada antes da classificação divergir, manter `settleBoards` com o campo original e rotular “Simulação da cartela · participantes do fechamento” só no Pick’Em. Sem apagar palpites ou misturar resultados. O quadro do torneio existe mesmo sem palpites do usuário.

**Visibilidade dos dados.** O seletor recebe `asOfDay` e a rodada escolhida. Só mostra resultados cujo `revealDay <= asOfDay`. Se o usuário joga Challengers, os vencedores do resumo são liberados com a liquidação do sábado, respeitando o momento em que a cartela fecha. Não expor resultados em tooltips, nomes acessíveis ou código de cor antes dessa hora. Na segunda de Legends, liberar os nós resumidos até a final do usuário. Preservar resultados fechados mesmo após o reset de `majorRun` na nova temporada.

**Desenho.** Abas “Suíço” e “Playoffs” com estado em texto. Uma régua superior de cinco rodadas e dois destinos, classificados em cima e eliminados embaixo. Cada célula navegável mostra campanha, contagem e até três escudos, incluindo sempre o do clube quando presente. Abrir uma célula lista todos os clubes e os pares daquele grupo. Traço de 2 px no percurso conhecido, 1 px nos demais, pontilhado para possibilidade futura e etiqueta “Seu time”. Evitar ligar um braço a um rival ainda desconhecido. Expor também uma tabela semântica por rodada. O exemplo é um recorte de classificação apurada.

```text
Major Austin     Challengers     16 times · 8 vagas     [Suíço] [Playoffs]
Entrada   Após R1    Após R2    Após R3    Após R4    Após R5
                                3–0 (2)    3–1 (3)    3–2 (3)   Classificados
                     2–0 (4)    2–1 (6)
          1–0 (8)                          2–2 (6)
0–0 (16)             1–1 (8)                                     [Seu percurso]
          0–1 (8)               1–2 (6)
                     0–2 (4)
                                0–3 (2)    1–3 (3)    2–3 (3)   Eliminados
[Rodada selecionada]   [Pares e resultados]   [Impacto na campanha]
```

### 7.4 Playoffs e caminho até o título

Usar os oito classificados. Parear 1×8, 4×5, 2×7 e 3×6, nessa ordem. Vencedores dos dois primeiros pares alimentam S1, dos dois últimos S2. S1 e S2 alimentam a final. Na fase Legends, o único mapa oficial decide o título. Representar quartas e semifinais como **percurso resumido até a decisão**, sem creditar partidas extras ao usuário.

- Ao fechar o suíço, mostrar os classificados e os cruzamentos. Na abertura de Legends, se o clube avançou, usar sua posição na chave para identificar a metade oposta. Simular os demais confrontos dessa metade por seed e força. O vencedor é o `nextOpponentId` da final. Este passo substitui `chooseOpponent` **só para Legends com chave válida**, antes da demo, veto, imprensa e abertura da semana. Na metade do usuário, reservar-lhe a vaga da decisão pelo contrato resumido da carreira. Os nós anteriores de sua passagem indicam “Avanço resumido”, sem placar. A interface deixa claro que chegar a Legends garante disputar a decisão neste formato. Esse é o custo de manter a frequência de um mapa semanal.
- Revelar o percurso resumido já na definição de Legends para que o usuário possa estudar o adversário. Até liquidar, o último nó fica aberto. A vitória/derrota real define os dois lados da final. Se o usuário caiu ou ficou fora, resumir a chave inteira de terceiros usando a mesma semente da edição, publicar a final no sábado de Legends e permitir consulta sem interrupção. Não afetar outro torneio da semana do usuário.
- Quando a edição veio de save antigo sem campo completo, com menos de 16 IDs únicos, ou com final já preparada incompatível, usar `LEGACY`. Exibir eventos confirmados como linha RMR → Challengers → Legends → título com rival e placar conhecidos. Um `PickemBoard.standings` antigo cabe em uma área separada de palpites. Não deduzir pares da classificação, refazer o sorteio ou substituir o rival. “Chave parcial deste save” é uma saída legítima.

```text
MAJOR AUSTIN    PLAYOFFS     [Suíço]  [Playoffs]       [Meu caminho]
Quartas · resumo        Semifinais · resumo       Final · seu mapa      Título
Q1  1 × 8  --------+
                   +--- S1  V(Q1) × V(Q2) ----+
Q2  4 × 5  --------+                           |
                                                +--- F  S1 × S2 ------ A definir
Q3  2 × 7  --------+                           |
                   +--- S2  V(Q3) × V(Q4) ----+
Q4  3 × 6  --------+
[Detalhe da seleção]  Arena · mapa · origem do resultado · consequência
```

**Geometria.** No desktop, cabeçalho 76, abas e filtros 48, árvore com mínimo de 416 px de altura. Em 1160 úteis, reservar colunas 276/276/276/212 e três ligações de 40. Em 1000, 238/238/238/190 e três ligações de 32. Centros dos quatro primeiros nós a 52, 156, 260 e 364 px do topo da árvore. Semifinais a 104 e 312, final a 208. Dois lados de 36 px por nó, escudo 20, tag, seed e placar quando existir. Conectores SVG sem interação, atrás dos rótulos, derivados dos centros reais após reflow. Vitória em peso 700, derrota identificada por texto. Futuro mostra “Vencedor de Q1”. O foco abre uma ficha abaixo da árvore com origem e ação “Estudar rival” ou “Ver resultado”.

Em 390, trocar a árvore ampla por seletor de rodada com botões Anterior/Próxima, largura útil 366, foco inicial na fase do clube. Mostrar nó atual em duas linhas de 44 px, seus dois alimentadores e destino por nome. “Meu caminho” alterna entre trajetória do clube e todos os confrontos daquela rodada. Suíço usa grupos verticais por campanha com contagem e pares expansíveis. Sem arrastar para descobrir o rival, sem miniatura ilegível, sem rolagem horizontal do documento. Teclado percorre nós em ordem de rodada. Fornecer lista textual equivalente incluindo o próximo nó e a condição de avanço.

## 8. Idiomas

Manter `I18nProvider`, `useI18n`, `i18n/core.ts`, `types.ts` e os dez catálogos em `i18n/locales/`. `pt-BR.ts` define `TranslationKey`. Completar na mesma mudança `pt-PT`, `ru`, `fr`, `de`, `es`, `en`, `zh-CN`, `ja` e `kk`, com as mesmas chaves e ocorrências de cada placeholder. Usar o mesmo idioma do jogo durante todo o fluxo.

Reaproveitar `career.avancar`, `career.caixaDeEntrada`, `career.moral`, `career.quimica`, `career.retomarPartida`, `career.verResultado`, `staff.seg/ter/qua/qui/sex`, `roster.moralDe`, `data.enum.v/d` e os nomes de seções existentes. Exemplos de novas entradas com texto-base aprovado para a implementação inicial.

| Chave | pt-BR |
|---|---|
| `fm.overview.title` | Visão Geral |
| `fm.overview.today` | Hoje |
| `fm.overview.opener` | A estreia é {day} contra {tag} |
| `fm.overview.freeSession` | Você tem uma sessão livre. {map} é o mapa previsto. |
| `fm.overview.lineup` | Quinteto |
| `fm.overview.moraleHelp` | Como o jogador se sente no time |
| `fm.overview.lastMatches` | Últimas partidas |
| `fm.overview.noMatches` | Ainda sem partidas nesta carreira |
| `fm.overview.noFixture` | Sem confronto nesta semana |
| `fm.overview.world` | Mundial · VRS |
| `fm.overview.players` | Jogadores · Rating |
| `fm.overview.careerBasis` / `fm.overview.seasonBasis` | Carreira / Temporada |
| `fm.day.sat` / `fm.day.sun` | Sáb / Dom |
| `fm.day.stamp` | {day} · T{season} · S{week}/{total} |
| `fm.advance.hint` | Avançar para nas decisões e antes da partida. |
| `fm.advance.until` | Próxima decisão |
| `fm.advance.pause` / `fm.advance.resolve` | Pausar / Resolver |
| `fm.advance.focus` / `fm.advance.stopped` | Ver decisão / Avanço interrompido |
| `fm.advance.queue` | Decisão {index} de {total} |
| `fm.advance.log` | Últimos dias |
| `fm.advance.saveFailed` | Não foi possível salvar o progresso de {day}. |
| `fm.advance.retry` | Tentar salvar |
| `fm.advance.unavailable` | Este item já não está disponível. |
| `fm.match.preview` / `fm.match.play` | Pré-jogo / Jogar |
| `fm.match.delegateConfirm` | O assistente joga contra {tag} agora. Você verá o resultado ainda no sábado. |
| `fm.offer.subject` | {buyer} quer contratar {nick} |
| `fm.offer.body` | {buyer} oferece {amount} por {nick}. Responda até {day}. |
| `fm.offer.accept` / `fm.offer.decline` | Confirmar venda / Recusar |
| `fm.offer.defer` | Responder em {day} |
| `fm.offer.balance` | Caixa após a venda · {amount} |
| `fm.offer.withdrawn` | A oferta foi retirada. {reason} |
| `fm.event.conflict` | A moral de {nick} caiu de {before} para {after}. |
| `fm.event.training` | Rever a carga antes da scrim contra {tag} |
| `fm.event.draw` | Confronto definido contra {tag} |
| `fm.event.skip` | Seguir sem responder |
| `fm.bracket.swiss` / `fm.bracket.playoffs` | Suíço / Playoffs |
| `fm.bracket.path` / `fm.bracket.summary` | Meu caminho / Resumo da fase |
| `fm.bracket.condition` | Vitória leva a {stage}. Derrota encerra a campanha. |
| `fm.bracket.record` | {wins} vitórias e {losses} derrotas |
| `fm.bracket.winnerOf` | Vencedor de {node} |
| `fm.bracket.partial` | Chave parcial deste save |
| `fm.bracket.rule` | Você comanda o mapa decisivo. As demais rodadas são resumidas. |

- Completar as famílias `fm.day.full.*` para os sete nomes por extenso, `fm.event.*` para motivos, ações e resultados, `fm.bracket.*` para fases, estados, acessibilidade e navegação. Para quantidades com flexão, selecionar frases completas tipadas `one/other` e demais categorias de `Intl.PluralRules` necessárias. Para o recorde compacto preferir “{wins}–{losses}” com descrição acessível flexionada. Evitar concatenar palavras traduzidas.
- `t` resolve idioma ativo → pt-BR → chave. A última alternativa serve de diagnóstico e reprova o aceite visual. `tk` guarda chaves em tabelas estáticas, `td` trata textos legados do motor e retorna o original quando desconhecido. O índice de modelos dinâmicos em `core.ts` considera `data.*`. Para mensagens novas gravar códigos e parâmetros semânticos, resolver `t` no leitor, na linha, no ticker e nos nomes acessíveis. Manter `subject/body` compatíveis com o tipo legado e priorizar os campos semânticos na exibição. Jamais persistir a tradução corrente como regra ou ID.
- Usar `formatNumber`, `moneyK` e `decimal`. Dinheiro permanece em milhares de USD no save. Contagens e separadores seguem o idioma. Nunca traduzir nick, tag ou hash. Trocar idioma no meio do avanço não altera semente, prazo ou foco. Preservar `--font-display` e `--font-ui` com Roboto Condensed para ru/kk e a ordem CJK local. Para textos longos, expandir altura, abreviar sublinha por chave curta e preservar o verbo inteiro.

## 9. Implementação

Plano futuro. Todos os caminhos da tabela são relativos a `src/v3/`. Os nomes marcados como novos são propostas.

| Ordem | Criar | Alterar e limite da intervenção |
|---|---|---|
| 1 · Estado e relógio | `engine/career/diary.ts`, `engine/career/day.ts` | `types.ts`, `living.ts`, `fmCareer.ts`, `shared.ts` e `depth/staff.ts`. Hidratação, calendário, consumo de blocos, fechamento compartilhado, delegação e reexports. Não importar o barrel `fmCareer.ts` de volta em módulos internos que ele importa. |
| 2 · Decisões | `engine/career/decisions.ts`, `engine/career/dailyEvents.ts` | `inbox.ts`, `shared.ts` e `depth/deals.ts`. Adicionar ID de decisão ao draft e comandos protegidos de venda. Adaptar referências de `depth/lockerRoom.ts`, `depth/press.ts` e `depthMechanics.ts` preservando efeitos. |
| 3 · Competição | `engine/career/competition.ts`, `components/career/FmTournamentScreen.tsx` e `FmTournamentSummary.tsx` | `fmCareer.ts` em `prepareWeek` e registro de resultado, `living.ts` em cobertura, Pick’Em e projeção do circuito. Consumir os tipos e funções de `data/tournaments.ts`, `engine/immersion/pickemBoard.ts` e `engine/hltv/hltvEngine.ts`. Manter comportamento compartilhado dos outros modos. |
| 4 · Navegação e tempo | `components/career/useAdvanceController.ts`, `fmRoutes.ts`, `FmAdvanceStrip.tsx` e `FmPreMatchScreen.tsx` | `RoadToMajorV3.tsx` em hash, persistência e proteção do registro do Manager. `CareerFmShell.tsx`, `HubScreen.tsx` e `career/fmWeek.ts` para menu, barra, comando único e retorno. |
| 5 · Visão Geral | `components/career/FmOverviewScreen.tsx`, `FmLineup.tsx`, `FmResults.tsx`, `FmHltvLeaders.tsx` e `FmPriorityInbox.tsx` | Compartilhar formatação com `RosterScreen.tsx` e `career/FormMark.tsx`. Consumir `portal/worlds.ts`. Estender `styles/cabine.css` ao final com regras locais sob `.fm-shell`, `.fm-overview`, `.fm-progress` e `.fm-tournament`. Manter `.fm-home` restrita à caixa, pois reserva linhas próprias ao leitor. |
| 6 · Resolução | `components/career/FmSaleDecision.tsx` e `FmDecisionFocus.tsx` | `career/FmInboxScreen.tsx`, `Depth.tsx`, `Deals.tsx`, `MarketPanel.tsx`, `StaffSchedulePanel.tsx`, `DemoRoomPanel.tsx`, `BoardFinancePanel.tsx`, `FmCalendarScreen.tsx`, `FmTacticsScreen.tsx`, `RosterScreen.tsx`, `HltvPortalPanel.tsx` e `BackstageOverlays.tsx`. Foco por ID, seleção, leitores e saídas. |
| 7 · Idiomas e aceite | Testes abaixo junto aos módulos | `i18n/locales/*.ts` e `i18n/i18n.test.ts`. Incluir chaves junto a cada etapa e concluir com a matriz visual. |

Para evitar dependência circular entre comando diário e fechamento interno, manter a orquestração exportada em `fmCareer.ts`, com regras puras em `day.ts`. Passar as operações internas por argumentos ou importar folhas de domínio. A UI conhece apenas a fachada, o contexto derivado e os destinos validados. Entregar primeiro uma trajetória completa segunda → interrupção → sábado → resultado → segunda com testes. Só depois ampliar o catálogo de eventos.

## 10. Aceite

### 10.1 Testes unitários e de integração previstos

Usar Vitest e `SaveStorage` em memória. Manter o conjunto atual de `engine/career/fmCareer.test.ts`, `engine/career/depth/*.test.ts`, `engine/uiMechanics.test.ts`, `engine/wave2Mechanics.test.ts` e `i18n/i18n.test.ts`. Comandos futuros na raiz — `npm test -- src/v3/engine/career src/v3/engine/uiMechanics.test.ts src/v3/engine/wave2Mechanics.test.ts src/v3/i18n`, depois `npm test`, `npm run lint` e `npm run build`. Este documento especifica o aceite da implementação futura.

| Arquivo novo de teste | Casos e asserções obrigatórias |
|---|---|
| `engine/career/day.test.ts` | Dia 0→1 não muda semana, contrato, saldo ou VRS sem evento. Sexta→sábado para antes do jogo. Repetir com rival pendente não muda estado. Resultado no sábado, domingo, depois segunda. S4→5 fecha caixa uma vez. S26→T2/S1 muda idade uma vez. S10 e S19 sem confronto. Semana fora do Major sem partida e sem pausa. |
| `engine/career/diary.test.ts` | Novo, antigo com e sem módulos vivos, incompleto, já treinado, já jogado, live aberta e live encerrada. Duas migrações idempotentes. Round-trip JSON em cada dia. Storage bloqueado, retry da mesma revisão, troca de save com o mesmo clube e ID órfão. Nada de nova mensagem no reload. |
| `engine/career/decisions.test.ts` | Ordem estável independente da ordenação das listas. Conflito + prazo + partida. Clique duplo, resposta por Diretoria ou portal, adiar e acordar, expiração, leitura sem resposta, fila de 50 cartas, caixa com seis boas-vindas e nenhuma trava inicial. Nenhuma ação obrigatória sem saída possível. |
| `engine/career/dailyEvents.test.ts` | Mesma seed e sequência de ações geram mesmos dias, valores e IDs após reload. Outro idioma e consulta de telas não mudam o sorteio. Zero candidatos, limite de frequência, cooldown por atleta, queda no limiar, rearme e promessa quebrada sem penalidade dupla. |
| `engine/career/depth/scheduleDays.test.ts` | Comparar cinco blocos diários ao lote original com as mesmas entradas e sem ações intermediárias. Igualar efeitos, scrims e foco. Exercitar agenda ativada na quarta, bloco passado, treino manual, confirmação de fadiga, scrim interna, recarga após terceiro bloco, resumo único e lote legado devido. |
| `engine/career/depth/incomingSale.test.ts` | Oferta por reserva e titular. Aceitação repetida, recusa, prazo final, comprador sem caixa ou sem vaga, empréstimo, atleta ausente, cinco jogadores, cláusula paga antes da resposta e ultimato. Conferir unicidade da posse, cinco titulares, conservação do dinheiro, folha e limpeza de referências. |
| `engine/career/competition.test.ts` | Campo único com vaga RMR fora do top 16, sorteio congelado, nós sem duplicação, 33 pares, três vitórias ou derrotas por clube, oito classificados, 4→2→1 nos playoffs, final compatível com demo e adversário, vitória e queda em cada fase. Cartela idêntica ou divergente, sem palpites, sem save completo e virada S26. Sem dobrar VRS, estatísticas, coletiva, prêmio, Hall e stickers. |
| `components/career/fmRoutes.test.ts` e `advanceController.test.ts` | Hash com três e quatro segmentos, aliases antigos, ID codificado, inválido, mesma rota com outro foco. Simular relógio com timers falsos, duplo clique, Espaço mantido, Esc, mudança de aba, desmonte, falha de storage e callbacks obsoletos. Cobrir acesso direto antes do dia e delegação cancelada. |
| `components/career/fmOverview.test.ts` | Seletores com forma inicial e histórico vazio, placar na perspectiva do usuário, assistência, cinco titulares e reserva promovido, rating ausente, org própria, base CARREIRA→TEMPORADA com limite 10, empate e clube fora do top 5. |
| `i18n/i18n.test.ts` | Mesmas chaves, placeholders, escrita correta, fallback, nomes extensos e dinheiro USD. Trocar idioma com a mesma oferta aberta preserva valor, foco e escolhas. |

**Ensaio de regressão semanal.** Rodar duas cópias do mesmo save, uma via lote antigo e outra por passos diários com eventos adicionais desabilitados e a mesma escolha explícita de assistência. Em uma semana comum sem agenda, comparar os campos esportivos e financeiros ao chegar à segunda. Os novos testes devem manter uma amostra de referência da base anterior à extração para detectar erros compartilhados pelas duas entradas. Ignorar só metadados novos. Em semanas com agenda e Major verificar os efeitos pelo contrato específico, incluindo stickers acumulados de 150, 450 e 1.200 mil. Nos dois caminhos exigir uma única partida, uma notícia de resultado e uma coletiva. Cobrir GLOBAL e BRASIL_MAJOR com os sete marcos.

### 10.2 Três capturas de verificação

As capturas pertencem à futura implementação. Gerar os três nomes em subpastas `1440x900/`, `1280x800/` e `390x844/` para comparar os mesmos estados, sem sobrescrever imagens. Capturar a viewport em 100%, sem cortar a moldura, com fontes carregadas, animações estabilizadas e locale pt-BR. Registrar fixture, dia, hash, sede e tema. Usar os dados da carreira, com injeção determinística das condições de teste no motor, sem sobrepor conteúdo falso à página.

**`01-visao-geral-fm.png` · entrada no Manager**

- Abrir `#carreira/hub` com `createFmCareer("furia")`, segunda T1/S1, Copenhague Auto, escuro. Esperar “Avançar” inteiro, uma sessão livre e MGLZ no sábado. Verificar confronto, Nuke prevista, torneio, cinco rostos e morais 73/85/79/85/90, caixa com seis não lidas e três pendentes. Nada marcado como lido pela home.
- Em 1440 e 1280, checar os dois top 5, ranking #4, estreia no lugar de placares inventados e um único topo. Em 390, conferir o quinto titular antes da dobra, comando ao alcance e acesso vertical a resultados e HLTV. Repetir a inspeção com cinco partidas reais do save, incluindo uma delegada, para validar a versão preenchida.

**`02-avancar-evento-interrupcao.png` · a decisão já aberta**

- A partir do cenário 01, controlar a geração para quarta, dia 2, oferta de Aurora por `furia-trovz` a 310 mil, prazo sexta, demais gatilhos opcionais desligados. Avançar de verdade pelo controlador. Capturar `#carreira/inbox/<id real gerado>` após o foco no assunto, antes de responder. A imagem mostra “Qua · Avanço interrompido”, remetente e assunto selecionados, valor, prazo, efeito no banco, caixa projetado e ações. Nenhum overlay de carregamento.
- Aguardar mais de sete intervalos e conferir o mesmo dia. Leitura baixou não lidas sem liquidar a oferta. Em 390, leitor direto com Voltar e respostas acessíveis, sem lista comprimida ao lado. Adiar, recarregar, avançar e verificar novo foco na sexta. Recusar mantém caixa. Aceitar em cópia separada altera o saldo uma vez. O próximo toque retoma do dia correto.

**`03-bracket-torneio.png` · campanha esportiva**

- Preparar FURIA classificada em Austin T1/S8 pelo fluxo do motor e abrir S9 em `#carreira/torneio/t1-major-austin`, tema claro. Capturar Playoffs, “Meu caminho” ativo, final em aberto, oponente definido e oito classificados. Tornar visível a campanha obtida no suíço e a origem resumida das fases anteriores. O mesmo adversário deve constar em Tática, Demo e pré-jogo.
- Em 1440 e 1280, verificar os sete nós, conectores sem cruzar nomes, placares ausentes como “A definir”, rota destacada e condição de título. Em 390, mostrar a final e os dois predecessores em largura útil, com seletor de fase e toque funcional. Na mesma sessão, abrir Suíço, conferir grupos e totais da R3 e R5, voltar à final e conferir conservação do foco. Repetir com eliminação, chave parcial e semana comum.

**Critérios comuns.** Zero erros de console relacionados ao Manager, foco visível, `scrollWidth <= clientWidth` no documento e na área de trabalho, nenhum texto essencial cortado ou resposta atrás do rodapé. Controle de toque de pelo menos 44 × 44. Contraste mínimo 4,5:1 em texto normal e 3:1 em componentes essenciais e texto grande. Verificar teclado no Mac com Espaço, Enter, Esc, Tab e Shift+Tab. Conferir VoiceOver, redução de movimento, zoom 200%, foto ausente, nick longo, alternância claro/escuro nas nove sedes e idioma de expansão longa e CJK. Se ambiente real não estiver disponível, registrar o que foi apenas emulado.

## 11. Riscos e limites

| Risco | Proteção e sinal de regressão |
|---|---|
| Pular semana ou jogar sem consentimento | Bloquear na fronteira do motor. Auditar toda chamada a `advanceCareerWeek` e `startFmCareerMatch` na UI. Um clique nunca produz placar sem comando de partida ou delegação. |
| Interrupções em excesso ou sem consequência | Medir a cadência. Manter informes silenciosos, uma narrativa opcional por semana e dispensas explícitas. Se todo início leva direto a seis mensagens, o fluxo falhou. |
| Perder progresso ou aplicar duas vezes | Revisão por save, IDs de origem, trava de confirmação e retry da mesma versão. Checar storage cheio, sessão antiga e mudança de carreira durante timer. |
| Bracket parecer mais preciso que a simulação | Rótulo de resumo, separação de palpites, campanha parcial se não houver fonte, sem placares fictícios. A frequência semanal limita a autonomia de cada rodada. Um suíço integralmente jogável exigiria outro projeto de calendário. |
| Jogador vendido ainda aparecer na prancheta | Revalidar escalação, promessas, alvos, cláusulas e rendimentos antes do próximo jogo. Conservar histórico. |
| Home cara durante o avanço | Memoizar dados de ranking pelos clubes e `hltv`, montar chave completa só no detalhe, dimensionar retratos e não importar cena 3D para o overview. Não recalcular uma temporada por render. |

**Fora do escopo.** Não tocar no renderer, FPS, física, mapas 3D, câmera, HUD, áudio, replay ou simulação de rounds. Preservar `LiveMatchScreen` e seus contratos. Não importar o suíço de Ultimate Team, alterar UT, Arena, Solo, servidores, CRM, pagamentos ou integrações externas. Não trocar a chave do save, alterar os 40 clubes, reescrever os catálogos de torneios ou redefinir prêmios para acomodar uma tela. Limitar mudanças da raiz aos pontos de integração do Manager.

**Condição de entrega futura.** O treinador consegue identificar a próxima ação ao entrar, avançar até um fato que merece atenção, resolvê-lo na tela correta, entender a consequência e localizar o próximo duelo na campanha. Reabrir o save entre dois desses passos conserva o dia e a decisão.
