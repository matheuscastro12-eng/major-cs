# Economia do Road to Ultimate

> **Desde 29/12/2026 vale a economia de temporada**, descrita logo abaixo. O resto do documento conta o ajuste anterior, e os números dele estão superados onde as duas partes divergem.

## Economia de temporada (29/12/2026)

Decisão do Matheus: a nota 90 leva semanas, e não dias, e quem joga muito tem onde gastar. A Carreira não usa nenhum destes números, o Passe Premium não mudou e não há compra com dinheiro real.

| Número | Antes | Agora | Onde |
| --- | --- | --- | --- |
| Moedas iniciais | 85.000 | 25.000 | `STARTING_COINS` |
| Packs (Bronze, Ouro RMR, Major Foil, Lendas BR) | 7.500 / 25.000 / 65.000 / 95.000 | 9.400 / 31.250 / 81.250 / 118.750 | `store.ts` |
| Pack da Seleção | 40.000 | 50.000 | `TOTW_PACK` |
| Compradores do leilão pagam | 50% da tabela | 45% | `HOUSE_PAYS` |
| Peso de cada ponto de nota no sorteio | 1,22 | 1,40 | `PULL` |
| Estoque do mercado por raridade | 52 / 28 / 13 / 5,5 / 1,5 | 72 / 19 / 6,5 / 2 / 0,5 | `market.ts` |
| Squad Battles por vitória | 900 / 1.300 / 1.800 / 2.400 | 750 / 1.100 / 1.550 / 2.050 | `SQUAD_BATTLE_LEVELS` |
| Elencos em destaque, base | 900 | 765 | `featuredPay` |

O preço de tabela da elite (+21% por ponto acima de 82) não mudou.

### O começo do clube

Tudo sai de `src/v3/engine/ut/pacing.ts`. A idade conta em dias UTC desde a criação, no relógio do servidor.

| Dia do clube | Packs por dia | Pack ganho chega | Carta de prêmio chega | Peso da nota | Chance de MVP EVENTO para cima | Elite no mercado |
| --- | --- | --- | --- | --- | --- | --- |
| 1 a 7 | 2 | 1 a cada 2 dias | a partir do dia 10 | 1,80 | 35% da normal | muito rara (1,70) |
| 8 a 14 | 2 | 1 a cada 2 dias | 1 por semana | 1,65 | 45% | rara (1,60) |
| 15 a 21 | 3 | 1 por dia | 1 por semana | 1,50 | 70% | menos comum (1,30) |
| 22 a 42 | 5 | na hora | 1 por semana | 1,40 | normal | 1,15 |
| 43 em diante | 5 | na hora | na hora | 1,40 | normal | 1,15 |

- **O teto do dia** conta pack ganho, guardado, comprado, da oferta e da Seleção. O servidor recusa com `PACK_LIMIT`, sem cobrar. Cápsula não conta.
- **Nada se perde na fila.** O que falta chegar aparece com data em Loja, Estoque.
- **As chances da loja** saem do mesmo pack que vai a sorteio (`packNow`), na fase do dia.
- **Clube de antes da regra** não tem data de criação (`packPace.founded`): fica com moedas, cartas e packs guardados, recebe tudo na hora, tem as chances normais e só respeita o teto de 5 por dia.
- O estado mora em `economy_state.packPace`, sem migration.

### Gastos de fim de jogo

- **Mesa dos Campeões:** com o quinteto em 87 ou mais, 30.000 moedas e duas reservas 86+ (nunca melhores que o titular da função) rendem um Pack Major Foil. Três por semana.
- **Segundo Auge:** EVO de 20.000 moedas para cartas de 85 a 91, +2 de nota em duas etapas. Não aceita Ticket EVO.
- **Coleção Prestígio:** 12 cosméticos de 60 a 100 mil moedas, só visuais.

A simulação de 60 dias usa as mesmas funções e está em `server/ut-economy-sim.testkit.ts`.

Simulação de **1.040 clubes por 8 semanas**, antes e depois do ajuste, com as funções reais do jogo e do servidor (packs, mercado, Squad Battles, Rivals, Weekend Major, Draft, objetivos, passe, DME, EVO). Só o placar é sorteado, pela chance que a tela mostra. A Carreira não usa nenhum destes números.

Para repetir (uns 8 minutos): `npm run ut-economia -- --jogadores 1040 --semanas 8 --processos 5`. O código está em `server/ut-economy-sim.testkit.ts`, e o teste automático, em `server/ut-economy-sim.test.ts`.

**Não há dinheiro real no Ultimate:** o Passe Premium custa moedas do jogo. Por isso a comparação é por tempo de jogo, e não entre grátis e pago.

# O ajuste anterior

## Perfis

| Perfil | Clubes | Ritmo | Partidas por semana |
| --- | --- | --- | --- |
| Casual | 520 | joga 3 dias por semana | 8 |
| Médio | 364 | 5 dias por semana, Weekend Major e um Draft | 34 |
| Hardcore | 104 | todo dia, 16 Squad Battles por dia, 15 jogos no Weekend Major | 189 |
| Negociante | 52 | ritmo médio e 4 horas por dia de compra e revenda | 44 |

## O problema

O dinheiro entrava muito mais rápido do que havia onde gastar. A carta mais cara custava uns 85 mil, e o hardcore juntava 1,1 milhão **por semana**. As causas:

1. Os compradores do leilão pagavam quase o preço de tabela e nunca ficavam sem saldo. Vender carta era a maior fonte de moedas de todos os perfis.
2. Comprar e revender rendia cerca de 500 mil por semana.
3. O Squad Battles pagava até 7.500 por vitória, mais que o dobro do Rivals, que é online.
4. Carta de elite era barata: nota 90 a partir de 6.900 moedas.

## Antes e depois

| Saldo mediano | Semana 1 | Semana 4 | Semana 8 |
| --- | --- | --- | --- |
| Casual, antes | 54 mil | 101 mil | 112 mil |
| Casual, **depois** | 37 mil | 53 mil | **45 mil** |
| Médio, antes | 281 mil | 974 mil | 1,86 milhão |
| Médio, **depois** | 102 mil | 109 mil | **129 mil** |
| Hardcore, antes | 1,3 milhão | 4,6 milhões | 8,8 milhões |
| Hardcore, **depois** | 220 mil | 305 mil | **566 mil** |
| Negociante, antes | 838 mil | 2,2 milhões | 4,1 milhões |
| Negociante, **depois** | 46 mil | 54 mil | **55 mil** |

| Entra e sai por semana, em média | Antes | Depois |
| --- | --- | --- |
| Casual | 159 mil / 153 mil | 71 mil / 75 mil |
| Médio | 693 mil / 472 mil | 366 mil / 359 mil |
| Hardcore | 2 milhões / 909 mil | 1,18 milhão / 1,1 milhão |
| Negociante | 1,93 milhão / 1,42 milhão | 704 mil / 707 mil |

**Travamento: não houve, nem antes nem depois.** Em menos de 1% dos dias jogados falta dinheiro para um pack. Depois do ajuste, a maior espera por uma melhora no quinteto é de 5 dias para o casual mediano e 12 para os 10% mais lentos.

| Dia em que metade já chegou | Nota 85 | Nota 90 | Nota 95 |
| --- | --- | --- | --- |
| Casual, antes → depois | 1 → 4 | 8 → 13 | 24 (65% chegam) → 26 (12% chegam) |
| Médio | 1 → 2 | 3 → 4 | 7 (76%) → 10 (62%) |
| Hardcore | 1 → 1 | 1 → 1 | 2 (81%) → 8 (83%) |

O dia da nota 95 é a mediana só de quem chegou a ela.

## O que mudou

| Número | Antes | Depois |
| --- | --- | --- |
| O que os compradores do leilão pagam por carta sua | 78% a 120% da tabela | metade disso (`HOUSE_PAYS`) |
| Preço de tabela por ponto de nota acima de 82 | +13% | +21% |
| Raridade da nota alta dentro de cada pack | 9% por ponto | 22% por ponto |
| Foil + Lenda por carta, Bronze | 0,5% | 0,25% |
| Foil + Lenda por carta, Ouro RMR | 2,5% | 1,2% |
| Foil + Lenda por carta, Major Foil | 10% | 5% |
| Foil + Lenda por carta, Lendas BR | 30% | 21% |
| Squad Battles por vitória (Amador a Ultimate) | 1.600 / 2.800 / 4.600 / 7.500 | 900 / 1.300 / 1.800 / 2.400 |
| Elencos em destaque, base | 1.500 | 900 |
| Vitória online | 3.500 | 2.500 |
| Derrota online | 900 + 90 por round | 600 + 70 por round |
| Vitória por desistência | prêmio inteiro | pelos rounds jogados |
| Cápsula de Autógrafos | 28% de Holo ou melhor | 22% |

Não mudaram: as 85 mil moedas iniciais, o preço dos packs, o teto de 16 Squad Battles por dia, os prêmios de Rivals, Weekend Major, Draft, passe e objetivos.

A regra da desistência fecha uma brecha: uma segunda conta podia sair no veto e render 3.500 moedas a cada poucos segundos. As chances mostradas na loja saem da mesma conta do sorteio e já refletem os números novos. O formulário de venda sugere o preço que os compradores costumam pagar.

## Desistência em Rivals, Weekend Major e UT Draft

| Situação | Quem ficou | Quem saiu |
| --- | --- | --- |
| Menos de 6 rounds jogados | só as moedas pelos rounds jogados | perde como sempre |
| Outra desistência do mesmo par em 24 h, não importa quem saiu | nada | perde como sempre |
| O par reveza quem sai, em até 7 dias | nada | perde como sempre |
| Qualquer outra | vitória normal, moedas pelos rounds | perde como sempre |

A tabela vale para Rivals e Weekend Major. "Nada" quer dizer: sem pontos, ELO, sequência, metas, passe, missões ou EVO. No Weekend Major a vitória não entra na campanha, mas também não gasta uma das partidas. Seis rounds são metade do primeiro tempo: sair antes disso rende pouco para quem combina, e quem abandona um jogo perdido costuma sair depois.

**Quem saiu não ganha progresso.** Em qualquer desistência, das três filas, quem sai não soma XP do passe, missões, metas da semana, EVO nem o passo "jogar Rivals" da trilha de estreia. O resto é como antes: perde ELO e pontos, zera a sequência, gasta a partida do Weekend Major e encerra a campanha do Draft.

Vale para toda desistência, não só a precoce ou combinada, por três motivos:

- Só com a precoce, bastaria esperar o sexto round para sair e receber.
- O navegador já fazia assim. O servidor somava, e a sincronização devolvia o XP.
- Quem perde jogando até o fim continua recebendo tudo, então ficar sempre compensa.

Cair e não voltar em 45 segundos conta como sair, porque o servidor não distingue os dois. Se a queda foi do servidor, ou se os dois caíram, a partida não conta para ninguém.

**UT Draft.** Quem ficou pagou a entrada e não escolheu ser abandonado. Por isso a vitória dele vale sempre, no veto ou repetida: avança a rodada e soma passe, missões e as moedas pelos rounds jogados, como antes. O que muda é só para quem sai (sem progresso) e a revisão: desistências do par no Draft contam para as marcas abaixo. Elas nunca anulam uma vitória em Rivals ou no Weekend Major.

**Arena antiga (`ut-match-server`).** Aplica as mesmas regras de repetição, revezamento e revisão, sem migration: o histórico (`forfeits`) e a marca (`review`) ficam no JSON de cada conta, na pasta `UT_DATA_DIR`. Três limites:

- Sem `UT_DATA_DIR`, o histórico some ao reiniciar.
- Sem conta da Arena dos dois lados, vale só a regra dos 6 rounds.
- A conta da Arena é anônima, sem e-mail. Quem cria outra começa sem histórico.

Ela também mantém a espera de 10 minutos entre partidas do mesmo par, em que o ELO não muda para ninguém. Para listar as marcas: `jq '.accounts[] | select(.review) | {id, review}' arena-*.json`.

**Revisão.** O servidor marca as duas contas em `economy_state.review`, sem punir ninguém e sem mostrar ao navegador:

- `PAIR`: 3 desistências do par em 14 dias.
- `SWAP`: o par revezou quem saiu em 7 dias.
- `CLOCK`: desistências do par em 3 dias diferentes, em 30 dias, no mesmo horário (meia hora para mais ou para menos).

Uma queda sozinha não marca. Para listar: `SELECT email, economy_state->'review' FROM rtm_ult_clubs WHERE economy_state ? 'review'`.

IP e aparelho não entram: o servidor não os guarda junto da partida, e passar a guardar seria coleta nova. As regras estão em `server/ut-fairplay.ts`.

## O que ainda merece atenção

- **Combinar no UT Draft** ainda rende a quem fica: a entrada paga de cada conta limita, e o par repetido aparece na revisão.
- **O começo é rápido:** o médio chega à nota 90 em 4 dias, e o hardcore no primeiro. As 85 mil moedas iniciais, os packs grátis e as cem cartas de nota 90 ou mais explicam. Numa rodada pequena, começar com 30 mil quase não mudou isso. Alongar pede menos packs grátis ou um catálogo de elite menor, e isso é decisão de produto.
- **O hardcore ainda junta um pouco:** 566 mil na oitava semana, e 1,75 milhão nos 10% mais ricos. Falta um gasto de fim de jogo.
- **Hábitos são suposição:** quantas partidas cada perfil joga, quando compra e quanto vence. Repita a simulação com dados reais algumas semanas depois do lançamento.
- **Conta alimentando conta** ainda rende uma vitória por dia com o mesmo par, se a partida passar de 6 rounds. Usar várias contas diferentes continua possível: as regras abaixo olham pares.
- O mercado é individual, contra a casa. Não há troca entre jogadores, então não há inflação de preço entre eles.
