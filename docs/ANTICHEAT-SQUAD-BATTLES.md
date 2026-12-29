# Anti-cheat do Squad Battles

Vale para o Squad Battles, o único modo offline do Road to Ultimate. Rivals, Weekend Major e UT Draft rodam no servidor `ut-online`, que joga a partida e decide cada round: neles o navegador só manda ordens.

## Quem decide o quê

| Partida | Quem joga | Quem decide o placar |
| --- | --- | --- |
| Simulação rápida | servidor | servidor |
| Assistida (3D, com calls e pausas) | navegador, ao vivo | servidor, que refaz a partida inteira |

Na assistida, o navegador **não manda mais resultado que valha**. Ele manda as decisões da pessoa, e o servidor chega sozinho ao vencedor de cada round, às estatísticas e ao prêmio.

## Como o servidor refaz a partida

A partida é uma conta: estado inicial + decisões + número de passos. Com as mesmas entradas, o resultado é o mesmo.

1. **Abertura** (`sb-start-match`). O servidor monta a partida com uma semente que ele sorteia, guarda a cópia dele em `economy_state` e manda a outra ao navegador. Trocar a semente ou o elenco no navegador não muda a cópia do servidor.
2. **Durante o jogo** (`src/v3/engine/proof.ts`). Calls, planos, pausas, ordens, decisões do banco, orientações, mini-games e a troca entre 3D e minimapa ficam registrados com o passo em que aconteceram. Pausar ou trocar a velocidade não muda nada: a engine anda sempre em passos de 0,1 s.
3. **Registro** (`sb-record-match`, `src/v3/engine/matchReplay.ts`). O servidor joga de novo a partir da cópia dele, com a mesma engine. Decisão impossível, fora de hora ou de ordem é recusada (`BAD_PROOF`).
4. **Pagamento.** Vale o placar do servidor. Se o navegador mostrou outro, a tela avisa e mostra o certo; ninguém é punido por isso, só um contador interno sobe (`sbDrift`).

Uma vitória inventada, mesmo com placar plausível, vira o placar que aquelas decisões dão. Repetir o envio devolve o mesmo recibo e não paga de novo.

### Mini-game

O navegador não manda mais nota. Ele manda o gesto: onde e quando a pessoa tocou, quanto segurou, ou onde o dedo estava em cada bala do spray. O servidor:

1. confere se o clutch estava aberto naquele passo;
2. remonta o desafio, que sai do id da partida, do round, do jogador, da vida dele e da C4;
3. calcula a nota com `scorePlay`, a mesma função e os mesmos números que a tela usou.

Nota inventada não tem onde entrar, e gesto de outro round erra este. Quem joga limpo recebe exatamente a nota que viu, porque a tela já usa os números arredondados (1 ms e 1/10.000 da tela). Comparado com a conta antiga, sem arredondar, 59 de 42.000 gestos sorteados (0,14%) mudaram de faixa, para mais ou para menos: só os que estavam em cima da linha.

**Limites do que um gesto pode fazer:** até 4 mini-games por mapa, um por round, só no clutch oferecido. Um flick vale no máximo 1 abate, um spray 2, a pop-flash 12 pontos na força do round, e o defuse desarma a C4. O teto da sequência da conta já supõe quem acerta todos.

**Tempo:** a partida para enquanto o mini-game está aberto, então a duração dos gestos soma no tempo mínimo antes do registro. Se faltar, o navegador espera e repete. Ninguém perde a partida por isso.

Não há regra contra gesto "bom demais": ela pegaria gente que joga muito bem, e uma ferramenta só precisaria tremer um pouco para passar.

### O que impedia isso antes, e como foi resolvido

| Problema medido | Solução |
| --- | --- |
| `Math.sin`, `Math.exp` e `Math.hypot` mudam no último bit entre navegadores, e isso trocava o vencedor de parte das partidas | `src/v3/engine/exact.ts` faz essas contas só com operações que o padrão obriga a serem iguais. O teste roda o "navegador" com um `Math` alterado de propósito, e o placar bate |
| 2,6 a 4,9 s de processador por partida | A conferência para no fim de um round, guarda onde parou e segue no pedido seguinte |
| Sem o mundo 3D é outra partida | O servidor carrega o mesmo mundo do mapa e segue o registro de quando ele estava na tela |

### Custo medido

| | Mirage | Nuke |
| --- | --- | --- |
| Processador no total | 4,8 s | 3,7 s |
| Pedidos | 7 | 6 |
| Pior pedido | menos de 1 s, com a carga do mapa | menos de 1 s |
| Memória do processo | 367 a 430 MB | 367 a 430 MB |

A memória não cresce com o uso: em 9 conferências seguidas no mesmo processo (58 pedidos), ela ficou entre 404 e 433 MB.

No Chrome, com a função recém-iniciada e a máquina ocupada pela suíte de testes, uma prorrogação de 29 rounds levou 13 pedidos e 9,4 s de processador. O primeiro pedido, que carrega o mapa, gastou 1,5 s; os outros, de 0,5 a 0,85 s.

**A meta de menos de 1 s vale por pedido, não por partida, e o primeiro pedido de uma função fria pode passar dela.** O total costuma ficar entre 3 e 7 s, e a memória é a do mapa 3D carregado. Para isso não virar ataque, a conta abre no máximo 24 partidas assistidas por dia e recebe por 16. Só quem jogou até o fim pede conferência.

### Versão da engine

Navegador e servidor precisam da mesma simulação. `ENGINE_REV` viaja na abertura. Mudou a engine de um jeito que altera partidas? A partida de referência em `server/ut-battles.test.ts` falha e pede para subir o número. Quem estava com a página antiga recebe um aviso para recarregar, e o adversário continua disponível.

## As duas camadas em volta

1. **Regras** (`server/ut-battles.ts`): sessão de uso único, elenco travado, tempo mínimo, tetos diários e recibo por chave.
2. **Sequência da conta** (`src/v3/engine/ut/battleAudit.ts`): as vitórias precisam caber no que os elencos conseguem. Agora ela olha placares do próprio servidor, e serve contra quem usa uma ferramenta para jogar.

## Como a sequência funciona

Na abertura, o servidor calcula a chance do confronto com a mesma função da tela e a guarda na sessão. No registro, ele compara o resultado com um **teto**: a chance de vitória de quem acerta todas as chamadas, perguntas, decisões do banco e minigames, com folga.

Cada vitória acima do teto multiplica a marca da conta; cada derrota a derruba; ela nunca desce de 1. Ao chegar a 1.000.000, a partida assistida fecha (`SB_REVIEW`) até a pessoa jogar 5 simulações rápidas, que são do servidor. A segunda revisão pede 10, depois 20, até 80. Nada é apagado, nenhuma moeda é tirada, e a partida que fechou a sequência ainda paga: a recusa sempre vem antes de jogar.

Confronto em que o teto passa de 90% não conta: ganhar sendo favorito não diz nada.

A marca e a chance ficam em `economy_state` e **não** vão para o navegador. Nenhuma migration é necessária.

## Números

**Calibração:** 1.539 partidas legítimas nas duas engines (3D e corredor), com quem acerta tudo e com quem só assiste. O resumo por faixa está em `battleAudit.calibration.json`, e o teste falha se o teto deixar de cobrir alguma faixa que conta.

| Chance na tela | Quem acerta tudo venceu (3D) | Teto médio |
| --- | --- | --- |
| até 3% | 15% (34 partidas) | 20% |
| 3 a 5% | 18% (44) | 31% |
| 5 a 10% | 32% (82) | 43% |
| 10 a 20% | 40% (154) | 61% |
| 20 a 35% | 48% (27) | 74% |
| 35 a 50% | 83% (42) | 84% |

**Falso positivo:** 0 em 100.000 contas simuladas, com 600 partidas cada, todas no ritmo de quem acerta tudo. Para quem joga exatamente no teto, a conta garante em média 1 milhão de partidas ou mais até um alarme por azar: com 16 por dia, mais de 170 anos.

Esse zero vale para as taxas medidas. A faixa de 35 a 50% é a de menor folga: 42 partidas em 3D, 83% de vitórias contra um teto de 84%. Alguém que acertasse absolutamente tudo e vencesse 92% ali chegaria à revisão, em média, depois de uns 800 jogos, e sairia dela com 5 simulações rápidas. Vale recalibrar essa faixa com partidas reais depois do lançamento.

**Quanto demora para pegar quem vence acima do possível:**

| Chance do confronto | Só vence | Vence 4 em cada 5 |
| --- | --- | --- |
| 3% | 13 partidas | 19 |
| 5% | 17 | 32 |
| 10% | 27 | 74 |
| 20% | 48 | não é pego |
| 35% | 85 | não é pego |

**Custo da sequência:** 1,8 ms na primeira conferência de um processo novo, 0,12 ms na mediana e 0,27 ms no p99, com menos de 2 MB a mais de memória.

## O que ainda depende do cliente

- **Gesto do mini-game:** a nota é do servidor, mas o gesto vem do navegador. Uma ferramenta que conhece o desafio pode montar um gesto perfeito, ou dizer que jogou no toque, que tem janela maior. O ganho máximo está em "Mini-game", acima.
- **Partida jogada por ferramenta:** quem extrai a semente pode testar decisões fora do jogo até achar uma sequência vencedora e mandar essa. A partida é válida, só não foi jogada por uma pessoa. A sequência da conta e o teto diário limitam o ganho.
- **Largar uma partida que vai mal:** dá para abandonar e abrir outra, com sorteio novo, até 24 aberturas por dia.

Fechar esses pontos exige esconder o futuro do navegador, ou seja, jogar a partida round a round no servidor, como o `ut-online` faz.
