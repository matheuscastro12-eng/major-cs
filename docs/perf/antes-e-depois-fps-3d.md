# Antes e depois

Mesmas condições de `diagnostico-fps-3d.md`: Chrome headless, SwiftShader (**sem placa de vídeo**), máquina dividida com outros trabalhos. Números completos em `antes.json` (`e9afc5e4`) e `depois.json`.

## Custo da placa num quadro congelado (640x360, CPU por quadro)

| Mapa e gráfico | Antes | Depois | |
|---|---:|---:|---|
| Dust2, leve | 9,3 e 11,5 s | 3,5 s | **−63% a −70%** |
| Inferno, leve | 10,9 s | 3,6 s | **−67%** |
| Dust2, alto | 11,1 e 12,9 s | 9,4 s | redução que não dá para separar do ruído |

## Partida inteira, gráfico automático (Dust2, 1280x720, 15 s)

Antes esta máquina sem vídeo abria no alto; agora abre no leve.

| | Antes (4 rodadas) | Depois (3 rodadas) |
|---|---:|---:|
| Quadros por segundo | 0,2 a 0,9 | 1,6 a 1,7 |
| Quadro, mediana | 1,3 a 1,9 s | 0,5 a 0,65 s |
| Quadro, p95 | 6,0 a 11,5 s | 0,83 a 0,87 s |
| Quadro, p99 | 6,0 a 11,5 s | 0,85 a 0,93 s |
| Tempo até a cena | 22 a 28 s | 15 a 18 s |

Com 4 a 25 quadros por rodada, p95 e p99 são quase o pior quadro. Duas das três rodadas de "depois" são de antes do último ajuste, que não mexe no leve além de 2% dos triângulos.

## JavaScript (placa anulada)

Não mudou, e nem era para mudar: média de 2,7 para 2,5 ms por quadro, 50 para 52 quadros por segundo, 25 MB baixados, pico de memória de 69 para 72 MB. Com processador 4x mais lento a média foi de 15,7 para 9,9 ms, mas nada no código explica essa diferença: é a carga da máquina.

## Experimentos que não entraram

- **Profundidade antes do desenho:** 12% mais caro.
- **Detalhe ligado por uniforme**, para aliviar o alto em jogo: não deu para provar ganho sem placa real.
- **Tirar oclusão e poeira quando a placa afoga:** 2%, dentro do ruído.
- **Baixar o multiamostrado de 4 para 2 na abertura:** sem ganho e com suspeita de travar a abertura.
- **Cortar alocações por quadro:** o coletor de lixo leva 0,2% do tempo.
