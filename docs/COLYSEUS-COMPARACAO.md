# Colyseus no online do Road to Ultimate: comparação

**Decisão (29/12/2026): não integrar.** O Colyseus foi mais rápido, mas a maior parte do ganho que o jogador percebe vem do WebSocket, e o repositório já tem um servidor WebSocket próprio. Em capacidade, processador e memória, ele não ganhou. Nenhuma dependência ou código do teste entrou no repositório.

## O que foi comparado

Os três usam o mesmo motor de partida (`server/ut-room.ts`), sem cópia de regras, com 4 processos ou threads de partida.

| Nome | O que é |
| --- | --- |
| Atual | `scripts/ut-online-server.ts`: HTTP, o cliente pergunta cerca de duas vezes por segundo |
| Colyseus | protótipo com Colyseus 0.18 (MIT), WebSocket e Redis local para juntar os processos |
| WebSocket próprio | `server/ut-match-server.mjs`, que já existe no repositório. Serve de controle: separa o ganho do Colyseus do ganho do WebSocket |

Um servidor por vez, na mesma máquina x86 de 8 núcleos, com 45 s medidos por nível. Os jogadores são os de `scripts/ut-online-load.ts`: mesmo veto, freeze, chamadas e pausas, com os mesmos intervalos.

- **Ação:** do envio (veto, compra ou chamada) até a resposta do servidor.
- **Aviso do rival:** de um jogador confirmar a compra até o outro ficar sabendo.

## Carga

Latências em p50 / p95 / p99, em ms. Todos os níveis abaixo abriram todas as salas, com 0 quedas; o atual teve 0 erros de HTTP.

| Salas (jogadores) | Servidor | Ação | Aviso do rival | Núcleos | Memória (RSS) |
| --- | --- | --- | --- | --- | --- |
| 10 (20) | Atual, 44 pedidos/s | 5 / 12 / 18 | 519 / 894 / 894 | 0,25 | 966 MB |
| | Colyseus | 1 / 3 / 5 | 1 / 2 / 2 | 0,25 | 1.272 MB |
| | WebSocket próprio | 1 / 2 / 5 | 1 / 5 / 5 | 0,21 | 1.078 MB |
| 50 (100) | Atual, 223 pedidos/s | 4 / 11 / 16 | 461 / 907 / 961 | 0,86 | 1.449 MB |
| | Colyseus | 1 / 3 / 6 | 0 / 1 / 2 | 0,85 | 1.782 MB |
| | WebSocket próprio | 1 / 16 / 26 | 1 / 11 / 18 | 0,71 | 1.817 MB |
| 100 (200) | Atual, 448 pedidos/s | 5 / 27 / 71 | 451 / 892 / 957 | 1,35 | 1.661 MB |
| | Colyseus | 1 / 3 / 4 | 0 / 2 / 3 | 1,37 | 1.966 MB |
| | WebSocket próprio | 1 / 39 / 48 | 0 / 32 / 46 | 1,31 | 1.915 MB |
| 200 (400) | Atual, 884 pedidos/s | 4 / 14 / 24 | 463 / 914 / 945 | 2,39 | 1.949 MB |
| | Colyseus | 1 / 6 / 17 | 1 / 4 / 11 | 2,86 | 2.070 MB |
| | WebSocket próprio | 9 / 103 / 140 | 16 / 98 / 151 | 2,54 | 2.019 MB |

Mensagens recebidas pelos jogadores, somadas, com 200 salas: 1.969/s no atual, 1.956/s no Colyseus e 1.960/s no WebSocket próprio. Os três fizeram o mesmo trabalho.

A máquina é dividida com outros projetos, e isso pesou em algumas rodadas. Com 100 e 200 salas houve repetição; a tabela mostra a rodada com a máquina mais livre de cada servidor. As outras:

| Rodada fora da tabela | Ação (ms) | Motivo |
| --- | --- | --- |
| Atual, 100 salas | 4 / 20 / 58 | válida, parecida com a da tabela |
| WebSocket próprio, 100 salas | 1 / 40 / 57 | válida, parecida com a da tabela |
| Colyseus, 100 salas | 156 / 4.552 / 5.485 | outro trabalho levou a carga do sistema a 48,9 |
| Atual, 200 salas | 16 / 3.084 / 5.080 | carga do sistema em 13,5 |
| Colyseus, 200 salas | 2 / 89 / 235 | carga do sistema em 12,7 |
| WebSocket próprio, 200 salas | 101 / 759 / 1.092 | carga do sistema em 9,8 |
| Colyseus, 200 salas | sem medida | o servidor caiu por defeito do nosso adaptador, corrigido depois |

## Reconexão

50 salas. Em cada uma, um dos dois jogadores perde a rede três vezes no meio da partida. O tempo conta a partir da volta da rede.

| Rede fora por | Atual | Colyseus | WebSocket próprio |
| --- | --- | --- | --- |
| só o corte | 50 de 50, p50 248 ms, p95 421 ms | 50 de 50, 269 / 279 ms | 50 de 50, 551 / 558 ms |
| 3 s | 50 de 50, 163 / 367 ms | 50 de 50, 83 / 92 ms | 50 de 50, 561 / 569 ms |
| 15 s | 50 de 50, 1.916 / 2.236 ms | 50 de 50, 1.308 / 1.321 ms | 50 de 50, 2.596 / 2.605 ms |

Todos voltaram para a mesma sala, nos três. A diferença de tempo vem do intervalo entre tentativas de cada cliente, não do servidor.

O SDK do Colyseus, no padrão, não reconecta quem caiu com menos de 5 s de sala. Num teste curto, 2 de 4 jogadores ficaram fora por isso. O prazo é configurável.

## Fila

Todos entram na fila de Rivals, com a exigência de conta desligada só no teste.

| Jogadores | Servidor | Pares certos | Espera p50 / p95 |
| --- | --- | --- | --- |
| 100 | Atual | 50 de 50 | 1.355 / 2.455 ms |
| | Colyseus | 50 de 50 | 14 / 156 ms |
| 200 | Atual | 100 de 100 | 1.354 / 2.457 ms |
| | Colyseus | 100 de 100 | 22 / 168 ms |

## Por que não integrar

1. **O ganho que se percebe é do WebSocket.** O aviso do rival cai de cerca de 460 ms para 1 ms no Colyseus, e para 0 a 16 ms no WebSocket próprio (p50). O cliente atual já fala com esse servidor quando `VITE_UT_SERVER_URL` começa com `wss://`.
2. **A capacidade é a mesma.** Os dois atenderam 200 salas. O Colyseus usou de 0 a 20% mais processador e de 6% a 32% mais memória que o atual, já contando o Redis.
3. **A resposta às ações já é rápida.** O p95 do atual ficou entre 11 e 27 ms. O Colyseus fica entre 3 e 6 ms, diferença pequena para compras e chamadas de um jogo de técnico.
4. **O custo é alto.** Exigiria trocar o cliente, manter um Redis para usar mais de um processo e abrir mão da volta rápida para a função da Vercel descrita em `ONLINE-HOSPEDAGEM.md`, que só fala HTTP.
5. **Vercel e Neon não mudam.** O servidor atual já não chama a Vercel durante a partida e só usa o Neon na entrada e no fim.

O que o Colyseus fez melhor que o nosso WebSocket: com 100 salas, o p95 das ações foi 3 ms contra 39 ms. A causa provável, não testada, é que `ut-match-server.mjs` atualiza todas as salas do processo de uma vez, e o Colyseus tem um relógio por sala.

## Se a demora do aviso incomodar

O caminho mais curto é levar WebSocket ao servidor atual, sem o Colyseus. O `ut-match-server.mjs` não serve como está: não tem as filas de Weekend Major e UT Draft e roda num processo só. Aqui ele foi medido em 4 processos separados, sem fila comum.

## O que não foi medido

- ARM (a máquina da Oracle), internet real, HTTPS com proxy e navegador de verdade.
- Gravação de resultado e conferência de conta: o teste rodou sem banco.
- As filas de Weekend Major e UT Draft sob carga; só a de Rivals foi medida.
- O limite de cada servidor: nenhum passou de 200 salas.
- A soma de RSS conta mais de uma vez as páginas divididas entre processos, o que pesa contra o Colyseus e o WebSocket próprio (4 processos) mais do que contra o atual (threads num processo só). Descontando isso, com 200 salas: atual 1.897 MB, Colyseus 1.812 MB, WebSocket próprio 1.783 MB.
