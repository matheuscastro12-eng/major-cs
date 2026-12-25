# Por que a cena 3D ficou travada

Medido em 25/12/2026 sobre `e9afc5e4` (feat/engine), antes de qualquer mudança. O benchmark está em `docs/perf/bench`.

## Condições

- Chrome 157 headless, build de produção sem minificar, 8 núcleos divididos com outros trabalhos (carga de 4 a 28).
- **Não há placa de vídeo nesta máquina.** Quem desenha é o SwiftShader, no processador. Ele exagera o custo por pixel e do multiamostrado e não mostra o ganho de pular conta com `if`. Vale para comparar versões, não para prever quadros por segundo numa placa real.
- Custo da placa = tempo de CPU do processo de vídeo do Chrome num quadro congelado (Dust2, mesma câmera, 640x360). O relógio comum foi descartado porque varia com a carga; este varia uns 15%.
- Custo de JavaScript = partida real de 20 s a 1280x720 com os desenhos anulados.

## O que se mediu

| Versão (alto, quadro congelado) | CPU da placa por quadro | Desenhos | Triângulos | Carga até a cena |
|---|---:|---:|---:|---:|
| `04ba660b`, antes da luz e do cenário novos (24/12) | 6,9 s | 112 | 301 mil | 5,7 s |
| `5d7975a4`, antes da roupa, do escudo e do contorno (25/12) | 10,6 s | 269 | 614 mil | 15,7 s |
| `e9afc5e4`, atual | 11,1 a 12,9 s | 270 | 601 mil | 19,8 s |
| `e9afc5e4` no gráfico **leve** | 9,3 a 11,5 s | 251 | 574 mil | 15,2 s |

A versão de 24/12 não tem o pós-processamento nem o seletor de qualidade; o benchmark usou substitutos vazios no lugar.

Desenho só do mundo, tirando uma parte por vez (alto, 3 rodadas, total de uns 12 s):

| Sem… | Muda |
|---|---:|
| sombreador (cor lisa) | −87% |
| multiamostragem 4x | −53% |
| malha do mapa | −40% |
| cenário modelado | −32% |
| terreno, horizonte e telhados | −30% |
| luzes apagadas (1 rodada) | −7% |
| bonecos e armas | −3% |
| raio X | até −4%, dentro do ruído |
| folhagem | nada |

Desenhar a profundidade antes, para não pintar por baixo, custou 12% a mais. A ideia foi descartada.

JavaScript na partida real (média 2,7 ms por quadro, p95 5,6, p99 10,7): 188 desenhos, 497 mil triângulos, 50 quadros por segundo. Com o processador 4x mais lento a média vai a 15,7 ms e o p95 a 54 ms, com 30 quadros por segundo. O tempo está espalhado entre as matrizes e a lista de desenho do three; o coletor de lixo leva 0,2% do tempo. React e layout, menos de 1,5%. Memória: pico de 69 MB.

## Causa raiz, por impacto

1. **Cada pixel do cenário ficou caro demais.** O lote de 24/12 (`7f434166` e `34b16849`) trouxe luz assada, fotos com relevo, reboco, sujeira e areia calculados em cada ponto. O multiamostrado 4x encarece a conta. O número de triângulos dobrou.
2. **O gráfico leve não aliviava.** Ele tirava o pós e parte da resolução, mas usava o mesmo sombreador do cenário: custo igual ao do alto. Quem trocava para "leve" não ganhava quase nada.
3. **O automático não reconhecia placa fraca.** Só "HD/UHD Graphics" abria leve. Iris Xe, Radeon embutida, celular e até máquina sem vídeo abriam no alto.
4. **Sem saída quando a placa afogava.** O governador só baixava resolução. No fim mostrava um botão, e a partida seguinte abria no alto de novo.
5. **Luz apagada custava como acesa.** Sol, contraluz e cinco luzes de ponto eram calculados inteiros em cada pixel.

## O que não é a causa

- **O contorno por jogador, a faixa do clube e o CT no escuro** (lote de 25/12): o custo do quadro ficou dentro do ruído, e os triângulos caíram.
- Alocação por quadro, React, tamanho dos arquivos (25 MB já abertos) e sombra do mapa, que é desenhada uma vez só.

## Como repetir

```
BENCH_OUT=/tmp/antes npx vite build -c docs/perf/bench/vite.config.ts
node docs/perf/bench/run.mjs /tmp/antes /tmp/antes.json quadro,quadro-baixo,tela-cpu
```

Os números depois da correção estão em `antes-e-depois-fps-3d.md`.

`BENCH_SRC=<outra árvore>` mede outro commit com o mesmo benchmark.
