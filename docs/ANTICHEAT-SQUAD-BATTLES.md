# Anti-cheat do Squad Battles

Vale para o Squad Battles, o único modo offline do Road to Ultimate. Rivals, Weekend Major e UT Draft rodam no servidor `ut-online`, que joga a partida e decide cada round: neles o navegador só manda ordens.

## Quem decide o quê

| Partida | Quem joga | Autoridade do servidor |
| --- | --- | --- |
| Simulação rápida | servidor | total |
| Assistida (3D, com calls e pausas) | navegador | parcial, com limite estatístico |

Na assistida, o servidor decide sozinho: o adversário, a dificuldade, o quinteto, o mapa, a chance do confronto, o prêmio, a sessão de uso único, o teto de 16 partidas por dia e a semana da liga. **O vencedor de cada round ainda vem do navegador.**

## Por que o servidor não refaz a partida

Foi a primeira opção testada, e caiu por três medidas:

- **Custo:** com o mundo 3D, 2,6 a 4,9 s de processador e 220 a 445 MB por partida. A meta era menos de 1 s e menos de 128 MB.
- **Navegadores diferentes:** uma diferença no último bit de `Math.sin`, `Math.exp` ou `Math.hypot`, que varia entre navegadores, trocou o vencedor em 2 de 7 partidas na Nuke. Comparar resultado exato puniria quem jogou limpo no Safari ou no Firefox.
- **Sem o mundo 3D** a partida é leve (130 a 272 ms), mas é outra partida: não serve para conferir a que a pessoa jogou.

## As três camadas

1. **Regras** (`server/ut-battles.ts`): sessão aberta pelo servidor, uso único, elenco travado, tempo mínimo, teto diário e recibo por chave. Repetir o envio devolve o mesmo recibo e não paga de novo.
2. **Coerência do resumo** (`src/v3/engine/ut/battleReport.ts`): cada round passa pelas regras do jogo. Lado, motivo, fim no 13º, prorrogação, mortes e estatísticas precisam fechar.
3. **Sequência da conta** (`src/v3/engine/ut/battleAudit.ts`, novo): as vitórias precisam caber no que os elencos conseguem.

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

**Quanto demora para pegar quem inventa vitória:**

| Chance do confronto | Só vence | Vence 4 em cada 5 |
| --- | --- | --- |
| 3% | 13 partidas | 19 |
| 5% | 17 | 32 |
| 10% | 27 | 74 |
| 20% | 48 | não é pego |
| 35% | 85 | não é pego |

**Custo:** 1,8 ms na primeira conferência de um processo novo, 0,12 ms na mediana e 0,27 ms no p99, com menos de 2 MB a mais de memória.

## O que ainda depende do cliente

- Uma vitória plausível isolada, inventada, passa. Uma partida só não prova nada: 13 a 0 saiu em partida legítima até com 35% de chance.
- Quem inventa vitórias em confrontos parelhos, no ritmo de um jogador perfeito, passa. O ganho dele é o de um jogador perfeito, dentro do teto diário.
- Placar e estatísticas por carta são conferidos por coerência, e não refeitos. Eles mexem no progresso de EVO e nos pontos da liga.

Fechar isso por completo exige rodar a partida assistida no servidor, como no online. O caminho pronto é o próprio `ut-online`, e o custo é uma sala por partida.
