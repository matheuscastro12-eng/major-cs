# Road to Major v3 · O expediente do treinador

**Especificação de design do Career Manager FM** · 22 de dezembro de 2026 · Proposta para implementação

Ao assumir a FURIA, o treinador recebe uma pergunta do conselho antes da estreia. O clube está em quarto no VRS. Ele assume o compromisso de chegar ao terceiro lugar e brigar pelo Major? À esquerda estão o relatório da Nuke, a agenda da semana e a pergunta do capitão sobre quem vai chamar o round. À direita, a resposta que pode elevar a confiança de 60 para 64. No alto, **DIA DE JOGO →** continua ao alcance, inclusive durante a preparação do veto.

**Cada informação deve ajudar a tomar uma decisão, mostrar seu efeito ou levar ao lugar onde ela se resolve.** A referência de Football Manager está no ritmo da semana e na organização do trabalho. A cabine do RTM fornece as cores, as letras e os retratos. O veto, a compra de armas e as funções do quinteto dão ao treinador as decisões próprias do CS.

![Início proposto em 1440 × 900, tema escuro de Copenhague. A diretoria aguarda resposta e o próximo jogo permanece no alto.](manager-fm/inicio.png)

*Estudo estático, com a primeira mensagem aberta. Os números vêm de `createFmCareer("furia")`. As três mensagens informativas adicionais e a disposição dos controles são propostas. Todas as imagens deste documento representam a interface desejada.*

**Leitura rápida** · [Estrutura e navegação](#1-estrutura) · [Caixa de Entrada](#2-expediente) · [Elenco](#3-elenco) · [Tática e veto](#4-prancheta) · [CSS e temas](#5-cabine) · [Integração e testes](#6-entrega)

<a id="1-estrutura"></a>

## 1. Estrutura fixa e navegação

### O que muda no código

| Ponto de partida | Intervenção |
|---|---|
| [CareerFmShell.tsx](../src/v3/components/CareerFmShell.tsx) · `Manager`, `Cabin`, `Inbox` | Manter `Selection`. Trocar `ShellHead`, abas horizontais e o grande banner da partida por navegação persistente, barra de tempo e caixa de entrada. Distribuir as funções de `Cabin` conforme a tabela de destinos. |
| [RosterScreen.tsx](../src/v3/components/RosterScreen.tsx) · `.squadGrid` | Substituir a grade de fichas por tabela, uma ficha sob demanda e os seletores de stickers. Preservar as ações do jogador. |
| [cabine.css](../src/v3/styles/cabine.css) | Acrescentar um bloco local de Manager no fim. Aproveitar a paleta de cada sede, os tipos, os pictogramas, o tratamento dos retratos e os estados de foco. |
| [fmCareer.ts](../src/v3/engine/career/fmCareer.ts) | Continuar como entrada da carreira. Derivar a situação da semana uma vez por estado e compartilhar entre barra, início, calendário e tática. |
| [inbox.ts](../src/v3/engine/career/inbox.ts) | Estender `sendWelcomeInbox`. Conservar IDs de escolhas, respostas semanais, coletiva pós-jogo e efeitos de `answerInboxMessage`. |
| [maps.ts](../src/v3/data/maps.ts) | Usar os sete mapas, posições, callouts, corredores e planos existentes. Acrescentar preferências do treinador ao save, separadas dos dados dos mapas. |

### Geometria

| Largura da janela | Navegação | Área de trabalho |
|---|---|---|
| ≥ 1280 px | Sidebar fixa de **232 px** do topo à base. Barra fixa de **56 px** a partir de x = 232. | Margens laterais de 20 px. Em 1280 sobram 1008 px, em 1440 sobram 1168 px. Acima de 1600 px úteis, centralizar o conteúdo com limite de 1600. A barra ocupa o restante da janela até a direita. |
| 1024–1279 px | Menu no drawer. Barra de 56 px com botão de 44 px para abrir. | Margens de 16 px. Preservar duas colunas. Compactar nome do torneio, sem cortar tags, probabilidade ou ação. |
| 768–1023 px | Drawer e barra compacta com escudo, semana, confronto abreviado e ação. | Margens de 16 px. Caixa em duas colunas se houver ≥ 820 px úteis. Tática com abas abaixo de 960 px úteis. Elenco com vistas alternativas abaixo de 980 px úteis. |
| ≤ 767 px | Drawer e barra compacta. Até 479 px, manter apenas menu, clube, T/S e ação. | Uma coluna, 12 px por lado. Em **390 × 844**, largura útil de **366 px** e 788 px sob a barra, antes de descontar áreas seguras. Um painel por vez. |

Usar uma grade da altura da janela com rolagem interna. A barra e a sidebar ficam imóveis. No desktop, o painel central troca de conteúdo sem remontar as duas regiões fixas. Em altura curta, rolar primeiro o menu entre identidade e rodapé. Se nem esses dois blocos couberem, rolar toda a sidebar. Abaixo de 720 px de altura, permitir rolagem vertical do corpo da página de trabalho. Nunca sacrificar a resposta à mensagem ou o último controle do veto para alinhar bases.

**Uma só barra.** Em [RoadToMajorV3.tsx](../src/v3/RoadToMajorV3.tsx), quando `mode === "carreira"`, existe save e a página é de gestão, renderizar o shell no lugar do cabeçalho global de 68/60 px. Reaproveitar `controls`, perfil, nível, XP e links globais. O menu da marca **RTM Manager** abre Central (`#hub`), Perfil (`#perfil`), HLTV Vivo (`#hltv/noticias`) e Hall da Fama (`#hltv/hall`). O rodapé recebe o seletor de arena, claro/escuro e áudio. Em telas estreitas, o menu da marca continua acessível dentro do drawer. Seleção, outros modos e partida usam o cabeçalho original. Não empilhar barras nem alterar `--mast` fora do Manager.

### Sidebar de 232 px

1. **Marca, 56 px.** Três barras inclinadas do RTM, sigla, “Manager” e seta do menu global. Filete de 3 px em `--accent` com a segunda tinta da sede no detalhe da marca.
2. **Clube, cerca de 154 px.** Escudo de 48 px em base branca, nome Barlow 800/29, ranking compacto, caixa e confiança com barra de 4 px. Nome de organização própria aceita duas linhas. Usar a tag no espaço curto e expor o nome completo na ficha do clube.
3. **Menu.** Ícones de 18 px com traço de 1,8 no grid 24 de [CsIcons.tsx](../src/v3/components/CsIcons.tsx). Linha de 44 px, recuo de 16 px, intervalo de 10 px, rótulo Plex Sans 14/500. Seleção com filete interno de 3 px, `--wash`, texto 600 e `aria-current="page"`. Sem carrossel de abas.
4. **Rodapé.** Separador de 1 px, Celular de Bastidor e Novo Save, depois ferramentas. No drawer, usar linhas de 48 px e permitir rolagem até as ferramentas.

| Destino em ordem | Ícone | Rota ou ação | Indicador e conteúdo |
|---|---|---|---|
| Caixa de Entrada · Início | Envelope novo | `#carreira/hub` | Total de `!read`, independentemente do filtro e das pendências. `#carreira` e `#carreira/inbox` abrem o mesmo início. |
| Elenco | `Equipe` | `#carreira/elenco` | Ponto de atenção se houver contrato próprio ≤ 6 meses. Ficha e stickers. |
| Tática & Map Pool | `Tática` | `#carreira/tatica` | Indicador discreto de veto começado e incompleto em confronto aberto. Prancheta, treino, bootcamp e veto. |
| Calendário | Calendário novo | `#carreira/calendario` | Destaque da semana atual. Agenda de 26 semanas, resultados e Jornada Brasil. |
| HLTV & Torneios | `MAJOR` | `#carreira/hltv/noticias` | Contar entrevistas `ABERTA`. Manter todas as subseções e a rota curta `#carreira/hltv`. |
| Olheiros & Mercado | `Olheiro` | `#carreira/mercado` | Aviso de bloqueio pelo ultimato, com link para o motivo. Preservar busca e negociações. |
| Sala de Demo | Filme novo | `#carreira/sala` | Contar `s.comms` com `status === "ABERTA"`. Conservar o alias `#carreira/demo`. |
| Diretoria & Finanças | `Caixa` | `#carreira/diretoria` | Alerta textual de ultimato e semanas restantes no detalhe. |
| Celular de Bastidor | `Celular` | `BackstageButton` com `world.life` | Não lidas de `immersion.phone.messages`. Manter o diálogo e o acesso pelo portal. |
| Novo Save | Folha com sinal de mais, novo | `#carreira/novo` | Abre seleção. Só substituir o save após escolher o clube e confirmar. Conservar “Continuar save”. |

Usar botão ou link real por destino. Excluir o badge quando zero. Contagem mono 11, bloco retangular compacto, nome acessível como “Sala de Demo, 1 comunicação aberta”. Um numeral por linha. Sinal de risco tem descrição textual ao focar ou tocar. Somente a caixa conta e-mails. O celular, as entrevistas e as comunicações vazadas têm filas próprias.

### Barra de 56 px e ação de continuidade

Em 1280 px, reservar os 1048 px disponíveis para margem esquerda de 20 px, três intervalos de 16 px, contexto flexível, pill de até 280 px, indicadores de até 236 px e **184 px para a ação**. Na menor largura sobram 280 px para contexto. A barra acompanha a semana em todas as páginas.

- **Tempo.** Duas linhas, `Temp. 1 • Sem. 1/26` em mono 11 e `BLAST Premier Copenhagen` em Sans 15/600. Usar `s.season`, `s.week`, `SEASON_CALENDAR.length` e `getActiveTournamentForWeek(s)`. A semana é a data do jogo. Em pausa usar o rótulo da semana, sem criar dia ou hora.
- **Confronto.** Escudos de 22 px, `FURIA vs MGLZ · Nuke · 61%`, superfície `--raised`, contorno de 1 px e raio de 2 px. Toque abre detalhes com arena, formato, mapa previsto ou confirmado, Pick’Em e preparação aplicável. A chance é `round(100 × F.estimateFmWinProbability(s, mapa))` com rótulo “Estimativa do assistente”. Ocultar se nula. Os 57% do público em `F.getFmMatchPickem(s)?.userPct` são uma informação separada.
- **Indicadores.** Caixa, Moral, Química em três divisões com números tabulares. Caixa vem de `F.getUserClub(s).balanceK`, em milhares de USD. Mostrar `$4.350k` com descrição completa em português. A confiança e o risco vêm de `F.getBoardReport(s)`. `c.vrsRank` e a linha do clube em `fmWorld(s,set).ranking` alimentam “VRS #4 · HLTV #4”. Hoje o ranking do portal reproduz o VRS. Explicar isso no detalhe e usar o movimento semanal do portal.
- **Continue.** Retângulo de ponta a ponta, sem margem superior ou à direita, `--lamp` com tinta escura da `.action`. Barlow 800/21, sublinha Sans 12/600 em caixa normal e `Icon name="Avançar"` de 24 px à direita. Ao pressionar, deslocar apenas o conteúdo em 2 px. Um único comando compartilhado com o atalho do início.

| Prioridade | Estado encontrado | Título e sublinha | Efeito |
|---|---|---|---|
| 1 | `s.liveMatch` em curso | DIA DE JOGO · Retomar partida | Navegar a `#carreira/partida` com o mesmo ID e checkpoint. Bloquear avanço e delegação. |
| 2 | `s.liveMatch.finished` ainda sem liquidação | DIA DE JOGO · Ver resultado | Reabrir o resultado e concluir pelo `finish` existente. Evitar repetir lançamento, XP ou troféu. |
| 3 | `F.hasPlayedThisWeek(s)` | AVANÇAR · Avançar Semana | Pill vira placar de `matchHistory` da semana. Avançar uma vez via `F.advanceCareerWeek(s)`. |
| 4 | Torneio e adversário disponíveis | DIA DE JOGO · Jogar Partida 3D | `next = F.startFmCareerMatch(s)`. Só gravar e navegar se `next.liveMatch` existir. |
| 5 | Pausa ou semana sem confronto | AVANÇAR · Avançar Semana | Pill “Sem partida” e link para agenda. Avançar sem simulação do clube. |

O mapa efetivo é o de `liveMatch`, depois o do resultado já registrado, depois `veto.pickedMaps[0]` se o veto terminou, senão `s.selectedMapId`. Antes da conclusão escrever “previsto”. Veto parcial exige informar qual mapa o jogo usará, com opção **Concluir veto** ou **Jogar com mapa previsto**. Preservar o caminho direto original sem exigir veto completo.

**Delegar ao assistente** permanece uma ação secundária visível no contexto e nos detalhes do confronto. Mostrar “O assistente joga contra MGLZ e a carreira passa à semana 2” com **Delegar e avançar** e **Cancelar**. Só a confirmação chama `advanceCareerWeek` nesse caso. Desativar ambos os atalhos enquanto o comando está em processamento. Validar temporada, semana absoluta e ID da partida no disparo. No retorno à caixa, exibir o placar ou o novo período e anunciar a mudança. Na semana 26, antecipar “Temporada 2 · Semana 1”. Pendências comuns de e-mail não travam o tempo.

### Celular de 390 × 844

| Menu do clube | Lista após voltar da primeira leitura | Leitura e resposta |
|---|---|---|
| ![Menu lateral com clube, oito destinos e ferramentas](manager-fm/menu-390.png) | ![Lista da semana e quatro indicadores no escuro](manager-fm/caixa-390.png) | ![Carta da diretoria com duas respostas no claro](manager-fm/leitura-390.png) |

Barra compacta com 44 px para o menu, centro flexível com escudo de 32 px, tag e `T1 · S01/26`, botão de 152 × 56 px com seta. O centro abre o resumo de confronto e os três indicadores. Título e sublinha do botão cabem cada um em uma linha a 390 px. Com fonte ampliada reduzir o texto auxiliar para “Jogar em 3D” ou “Semana seguinte” e permitir crescimento vertical. Drawer modal de `min(312px, 100% - 48px)`, com o restante escurecido, fechamento por botão, Esc ou fundo, foco contido e retorno ao gatilho. Fechar o drawer antes de abrir o celular. Garantir que o diálogo do celular permaneça montado fora da subárvore fechada.

<a id="2-expediente"></a>

## 2. Caixa de Entrada como Início

### A primeira dobra

**Faixa de contexto.** Título de 32 px em linha de 66 px. À direita, cinco retratos de 36 px, ligeiramente sobrepostos, como atalho para Elenco. Abaixo, uma faixa de 88–96 px com escudos, arena, formato, mapa, forma recente, quatro indicadores e atalho contornado **Jogar Partida 3D**. Cada grupo tem divisor vertical. O preenchimento sólido da ação de tempo continua reservado à barra. Na pausa a faixa oferece **Planejar treino**. No pós-jogo mostra placar, resultado, variação de VRS e **Ler coletiva**. Com partida aberta, **Retomar partida**.

| Leitura | Fonte e apresentação | Sinal de atenção |
|---|---|---|
| Forma recente | `c.form.slice(-5)` na ordem original, mais recente à direita. `V → W` e `D → L`, com nome acessível Vitória/Derrota. | Traço para posições sem dados. Não completar a série com resultados fictícios. |
| Moral | Média de `morale` dos cinco titulares, arredondada só ao exibir. | Abaixo de 45. |
| Química | `s.chemistry`, escala de 0 a 100. | Mostrar variação real após troca ou mensagem. |
| Fadiga | Média de `fatigue` dos titulares, escala de 0 a 100. | Acima de 65. Exibir “Cansaço alto” e atalho para Descanso. |
| Diretoria | `F.getBoardReport(s).confidence` e `riskLabel` no detalhe. | Abaixo de 40 ou ultimato ativo. Preservar o motivo do motor. |

Na largura de 390 px, o confronto e o atalho dividem a primeira linha. A segunda distribui os quatro indicadores em frações iguais. Forma e Pick’Em ocupam uma linha de 36 px. O atalho **Quinteto** migra para o detalhe do confronto. Abaixo da caixa, reservar a faixa de notícias “HLTV Vivo” e o botão **Bastidor**. Expandir as quatro últimas matérias disponíveis de `world.hltv.articles` e as três notas de `s.news`, incluindo corpo, categoria e atalhos para Ranking, Pick’Em e Hall. No celular, agrupar esses acessos em **Mais da semana** após a lista. Sem deslocamento automático de texto.

### Lista e leitor

- **Divisão.** Após um intervalo de 14 px, um painel único com duas regiões e divisor de 1 px. `36fr 64fr` equivale a cerca de 363/645 px em 1280 e 420/748 px em 1440. Lista e leitura têm rolagem vertical independente, com `min-height: 0`. Manter os filtros acima da lista. Ações do leitor ficam no fluxo logo após os efeitos, com espaço para leitura em telas baixas.
- **Lista.** Filtros **Todas**, **Não lidas**, **Pendentes** com totais próprios e menu de categoria. Ordem de `s.inbox`, mais recente primeiro. Linha de 88–92 px, ou 76–80 px em alturas menores. Primeiro, categoria em mono 11, remetente e semana. Depois, ponto de 6 px, assunto em Sans 16/600 e seta curva se há decisão. Por último, prévia de uma linha com reticências. A linha ativa usa `--wash` e filete de 3 px. Os estados lida, selecionada e pendente são independentes.
- **Leitor.** Usar `article` rotulado pelo assunto. Timbrado com `Logo` de 42 px, remetente, destinatário, T/S de envio. Para jogador, substituir o escudo principal pelo retrato. Categoria, situação da resposta, assunto Barlow 800/32, corpo Sans 15/1,55 limitado a 64 caracteres por linha, assinatura e até um bloco de evidência relevante, como meta do patrocinador. Abaixo, efeitos e ações. Rodapé com posição e **Próxima mensagem**.
- **Seleção.** Ao entrar sem contexto explícito, selecionar o primeiro ID visível. Ao renderizar seu corpo em primeiro plano, chamar `F.markInboxRead(s,id)` uma vez. Nunca mutar durante render. No celular, selecionar o primeiro item e apresentar a lista com destaque. Só marcar como lida quando o usuário abrir o leitor. **Voltar à lista** restaura item, filtro, foco e rolagem. Uma rota direta `#carreira/inbox/<id>` abre o leitor também no celular.
- **Continuidade.** Uma resposta ou nova mensagem não deve deslocar a carta aberta. Em “Não lidas” e “Pendentes”, manter visível o item recém-tratado até mudar de seleção. Atualizar o contador imediatamente. Se o ID sumiu do histórico, selecionar o primeiro válido e anunciar a mudança. Um filtro vazio oferece **Ver todas**. Sem mensagens, mostrar “Nenhum recado nesta semana” e atalhos para agenda e preparação.
- **Teclado e toque.** Cada linha é um botão com nome completo e `aria-controls`. Setas movem o foco, Enter/Espaço abrem, Tab chega às escolhas, Esc volta da leitura compacta. Não abrir mensagens ao passar o mouse. No celular, esconder a lista e a faixa durante a leitura para dar espaço à decisão. Manter a barra de tempo.

### Categorias e respostas

| Exibição | Origem em `InboxMessage.from` | Cor de identificação | Ação típica |
|---|---|---|---|
| Diretoria | `DIRETORIA` | `--orange` | Meta, reunião, finanças e ultimato |
| Técnico | `TECNICO`, novo | `--ct` | Pré-jogo, scout tático, treino e demo |
| Elenco | `JOGADOR` | `--green` | Conversar com o capitão ou abrir a ficha |
| Mercado | `OLHEIRO` | `--tr` com ícone de lupa | Consultar prospectos e propostas |
| Torneio | `TORNEIO`, novo | `--tr` com ícone de troféu | Consultar calendário e evento |
| Imprensa | `IMPRENSA` | `--gray` | Responder à coletiva |

**Ação pendente** significa `!answered && choices.length > 0`. Um relatório só informativo pode estar não lido. O ponto de leitura some ao abrir, a seta de decisão continua até a resposta.

1. Duas opções curtas podem ficar diretamente à vista. Em uma coletiva, **Responder** expande todas as falas originais e o efeito associado. Reservar **Aceitar** e **Recusar** para escolhas equivalentes no motor. “Pedir prazo” mantém o ID `prazo`. O atalho **Ir para tela** recebe o nome do destino, como **Ver finanças** ou **Abrir Sala de Demo**.
2. Mostrar a projeção da primeira opção, nomeando-a. Foco ou ponteiro em outra opção atualiza a projeção. No toque, exibir efeitos também na própria opção expandida antes da confirmação quando houver custo ou penalidade. Calcular a diferença com os mesmos limites de 0–100 do motor. Para a previsão usar o resultado puro de `answerInboxMessage` sobre o estado atual, sem persistir a simulação.
3. Executar `set(F.answerInboxMessage(s, messageId, choiceId))` uma vez. Com `playerId`, a moral afetada é individual. Sem ele, a mudança vale para o elenco. Separar essa mudança da média dos titulares. Exibir `answerSummary`, remover botões de resposta e anunciar o efeito. Para histórico exato, persistir opcionalmente `answeredChoiceId` e os deltas aplicados. Em carta antiga, manter o resumo salvo.
4. **Ir para tela** mantém a carta acessível ao voltar. Navegar não responde, não treina e não renova. “Vamos sentar esta semana” abre a negociação na ficha após a resposta. Caso o jogador já tenha saído, informar a saída e preservar a mensagem.

### Primeira semana com seis mensagens

`sendWelcomeInbox` já gera a diretoria, o capitão e a imprensa. **Manter as três decisões e inserir três informes com `choices: []`.** Na ordem abaixo, o treinador primeiro define a cobrança, depois vê como se preparar para a estreia. Exemplos do cenário FURIA, com textos adaptáveis por clube e período.

| Ordem e remetente | Assunto e corpo proposto | Evidência e destino |
|---|---|---|
| 1 · Conselho do clube | **Bem-vindo à cabine** — “Treinador, começamos a temporada em 4º no VRS. Queremos a FURIA entre os três primeiros e vamos brigar pelo título do Major. Antes da estreia contra a MGLZ, precisamos saber se você assume essa meta com o elenco atual.” | Usar `boardExpectation`, posição e primeira meta ativa real. **Aceitar meta** dá +4 de confiança. **Pedir prazo** dá +2 de moral, +1 de química e −3 de confiança. **Ver finanças**. |
| 2 · Assistente técnico | **Plano para a estreia na Nuke** — “Nosso domínio é de 68%. O da MGLZ é de 52%. O quinteto chega com fadiga média de 19. Temos uma sessão livre. Se mantivermos a Nuke, sugiro ensaiar a defesa da rampa.” | Calcular diferença e disponibilidade. Citar um callout do mapa real. **Preparar Nuke** abre a prancheta, sem gastar a sessão. |
| 3 · Análise de adversário | **MGLZ concentra os ataques no B** — “Na Nuke, estimamos 42% dos ataques no B, 30% no A e 28% no meio. O relatório tem 50% de confiança. Vale comparar o reforço do B com a opção de isolar a AWP de 910.” | Ler `demoReview.attackRates`, `confidencePct` e opções reais da análise para o adversário e mapa. **Abrir Sala de Demo**. Nenhum vício oculto é revelado. |
| 4 · Operações do clube | **Agenda da semana 1** — “Abrimos o BLAST Premier Copenhagen contra a MGLZ na Royal Arena. O veto está em BO1. A próxima etapa do circuito é em Katowice.” | Usar torneio elegível atual, sede, formato e `getCalendarWeek` seguinte. Identificar previsão de circuito, sem garantir convite. **Ver calendário**. |
| 5 · Capitão | **Como vamos jogar?** — “Coach, quero saber quanto da chamada fica comigo no meio do round.” | Manter o IGL ou o substituto escolhido pela função atual, `playerId`, `liberdade` e `estrutura`. **Responder** e **Ver jogador**. |
| 6 · Mesa-redonda do CS | **Primeira coletiva** — “Você assume a FURIA em #4 no VRS. O que a torcida pode esperar?” | Manter `ambicioso`, `pes-no-chao` e `base`, com os três resumos. **Responder**. A entrevista da HLTV continua independente. |

**Contrato de criação.** Estender `InboxSender` e `InboxMessage` em [types.ts](../src/v3/engine/career/types.ts) e a seleção de campos de `InboxDraft` em [shared.ts](../src/v3/engine/career/shared.ts). Adicionar campos opcionais para tipo do informe, destino tipado, `opponentId` e `mapId`. Resolver destinos por uma lista de rotas internas. Não interpretar o assunto para decidir a ação.

`pushInbox` insere no começo, usa `nextSerial` e retém 50 mensagens. Enfileirar em ordem inversa à de leitura, no fluxo de criação depois de `prepareWeek` e da criação do mundo. Emissões só na criação, nunca ao montar ou migrar o componente. Após a abertura no desktop, o exemplo mostra **6 no total, 5 não lidas e 3 pendentes**. No celular, seis não lidas até abrir a carta. Em save antigo, preservar histórico, flags, serial e respostas.

Sem rival, trocar pré-jogo e scout por “Sessão livre para o quinteto” e “Revisão da própria demo”, com fadiga, foco e sessões reais. Sem analista contratado, assinar pelo departamento. Relatórios são registros da semana de envio. Se o veto mudar o mapa, manter o texto e avisar “Relatório da Nuke · mapa atual Mirage”. Direcionar à preparação atual. Preservar `sendWeeklyInbox`, relatórios de olheiro, alertas de caixa e `sendPressConference`. Não gerar seis cartas a cada virada.

<a id="3-elenco"></a>

## 3. Elenco para comparar e escalar

![Elenco no tema claro a 1280 × 800. Os cinco titulares aparecem juntos, seguidos pelo banco e pelos dois prospectos.](manager-fm/elenco.png)

**Leitura em dois passos.** Na tabela, comparar os cinco sem rolar. Na ficha, decidir se o jogador continua, troca de lugar ou recebe uma oferta. Acima da tabela, uma régua de 48 px com força (`F.computeFmTeamRating`), moral dos titulares, química, versão e efeito do patch (`F.clubMetaEdge`). À direita, ocupação do elenco e acessos ao mercado e à prancheta.

### Colunas e hierarquia

Tabela HTML com `caption`, `thead` fixo dentro do contêiner, três `tbody` e títulos `th scope="rowgroup"`. Cabeçalho de 34 px, grupos de 31 px, linhas de 52 px. Separadores horizontais e zebra de 3% da tinta. Usar o filete da sede para orientar o olho até cada novo grupo. As bases abaixo somam 978 px, incluindo padding. Dar a sobra ao nome e ao contrato. Em 1280 × 800, o cenário inicial inteiro cabe até a linha de stickers.

| Coluna | Base | Exibição e origem |
|---|---:|---|
| Foto | 54 px | Retrato de 38 × 38, recorte de estúdio e camisa da organização atual. |
| Jogador | 145 px | `p.nick` com capitalização original em 15/600, abaixo `nationality` ISO e idade em 12 px. Nome completo na ficha. |
| Papel | 100 px | Ícone e badge de texto curto com fundo a 9% da cor. |
| OVR | 48 px | `overall` inteiro em `--orange`. Potencial na ficha. |
| Rtg 2.1 | 73 px | `stats.rating` com duas casas. Nome expandido “Rating 2.1 · estimativa do jogo”. |
| ADR | 55 px | `stats.adr` com uma casa, dano médio por round. |
| KAST | 66 px | `stats.kast` seguido de %. O motor já fornece o percentual, por exemplo 70. |
| Moral | 92 px | Barra de 4–5 px com número à direita. Valor baixo também recebe texto acessível. |
| Forma | 119 px | Cinco marcas W/L de `p.form`, nas mesmas convenções do clube. |
| Mês · Contr. | 128 px | `$15k · 11m` para `salaryK` e `contractMonths`. Expor “US$ 15 mil por mês, 11 meses restantes”. Alertar em ≤ 6 meses. Para empréstimo, semanas até devolução. |
| Ação | 98 px | **Banco**, **Escalar** ou **Promover**. Botão exclusivo com nome do atleta no rótulo acessível. |

**Papéis.** `IGL` em `--orange`, `AWP` em `--ct`, `ENTRY` como Entry em `--tr`, `LURKER` como Lurker em `--green` e `ANCHOR` como Support em `--gray`. Usar `RoleBadgeIcon` com o papel original. Para o quinto papel, escrever “Support · Âncora na defesa” na ficha. É um rótulo de apresentação. Não criar um sexto papel nem sobrescrever `p.role`. Texto e pictograma identificam a função mesmo nas sedes em que dois tons se aproximam.

**Estatísticas.** Seguir a precisão do portal. O rating inicial é gerado pelo jogo. O histórico individual mistura a ficha anterior e o relatório das partidas 3D concluídas. No detalhe explicar a origem. Não atribuir a bo3.gg valores simulados ou recalcular ADR/KAST a partir do placar do assistente.

**Ordem e grupos.** Inicialmente seguir o quinteto, depois os reservas, depois a base. Ordenação por botão em coluna, com `aria-sort`, valor numérico original e desempate por nick. Ordenar dentro de cada grupo, sem mutar `club.players`. O comando **Restaurar ordem** volta à sequência do save.

- **Titulares (5)** filtra `isStarter`. **Banco** contém todo contratado com `!isStarter`. O jogador `academy: true` já no clube recebe a marca “Base” no seu grupo. Não duplicá-lo.
- **Academia** lista `s.academy`, que está fora do limite de `F.MAX_ROSTER`, hoje oito. Sem vínculo ativo exibir “—”. Banco vazio oferece **Buscar reforço**. Academia vazia oferece **Enviar olheiro**. Com elenco cheio, indicar “8/8 · libere uma vaga” e desativar só as ações que precisam dela.
- **Stickers equipados** permanece em painel recolhível após a tabela. Conservar `STICKER_SLOTS`, `owned`, `equipped`, remoção e `F.equipFmSticker`.

### Ficha lateral e ações

| Elenco compacto | Ficha do titular |
|---|---|
| ![Tabela móvel com vistas Geral, Desempenho e Contratos](manager-fm/elenco-390.png) | ![Ficha de FalleN no tema claro com nove atributos, contrato e ações previstas](manager-fm/ficha-390.png) |

Clique na linha ou Enter sobre o botão do nick abre `#carreira/elenco/<playerId>` num painel de 420 px à direita sobre a tabela. A ação da última célula interrompe a propagação. Usar `dialog.sheet.fm-player-sheet` com foco contido, botão de fechar e Esc. Manter a seleção visível atrás do painel e devolver foco ao mesmo atleta após fechar. Sem ID válido, voltar à tabela com aviso. Em 390 px, ficha ocupa a janela inteira. A seta de volta retoma a lista sem perder posição.

1. **Identidade.** Retrato de 168–192 px no desktop e 136 px no celular. Nick, nome quando disponível, bandeira textual ISO, idade, clube, papel, OVR e potencial. Aparar a faixa diagonal de `--wash` atrás da camisa. Reaproveitar [PlayerJerseyPortrait e Logo](../src/v3/components/PlayerJerseyPortrait.tsx), `displayClubId` atual e escudo do save. Respeitar o cache local `/players/*.webp`, origem bo3.gg, tratamento de camisa em transferência e cortes `wide/tall/square`. Manter a silhueta e o aviso de camisa indisponível quando faltarem ativos. Nunca substituir o rosto por outro atleta.
2. **Rendimento.** Rating, ADR, KAST e Impact. Moral, fadiga, forma e `F.playerMetaDelta`. Os nove atributos seguem a ordem de `PlayerAttributes` em uma grade 3 × 3. Mira, reflexo, posicionamento, utilitário, clutch, comunicação, liderança, consistência e mental. Números em mono, título em Sans. Não condensar esses dados em um gráfico sem escala.
3. **Encaixe.** Mostrar “Química do quinteto 62/100” e a função que o jogador ocupa. Para um reserva, mostrar quem sai e a química projetada após a troca, por exemplo `62 → 60`. Hoje só há química coletiva, portanto nenhuma nota individual ou de dupla deve aparecer sem outra fonte.
4. **Contrato.** Salário mensal, meses restantes, multa `buyoutK` e, se houver, dono do passe e `loan.weeksLeft`. Distinguir o valor de multa de uma proposta recebida. Ações ao fim da ficha, sempre alcançáveis com teclado virtual aberto.

| Ação | Comportamento vinculante |
|---|---|
| Mover ao banco / Escalar | Pré-visualizar `F.toggleStarterStatus(s,id)` sem gravar. O motor prioriza a mesma função, depois o melhor reserva ao descer ou o titular de menor OVR ao subir. Exibir entradas e saídas, moral +4/−5 e química −2 com limites. Confirmar uma vez, preservar cinco titulares e revisar posições da prancheta. Sem substituto, explicar “Sem reserva para entrar”. |
| Promover | `F.promoteAcademyProspect` remove o prospecto da base, cria vínculo de 24 meses e o inclui no banco. Exibir custo mensal e ocupação antes de confirmar. Atualizar também o Mercado. Escalar é uma decisão posterior. |
| Renovar contrato | Para atletas próprios, oferecer 12, 24 ou 36 meses, padrão 24. `F.renewalAskK` recalcula a pedida ao trocar prazo. Campo numérico em milhares de USD, mínimo 1. `F.negotiateContractRenewal` mantém aceitação, contraproposta ou recusa e efeito na moral. Exibir `negotiations[0]` com `role="status"` para renovação e agente livre, vinculando a ficha pelo ID. Limpar oferta ao mudar de atleta. |
| Vender · extensão do motor | Abrir a ficha de saída no Mercado com jogador, comprador, oferta, salário liberado e substituto previsto. O comando **Confirmar venda** exige oferta válida. **Cancelar** mantém o save. O botão da prévia representa o estado final dessa extensão. |

**Contrato novo de venda.** Em [market.ts](../src/v3/engine/career/market.ts), criar consulta de compradores elegíveis e um comando de aceite por ID de proposta, reexportados por `fmCareer.ts`. `submitTransferBid` trata aquisição, troca e empréstimo. Reutilizar sua validação de caixa, posse e restrições, com papéis de comprador e vendedor corretos. A regra de preço e interesse dos rivais pertence à simulação de mercado. Mostrar **Sem ofertas** e **Ver mercado** se não houver comprador. Durante a integração, manter disponível a negociação por troca e só habilitar venda quando houver suporte real.

Validar novamente oferta, prazo, comprador, saldo, espaço, empréstimo, ultimato, partida em curso e possibilidade de manter cinco titulares. Se faltar reposição, explicar a restrição. Em uma transação, transferir o atleta, ajustar escalação e caixa dos dois clubes, lançar `TRANSFERENCIA` via `book`, sincronizar folha, registrar `VENDA` no histórico e invalidar ofertas concorrentes. Um segundo aceite do mesmo ID é inócuo. Falha mantém integralmente o estado anterior.

### Tabela em 366 px úteis

Três vistas mutuamente exclusivas no mesmo grupo e posição de leitura. **Geral** reserva 179 px para OVR, Rtg, Moral e ação, deixando o restante para foto, nick, país e função. **Desempenho** troca os números por ADR, KAST e forma. **Contratos** traz salário, prazo e ação. Cada vista mantém o botão do atleta. Usar linhas de 56–60 px, alvo de 44 px na última célula e cabeçalhos abreviados com nomes completos acessíveis. O resumo de força, patch e química fica no detalhe do título. Em nomes longos, truncar só o nick na lista e exibi-lo completo na ficha.

<a id="4-prancheta"></a>

## 4. Tática & Map Pool

![Em 1440 × 900 o treinador organiza a defesa da Nuke e avalia banir Ancient, com os sete mapas e o treino visíveis.](manager-fm/tatica.png)

**Dois trabalhos lado a lado.** Na esquerda, preparar os cinco para um mapa. Na direita, decidir quais mapas treinar e disputar. Na cena acima, a FURIA ensaia o lado CT da Nuke e considera tirar a Ancient, onde a MGLZ tem 68% de domínio contra 55% da FURIA. O placar 0–0 indica que ainda não houve jogo no save.

### Prancheta · 55% da largura

Separar as colunas por 14 px. Em 1280 px, reservar aproximadamente 547 px para a prancheta e 447 para o conjunto de tabelas. Faixa superior com sete seletores de mapa de mesma largura (`Icon name={map.id}` + código), depois nome completo do mapa, **CT / TR** e, quando disponível, **Superior / Inferior**. Abaixo, radar quadrado de até 454 px centrado sobre uma malha de 24 px, legenda do quinteto, **Posições**, ritmo, economia e **Salvar plano**. Permitir rolagem vertical quando faltar altura.

| Código e mapa | ID | Ponto de leitura no radar | Exemplo de plano já disponível |
|---|---|---|---|
| MRG · Mirage | `de_mirage` | Palace, meio e escada | `mirage-exec-a` |
| INF · Inferno | `de_inferno` | Banana, varanda e pit | `inferno-exec-b` |
| D2 · Dust2 | `de_dust2` | Fundo, short e túnel | `dust2-split-a` |
| ANC · Ancient | `de_ancient` | Main A, donut e caverna | `ancient-exec-b` |
| ANB · Anubis | `de_anubis` | Ponte, canal e entradas | `anubis-mid-b` |
| NUK · Nuke | `de_nuke` | Fora, rampa, secret e dois andares | `nuke-secret-b` |
| TRN · Train | `de_train` | Ivy, conector, popdog e radar inferior | `train-pop-a` |

A ordem vem de `ACTIVE_DUTY_MAPS` e `MAP_IDS`. Usar `description` como nota de apoio e `ctBias` apenas como tendência de lado em pontos percentuais. O usuário pode estudar qualquer mapa, inclusive um já banido, sem mexer no confronto.

**Quatro seleções distintas**

| Estado | Efeito do clique | Quando altera a carreira |
|---|---|---|
| `viewMapId` e `side` | Atualizam a prancheta e destacam uma linha do pool. Iniciar no mapa efetivo e no último lado consultado, com CT como padrão de edição. | Só o comando **Salvar plano** grava posições e instruções. O lado de edição não escolhe o lado inicial da partida. |
| `trainingMapId` | O “+” do pool pré-seleciona o mapa do treino e leva ao formulário. | Somente **Treinar** consome a sessão. |
| `vetoCandidateId` | Seleciona a opção no painel de veto e mostra a comparação com o rival. | Somente **Banir [mapa]** ou **Escolher [mapa]** executa o passo. |
| `s.selectedMapId` | É o mapa previsto pelo motor. Exibir marcador de “Mapa da partida”. | Veto concluído ou criação da partida confirma o mapa. Abrir a prancheta nunca deve modificá-lo. |

### Desenho e edição das posições

1. **Base.** Usar o PNG `maps3d/<id>_radar.png` sob um SVG `viewBox="0 0 1000 1000"`, com o mesmo quadrado de referência. [radarPoints.ts](../src/v3/data/radarPoints.ts) fornece `[rx, ry]` normalizados. Um ponto fica em `[1000 × rx, 1000 × ry]`. Somar `dx, dy` de `calloutLabels` apenas à legenda. Usar `import.meta.env.BASE_URL`. Evitar `loadMapAssets` nesta tela porque também baixa a malha 3D.
2. **Camadas.** Ordem visual de baixo para cima, radar, callouts de `MAP_UNIT_POSITIONS`, rotas opcionais de `MAP_TACTICAL_PLANS`, utilitárias, pontos dos cinco, etiquetas interativas. TR em `--tr` com seta contínua e CT em `--ct` com traço de rotação. Cada marcador contém nick, função e posição com linha-guia fina. Contorno contrastante sobre a foto do radar. Deixar as utilitárias e as rotas desligadas até selecionar **Ver execução**.
3. **Quinteto.** Ordenar os titulares de modo estável por `IGL, AWP, ENTRY, LURKER, ANCHOR` como `byRole` no motor. Associar os cinco a `ct[]` ou `tr[]` por índice, gravar personalizações por `playerId`. Cada jogador ocupa um slot próprio, mesmo quando dois têm a mesma função. Na Nuke CT do exemplo, FalleN cobre Heaven, molodoy a garagem, YEKINDAR o Hell, KSCERATO a rampa e yuurih o B.
4. **Edição.** Selecionar um jogador, realçar os landmarks válidos e escolher destino por toque, arraste ou lista em **Posições**. Ajustar ao ponto alcançável mais próximo. Calcular o caminho com `findPath` a partir da base do lado e conferir cada aresta em `MAP_LANES`. A função pode devolver apenas o destino quando não encontra uma rota. Se soltar fora da área válida, restaurar a posição e indicar o motivo. Não teletransportar o marcador para o clique livre. Mostrar “FalleN · Heaven → Rampa” e **Desfazer**. **Restaurar padrão** afeta apenas o mapa e lado em edição.
5. **Colisões.** Na Ancient TR, `MainHall` já recebe dois jogadores. Permitir compartilhar um landmark e oferecer **Trocar posições** como escolha explícita. Para etiquetas próximas, testar quadrantes, manter 8 px de distância e limitar o retângulo à área útil. Se faltar espaço, numerar os pontos e repetir nick, função e callout na legenda clicável. Nunca deslocar a coordenada gravada para resolver uma colisão de texto.
6. **Andares.** Se `hasLowerRadar`, oferecer `_radar_lower.png` e mapa superior. Indicar jogadores do outro piso com seta e linha tracejada, total na legenda e comando de troca de piso. Os pontos 2D não distinguem sozinhos ambientes sobrepostos. Definir uma tabela revisada de andar por landmark para Nuke e Train usando os metadados do mapa. Enquanto faltar classificação, manter o jogador na legenda com localização por nome. Em falha do PNG, oferecer **Tentar novamente** e a lista editável dos cinco.
7. **Salvar.** Usar rascunho por mapa e lado. Troca de aba preserva o rascunho. Sair da tela, avançar ou jogar com alterações abre **Salvar e continuar**, **Descartar** ou **Voltar**. Ao substituir um titular, preservar os quatro IDs restantes e propor ao recém-chegado o slot vago. Avisar “Revisar posição de [nick]”. Nunca deixar uma sexta etiqueta ou ID de jogador vendido.

### Instruções de jogo e ligação com o motor

| Controle | Escolhas e leitura para o treinador | Aplicação técnica proposta |
|---|---|---|
| Ritmo | **Padrão** usa os tempos normais. **Agressivo** antecipa a entrada TR ou a rotação CT. **Lento** segura a execução TR ou aguarda confirmação CT. | Em `startRound`, variar o relógio de execução do próprio TR ou o atraso de rotação do próprio CT. Parâmetros de balanceamento separados, sem bônus fixo de vitória. Com o relógio regressivo, um valor maior para executar significa agir antes. |
| Anti-Strat | Quarta opção de ritmo. Abre o relatório com alvo, confiança e escolhas para rival/mapa. **Ensaiar** confirma uma opção. | Reutilizar `F.openDemoReview` e `F.selectAntiStrat`, além da contra-tática de `F.prepareCounter` quando aplicável. Conferir rival, mapa, semana e seleção. Usar `combinePrep` uma única vez. Fora desse confronto, retornar a Padrão e explicar. |
| Economia | **Agressiva** favorece compra forçada nos rounds de recursos limitados. **Equilibrada** mantém a rotina vigente. **Conservadora** poupa para compra cheia. | Converter a intenção em `RoundOrders.buy[userSide]` por round. Usar `FORCE`, `FULL` e `ECO` segundo saldo e equipamento preservado, respeitando pistol, troca de lado e ordens explícitas. Em `buyByOrder`, ausência de ordem e `FORCE` hoje podem cair na mesma compra. Exigir cenário testável de diferença antes de oferecer as três posturas. |

**O que já funciona.** Treino, domínio do mapa, análise da demo, contra-tática e veto alteram o jogo. `TacticsBoardModal` aplica uma execução em timeout com regras próprias. Selecionar uma posição de pré-jogo não consome timeout. Consultar outro mapa não chama `openDemoReview` automaticamente, pois isso apagaria a escolha de anti-strat da demo anterior.

**O que precisa ser implementado.** A carreira ainda não persiste posições, ritmo, postura econômica ou diretrizes de veto. Incluir `tactics?: FmTactics` com valores iniciais `{ byMap: {}, tags: {} }`. Proposta de extensão opcional de `FmCareerState` em [types.ts](../src/v3/engine/career/types.ts), com mutações puras validadas e exportadas por `fmCareer.ts`.

```ts
type FmSidePlan = {
  assignments: Record<string, string> // ID de titular → landmark
  pace: "PADRAO" | "AGRESSIVO" | "LENTO" | "ANTI_STRAT"
  economy: "AGRESSIVA" | "EQUILIBRADA" | "CONSERVADORA"
  antiStratFor?: { absWeek: number, opponentId: string, optionId: string }
}

type FmTactics = {
  byMap: Partial<Record<MapId, Partial<Record<Side, FmSidePlan>>>>
  tags: Partial<Record<MapId, "PERMABAN" | "PICK" | "CONFORTO" | "NEUTRO">>
}
```

- Em `startFmCareerMatch`, resolver o mapa de fato e copiar os planos validados dos dois lados para a partida **antes do primeiro round**. Em [liveMatch.ts](../src/v3/engine/liveMatch.ts), aplicar na criação e nas viradas automáticas, que também chamam `startRound`. Tomar `m.userSide` como referência a cada round. Usar `setRoute` para o destino inicial do jogador e manter timeout, chamadas rápidas e ordens ao vivo com precedência. Checkpoint e retomada preservam a cópia.
- Sem plano válido, repetir o comportamento e a sequência aleatória anteriores. Deixar Solo e Ultimate Team intactos. O assistente já usa sua função de probabilidade. Até existir modelo de simulação específico para as novas instruções, explicar “Posições, ritmo e economia valem na partida 3D”. Não somar o bônus de um plano de timeout à probabilidade semanal.
- **Critério de entrega.** O plano salvo deve mudar o destino real de um titular no primeiro round e no lado correspondente depois da troca. Registros de teste devem mostrar diferença de tempo e compra em condições elegíveis, sem alterar as ordens do adversário. Controles ainda sem efeito ficam fora da versão jogável até a integração.

### Map Pool & Veto do clube · 45% da largura

**Tabela.** Sete linhas de 44 px. Colunas Mapa, Domínio, V–D, Diretriz e Treino. Ícone do mapa, nome, barra de 4 px com percentual, campanha na temporada, tag editável e sinal “+” com nome “Preparar treino em [mapa]”. Em foco ou seleção mostrar o domínio do adversário e a diferença em pontos percentuais. Sem adversário, manter apenas dados do clube.

- **Domínio** lê `c.mapWinrates[id]`. É a força da organização no mapa, afetada por treino, bootcamp e resultados. **V–D** conta `s.matchHistory` por `season === s.season`, `mapId` e `result`, incluindo jogos delegados. Mostrar 0–0 e “Sem partidas nesta temporada” quando vazio. O histórico tem limite de 200, suficiente para o recorte de 26 semanas.
- **Diretriz.** Sugerir Pick para o melhor domínio, Permaban para o pior, Conforto para os dois melhores restantes e “—” para os outros três. Desempatar pela ordem de `MAP_IDS`. Distinguir sugestão de preferência salva no editor. Com todos empatados, iniciar neutro. Permitir no máximo um Pick prioritário e um Permaban. Ao mudar, indicar qual é substituído. Conforto aceita múltiplos. A diretriz orienta a escolha, sem efetuar bans automáticos. As quatro tags da prévia são exemplos de diretrizes que o treinador salvou.
- **Treino.** Manter **Mapa**, **Utilitária**, **Retake**, **Anti-eco** e **Descanso**. Em `MAPA`, exibir domínio atual, alvo e efeito previsto. Os outros focos usam `targetMapId: null`. Explicar efeitos em fadiga e moral antes de confirmar. `F.canTrainThisWeek` controla a sessão, `F.setWeeklyTraining` a executa. Mostrar o novo domínio ou proficiência, informar “Sessão concluída” e bloquear novo gasto até a próxima semana absoluta. No exemplo, treinar Nuke uma vez leva 68% a 71%.
- **Bootcamp na Europa.** Comando separado por `F.startEuropeBootcamp`. Mostrar `costK`, saldo após pagamento, duração de duas semanas, progresso e espera de oito semanas. Explicar indisponibilidade por caixa, atividade ou espera. Preservar o marco da Jornada Brasil e o efeito nas sete proficiências de mapa.

**Painel de veto.** Aparece com rival e confronto em aberto. Escudos, formato, “Sua vez de banir/escolher”, etapa e histórico. `currentVetoAction` vem de `engine/career.ts`, as mutações de `fmCareer.ts`. Desativar mapas fora de `s.veto.available`, grafar ban riscado, pick com marca e decider com nome. Atribuir `by: TR` ao clube, `CT` ao oponente e `SYS` ao mapa restante. Esses códigos de autoria não indicam o lado inicial.

| Formato | Sequência | O que entra na partida |
|---|---|---|
| BO1 | Ban, ban, ban, ban, ban, ban, decider | O único mapa restante. |
| BO3 | Ban, ban, pick, pick, ban, ban, decider | Mostrar os três mapas na ordem. Hoje a simulação joga somente `pickedMaps[0]`. Identificar o primeiro com “Mapa jogável” e explicar o alcance do formato. |

`F.stepFmVeto(s,id)` executa o passo e a resposta automática do adversário. Anunciar os dois sem agendar um segundo passo. Ao concluir, atualizar mapa, probabilidade, revisão da demo e compatibilidade da preparação. `F.switchFmVetoFormat` zera o veto. Ignorar toque no formato ativo e confirmar o reinício quando já houver ações. Veto iniciado não se confunde com mapa confirmado. Com partida em curso ou encerrada, exibir histórico somente para consulta. Na pausa, substituir o painel por “Sem confronto nesta semana” e manter treino e análise própria.

| Prancheta a 390 × 844 | Regras de interação compacta |
|---|---|
| ![Nuke no celular, com identificação dos cinco titulares e instruções por lado](manager-fm/tatica-390.png) | **Prancheta**, **Map Pool** e **Veto** ocupam a mesma largura em abas locais. Sete botões de mapa de cerca de 52 × 50 px, código embaixo do ícone. Radar de até 364 px. Rótulos de jogador com área de toque de 44 px. **Posições** abre a lista alternativa. Permitir rolar a tela tocando o fundo do radar. Capturar o ponteiro apenas durante arraste deliberado de um marcador. Em Map Pool manter nome e percentual na linha principal e abrir V–D, diretriz e treino no detalhe. No veto, sete botões por código ou grade 4+3 em telas menores. Mostrar o nome completo na confirmação. |

<a id="5-cabine"></a>

## 5. Sistema visual e CSS da cabine

A linguagem continua a dos placares e da transmissão. Barras inclinadas do RTM, cabeçalhos condensados, fundo plano, retratos com camisa real e um único campo de trabalho por função. O azul nas prévias pertence a Copenhague. Ao mudar de sede, a cor de chamada acompanha o clube durante todo o expediente.

### Tokens e contraste

| Função | Escuro | Claro | Aplicação |
|---|---|---|---|
| `--bg` | `#0b0e13` | `#f4f2ec` | Fundo contínuo e intervalos |
| `--panel` | `#121720` | `#fff` | Sidebar, barra, leitor e tabela |
| `--raised` | `#18202c` | `#eeece6` | Grupo, comparativo e botão secundário |
| `--line` | `#2c3543` | `#d4d2ca` | Divisor de 1 px e trilha |
| `--white` / `--gray` | `#f6f7fb` / `#a5b0c1` | `#11161f` / `#48515f` | Conteúdo principal / metadados |
| `--ct` / `--tr` | `#76b4ff` / `#f4be50` | `#164799` / `#885500` | Lados do CS, posições e categorias |
| `--green` | `#57d596` | `#14713f` | Ganho e vitória |
| `--red` / `.bad` | Barra `#ec5148`, texto `#ff726f` | Barra herdada, texto `#a3211b` | Perda, risco e derrota com texto associado |

A tabela documenta os valores existentes. Herdar os tokens de `.rtm`, sem copiar hexadecimais de sede para o Manager. **`--lamp`** preenche o botão primário e recebe a tinta escura `#080b10` usada por `.action`. **`--orange`** colore texto interativo, seleção e foco. Em claro é a mistura escurecida já fornecida pelo CSS. **`--wash`** é o banho de 10% da sede para seleção. **`--accent` e `--secondary`** assinam a marca e os filetes. Evitar texto claro em `--lamp`, sombras de cartões, degradês em cada indicador, contadores circulares, avatares genéricos e ícones de decoração. Reservar transparência para as fotografias, a malha da prancheta e o fundo de diálogos.

| ID da sede | Nome na seleção | Arena | Fonte de `--lamp` |
|---|---|---|---|
| `rio` | Rio de Janeiro | Farmasi Arena | `--accent` |
| `katowice` | Katowice | Spodek Arena | `--accent` |
| `cologne` | Colônia | Lanxess Arena | Ajuste de Colônia em `cabine.css` |
| `copenhagen` | Copenhague | Royal Arena | Ajuste de Copenhague |
| `austin` | Austin | Moody Center | Ajuste de Austin |
| `shanghai` | Xangai | Oriental Sports Center | Ajuste de Xangai |
| `riyadh` | Riad | Boulevard City | `--accent` |
| `malta` | St. Julian’s | Estúdio ESL Malta | Ajuste de Malta |
| `bootcamp` | Online | Estúdio Técnico | Ajuste de bootcamp |

Manter os nove temas de [tournaments.ts](../src/v3/data/tournaments.ts), incluindo o estúdio online. Ordem de resolução visual já usada na raiz, `p.venuePreview → match.venueContext.venueId → F.getCurrentVenueTheme(f).id` na carreira. A opção **Auto** limpa a prévia do perfil e retoma a ordem vigente. Para a sede esportiva real usar `VENUE_THEMES[tournament.venue]`. Selecionar Rio como aparência durante o BLAST de Copenhague não deve mudar o texto do convite nem o adversário.

### Tipografia e acabamentos

| Uso | Fonte | Medida de referência |
|---|---|---|
| Página e assunto | Barlow Condensed, `--display`, 800 | 32/34 px no desktop, 26–29/30 px no celular |
| Clube, seção e agrupamento | Barlow Condensed, 700–800 | 29, 22 e 16 px |
| Corpo e comandos | IBM Plex Sans, `--sans` | 15/23 para a carta, 14/20 para menu, 13/18 para controles, pesos de 400 a 600 |
| Coluna, série, prazo e ranking | IBM Plex Mono, `--mono`, 600 | 11/15 nos rótulos, 12–14 px nos valores, algarismos tabulares |
| Indicador de clube | Barlow Condensed, 700 | 26/26 px e barra de 4 px |

Usar os arquivos locais de `public/fonts`. Caixa alta curta em títulos e códigos. Preservar grafia dos nicks, corpo das cartas e rótulos de ação. Espaçamentos de 4, 8, 12, 16, 20 e 24 px. Raio de 0–2 px, borda de 1 px. Usar o recorte inclinado de 110–115° da marca na abertura de seção. Fotos de arena ficam na seleção e na cobertura do portal. O corpo da caixa precisa manter a atenção nas cartas.

### Contrato de classes

| Componente | Seletores novos em `cabine.css` |
|---|---|
| Estrutura | `.fm-shell`, `.fm-sidebar`, `.fm-club`, `.fm-nav`, `.fm-nav-link`, `.fm-count`, `.fm-tools`, `.fm-topbar`, `.fm-fixture`, `.fm-continue`, `.fm-work`, `.fm-drawer` |
| Caixa | `.fm-home`, `.fm-context`, `.fm-kpis`, `.fm-form`, `.fm-inbox`, `.fm-mail-list`, `.fm-mail-row`, `.fm-reader`, `.fm-impact`, `.fm-choices`, `.fm-wire` |
| Elenco | `.fm-roster`, `.fm-roster-table`, `.fm-group`, `.fm-player`, `.fm-role`, `.fm-morale`, `.fm-player-sheet`, `.fm-attributes` |
| Tática | `.fm-tactics`, `.fm-map-tabs`, `.fm-radar`, `.fm-pin`, `.fm-callout`, `.fm-orders`, `.fm-map-pool`, `.fm-training`, `.fm-veto` |
| Estados | `[aria-current]`, `[aria-pressed]`, `[aria-selected]`, `[data-unread]`, `[data-pending]`, `[data-category]`, `[data-side]`, `[data-role]` e `[data-pane]` sempre no componente pertinente. |

**Base de implementação.** Grade fixa em relação à janela, com `aside` e `main` irmãos. O exemplo mostra a geometria essencial. O drawer usa `dialog.sheet.fm-drawer` fora da grade, dentro de `.rtm`. Em tela compacta, montar o mesmo conteúdo de navegação apenas no drawer.

```css
.rtm .fm-shell {
  --fm-rail: 232px;
  --fm-top: 56px;
  --fm-gap: 14px;
  --fm-gutter: 20px;
  --fm-on-lamp: #080b10;
  display: grid;
  grid-template-columns: var(--fm-rail) minmax(0, 1fr);
  grid-template-rows: calc(var(--fm-top) + env(safe-area-inset-top, 0px)) minmax(0, 1fr);
  block-size: 100dvh;
  color: var(--white);
  background: var(--bg);
}
.fm-sidebar {
  grid-area: 1 / 1 / 3 / 2;
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  background: var(--panel);
  border-inline-end: 1px solid var(--line);
}
.fm-sidebar .fm-nav {
  display: block;
  overflow-y: auto;
  white-space: normal;
}
.fm-topbar {
  grid-area: 1 / 2;
  display: flex;
  align-items: center;
  gap: 16px;
  padding-block-start: env(safe-area-inset-top, 0px);
  padding-inline-start: var(--fm-gutter);
  background: var(--panel);
  box-shadow: inset 0 -1px var(--line);
}
.fm-topbar .fm-continue,
.fm-topbar .fm-continue:hover:enabled {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 184px;
  margin-inline-start: auto;
  min-height: var(--fm-top);
  padding: 0 16px;
  border: 0;
  border-radius: 0;
  background: var(--lamp);
  color: var(--fm-on-lamp);
  font: 800 21px/1 var(--display);
}
.fm-continue .fm-subtitle {
  display: block;
  font: 600 12px/1.15 var(--sans);
  text-transform: none;
}
.fm-shell > main.fm-work {
  grid-area: 2 / 2;
  min-block-size: 0;
  max-width: none;
  margin: 0;
  overflow-y: auto;
  padding: 0 max(var(--fm-gutter), (100% - 1600px) / 2)
    max(16px, env(safe-area-inset-bottom, 0px));
  container: fm-work / inline-size;
}
.fm-home {
  display: grid;
  height: 100%;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
}
.fm-inbox, .fm-tactics {
  display: grid;
  min-block-size: 0;
  grid-template-columns: minmax(0, 36fr) minmax(0, 64fr);
}
.fm-inbox { margin-top: var(--fm-gap); }
.fm-mail-list, .fm-reader {
  min-block-size: 0;
  overflow-y: auto;
  margin: 0;
  background: var(--panel);
  border: 1px solid var(--line);
}
.fm-nav-link[aria-current="page"], .fm-mail-row[aria-current="true"] {
  background: var(--wash);
  box-shadow: inset 3px 0 var(--orange);
}
.fm-roster-table { table-layout: fixed; width: 100%; }
.fm-roster-table thead { position: sticky; top: 0; background: var(--panel); z-index: 1; }
.fm-roster-table .portrait.sm { width: 38px; }
.fm-roster-table :is(td, th)[data-kind="identity"] { text-align: left; }
.fm-tactics { grid-template-columns: minmax(0, 55fr) minmax(0, 45fr); gap: var(--fm-gap); }
.fm-radar { position: relative; width: min(100%, 454px); aspect-ratio: 1; margin: auto; }
.fm-radar > :is(img, svg) { position: absolute; inset: 0; width: 100%; height: 100%; }
.fm-shell :focus-visible { outline: 2px solid var(--orange); outline-offset: -3px; }
.fm-topbar .fm-continue:focus-visible { outline-color: var(--fm-on-lamp); }
@media (width < 1280px) {
  .rtm .fm-shell { --fm-gutter: 16px; grid-template-columns: minmax(0, 1fr); }
  .fm-shell > main.fm-work, .fm-topbar { grid-column: 1; }
  .fm-shell > .fm-sidebar { display: none; }
}
@media (width < 768px) {
  .rtm .fm-shell { --fm-gutter: 12px; }
  .fm-topbar { gap: 6px; padding-inline-start: 0; }
  .fm-topbar .fm-continue, .fm-topbar .fm-continue:hover:enabled {
    flex-basis: 152px;
    padding-inline: 10px;
    font-size: 18px;
  }
  .fm-shell :is(input, select) { font-size: 16px; }
}
@container fm-work (width < 960px) {
  .fm-tactics { grid-template-columns: minmax(0, 1fr); }
}
@container fm-work (width < 820px) {
  .fm-home, .fm-inbox { display: block; height: auto; }
  .fm-mail-list, .fm-reader { overflow: visible; }
  .fm-home[data-pane="reader"] :is(.fm-context, .fm-mail-list, .fm-wire),
  .fm-home[data-pane="list"] .fm-reader { display: none; }
}
@media (max-height: 719px) {
  .fm-sidebar { display: block; overflow-y: auto; }
  .fm-home { height: auto; }
}
```

**Cuidados com a cascata.** O CSS atual estiliza `header` com posição sticky e faixa decorativa, `main` com largura máxima e margem automática, `nav`/`footer` com `nowrap`, `strong` como flex, `section`/`article` com margens e a última célula em laranja. Usar `div.fm-topbar` com nome acessível, um único `main.fm-work` e regras locais para elementos semânticos. Redefinir `h1`, `h2`, `td:last-child` e alinhamento da tabela dentro dos novos componentes. Não sobrescrever `.grid`, `.squadGrid`, `.tabs`, `.paper`, `.arena` ou `.sheet` globalmente. O Mercado ainda usa `.squadGrid.transfers`.

Na versão compacta montar apenas as colunas da vista escolhida. Ocultar os painéis inativos também da ordem de foco. Dar a nomes e linhas de tabela `min-width: 0` e a textos longos `overflow-wrap: anywhere`. Aplicar reticências somente onde o texto completo esteja disponível em leitura ou ficha. Verificar a largura de fato, sem esconder estouro com `overflow-x: hidden` no documento. Preservar áreas seguras laterais e inferiores, inclusive em diálogos.

**Acessibilidade.** Link “Ir para o conteúdo”, H1 único, nomes acessíveis dos botões, texto além da cor, `progress` com nome e valor, `aria-live="polite"` para alterações e foco restaurado após diálogo. Marcas decorativas com `aria-hidden`. Área de toque mínima de 44 × 44 px. Para controle pequeno, ampliar a área sem cobrir o vizinho. Respeitar `prefers-reduced-motion`. Transições de seleção de até 160 ms. Exigir contraste de 4,5:1 em texto normal e 3:1 em ícones essenciais e foco. Verificar também seleção, hover e avisos sobre `--wash`.

<a id="6-entrega"></a>

## 6. Integração e critérios de entrega

### Fluxos que continuam disponíveis

| Fluxo | Contrato de preservação |
|---|---|
| Seleção e retomada | Sem save, abrir seleção. Manter filtros por tier e região, criação de organização com tag e cor, GLOBAL, `#carreira/brasil` e BRASIL_MAJOR com a elegibilidade atual. Cancelar substituição não grava nada. Continuar da Central com partida ativa segue direto a `#carreira/partida`. |
| Calendário | Extrair a régua atual para uma página com a semana destacada e detalhe selecionável. Usar `SEASON_CALENDAR`, `getCalendarWeek`, `getEligibleTournamentsForClub` e `getActiveTournamentForWeek`. Na largura curta, agrupar semanas em linhas de até sete botões, seguidas da agenda. Passado vem de `matchHistory`, presente do confronto, futuro é previsão. Distinguir pausa, RMR, vaga e fases do Major. Mostrar os sete `brazilMilestones` quando existirem, com concluídos e próximo objetivo. Consultar outra semana não avança o relógio. |
| HLTV Vivo | Manter `HltvPortalPanel` com `world={fmWorld(s,set)}` e `base="#carreira/hltv/"`. Preservar `noticias`, `ranking`, `lideres`, `entrevistas`, `torneios`, `pickem`, `celular` e `hall`, incluindo filtros, comentários, respostas, palpites, replays, grafites e stickers. O portal global continua permitindo escolher o mundo de Manager ou Solo. |
| Mercado e olheiros | Manter `MarketPanel` com busca, filtro de função, mais resultados, últimas negociações, compra, troca, empréstimo, agente livre, missões e promoção. Bloqueios reais da diretoria e limite do elenco permanecem no motor. |
| Sala de Demo | Manter `DemoRoomPanel` com sessões, análise de vícios do adversário e do próprio clube, correções, contra-tática, relatório por mapa, calor, opções de anti-strat, patch, comunicações, comissão técnica e veteranos contratáveis. Preservar custos e limites. |
| Diretoria e finanças | Manter `BoardFinancePanel` com risco, pressão, ultimato, metas, prazos, projeção financeira, receitas, folha, extrato e histórico de stickers do Major. Um ultimato oferece atalho direto pelo menu e pela caixa. |
| Bastidor | `BackstageButton` e `PhonePanel` usam a mesma vida do portal. Ler ou responder atualiza ambos os contadores do telefone. Conservar conversas e feed. Ao fechar, retornar à tela que os abriu. |
| Partida 3D | Manter o carregamento sob demanda de `LiveMatchScreen` fora do shell de gestão. Passar `manager`, `home`, `tag`, `life`, áudio, `checkpoint` e `finish` originais. Não ocupar a arena com a sidebar. Preservar placar, HUD, câmeras, POV, replay, REC, voz, chat, killfeed, chamadas rápidas, minijogo e prancheta de timeout. Liquidar a partida pelo caminho atual e voltar a `#carreira/hub` com a coletiva em destaque. |

**Navegação e estado.** Continuar com `#modo/aba/sub`. Subrotas novas sugeridas são `#carreira/tatica/de_nuke`, `#carreira/calendario/1`, `#carreira/inbox/msg-5` e `#carreira/elenco/furia-fallen`. Usar IDs reais codificados, validar a subrota e resolver alias sem empilhar entradas no histórico. `#carreira/partida` sem partida aberta retorna ao início seguro. No shell, restaurar rolagem do contêiner ativo por rota e save, pois o `window.scrollTo` global não move `.fm-work`.

**Persistência.** Manter `FM_SAVE_KEY = "rtm-v3-manager"`, `loadFmCareer`, `saveFmCareer` e o efeito de gravação da raiz. Mensagens, preferências táticas e negócios confirmados pertencem à carreira. Gaveta, seleção, ordenação, rascunho e filtros ficam na interface. Ao substituir save, limpar estado local inclusive se o clube for o mesmo. Normalizar campos opcionais novos antes do retorno antecipado de `migrateFmCareer` em [living.ts](../src/v3/engine/career/living.ts). Aceitar saves com todos os módulos atuais e sem tática. Não recriar o clube, oponentes, caixa, ranking ou mensagens. Se a gravação retornar `false`, informar “Alterações nesta sessão ainda não foram salvas” e oferecer nova tentativa.

### Ordem de implementação

1. Extrair um seletor puro de contexto da semana e um comando único de continuidade. Integrar `FmSidebar` e `FmTopbar` com a raiz, rotas antigas, controles e seleção. Verificar ida e volta do 3D antes de distribuir o conteúdo de `Cabin`.
2. Criar `FmInboxScreen` e `FmCalendarScreen` em `components/career/`, estender os três informes e ligar a leitura, efeitos, links e filtros. Mover resumo do quinteto, notícias e bastidor. Só remover o corpo antigo depois de conferir a tabela de preservação.
3. Refatorar `RosterScreen` em tabela e `FmPlayerSheet`. Compartilhar promoção e renovação com os comandos existentes. Entregar a venda com o fluxo transacional de mercado e testes próprios.
4. Criar `FmTacticsScreen`, `FmMapBoard`, `FmMapPool` e `FmVeto`. Usar primeiro os fluxos de treino, bootcamp e veto existentes. Integrar a persistência e os efeitos de ritmo, posições e compras no motor antes de liberar os novos controles.
5. Validar simultaneamente claro, escuro, sedes e larguras. Repassar seletores globais que ainda usam consultas à janela nos painéis herdados. Aplicar ajustes locais pela largura de `.fm-work`.

### Aceite funcional e visual

| Ensaio reproduzível | Resultado esperado |
|---|---|
| `F.createFmCareer("furia")` em 1440 × 900 | Semana 1/26, BLAST Premier Copenhagen, VRS #4, MGLZ, Nuke prevista, 61% do assistente e 57% do público. Moral 82, química 62, fadiga 19 e diretoria 60. No desenho final, seis cartas e a primeira aberta. |
| Aceitar meta e repetir o comando | 60 → 64 uma única vez. `answered` e `read` verdadeiros, resumo visível, duas pendências restantes. Abrir scout e voltar preserva posição e resposta. |
| Mudar `trovz` para titular | Substitui YEKINDAR por função. Cinco titulares, química 62 → 60, moral individual e ficha atualizadas. A prancheta identifica a vaga alterada. Ordenar por ADR não muda o quinteto. |
| Treinar Nuke e tentar treinar outra vez | 68% → 71% na primeira sessão do cenário inicial. Segunda tentativa não altera o save. Descanso sem mapa em outra semana. Bootcamp consome caixa uma única vez e respeita espera. |
| Estudar Nuke, selecionar e banir Ancient | Na abertura da FURIA em BO1, a CPU bane Anubis. A seleção visual anterior não gasta um passo. Testar BO3, troca de formato, veto incompleto, decider e demo de outro mapa. |
| Jogar, sair, retomar e concluir | Um ID de partida, mesmo round salvo, sem avanço em curso. Uma linha de histórico, uma premiação, um registro de perfil e uma coletiva. Delegar em outro save avança uma semana e não abre o 3D. |
| Semana de pausa, virada de mês e semana 26 | Sem pill de rival fictício nem veto ativo. Sessão semanal continua conforme o motor. Conferir contratos, novas mensagens, temporada seguinte e marcos do Brasil. |
| Save antigo, organização própria e dados parciais | Nenhuma perda de progresso. Sem foto, contrato, reserva, relatório, mensagem ou radar, há explicação e próximo passo pertinente. Verificar também histórico cheio e nomes extensos. |
| 1280 × 720 e 1440 × 900 | Sidebar 232 px, barra 56 px, ação sempre acessível. Todos os cinco titulares identificáveis na primeira dobra. Lista e leitura roláveis independentemente em altura normal. Nenhum segundo cabeçalho. |
| 390 × 844, 375 × 812, 768 × 1024 e 1024 × 768 | Percorrer todas as rotas e painéis, inclusive menu aberto, teclado virtual, leitor, ficha, treino e veto. `document.documentElement.scrollWidth <= document.documentElement.clientWidth`. Sem colunas fora da tela, CTA sobreposto ou botão inalcançável. |
| Nove sedes × dois modos de cor | Alterar tema e arena com uma carta aberta, trocar de página, recarregar e restaurar Auto. Conferir legibilidade, foco, modos de alto zoom, formas W/L, uniformes e silhuetas. Manter a sede esportiva original. |

**Validação desta especificação.** As nove imagens foram renderizadas como composições estáticas em Chrome com as fontes e os recursos locais do jogo. A conferência de largura cobriu 180 combinações de vistas, tamanhos e temas. Foram três vistas de desktop em 1280 × 800 e 1440 × 900, mais quatro vistas móveis em 390 × 844, nas nove sedes e nos dois modos. Nenhuma apresentou rolagem horizontal do documento. O contraste mínimo medido no estudo foi 7,40:1 no texto principal do botão de continuidade e 5,43:1 para a tinta de destaque sobre o painel.

O motor atual foi consultado em memória para conferir o cenário inicial e ações exemplificadas. Os testes de interação, migração, partida 3D e acessibilidade da nova interface fazem parte do aceite futuro. As prévias não exercitam esses fluxos.
