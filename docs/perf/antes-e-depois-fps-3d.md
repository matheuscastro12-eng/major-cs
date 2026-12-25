# Antes e depois

Mesmas condições de `diagnostico-fps-3d.md`: Chrome headless, SwiftShader (**sem placa de vídeo**), máquina dividida com outros trabalhos. Números completos em `antes.json` (`e9afc5e4`) e `depois.json`.

## Custo da placa num quadro congelado (640x360, CPU por quadro)

| Mapa e gráfico | Antes | Depois | |
|---|---:|---:|---|
| Dust2, leve | 9,3 e 11,5 s | 3,5 s | **−63% a −70%** |
| Inferno, leve | 10,9 s | 3,6 s | **−67%** |
| Dust2, alto | 11,1 e 12,9 s | 9,4 s | redução que não dá para separar do ruído |

## O leve contra o alto nos outros mapas (depois)

| Mapa | Alto | Leve |
|---|---:|---:|
| Train | 18,5 s | 3,5 s |
| Nuke | 4,6 s | 1,7 s |
| Mirage | 10,9 s | 3,8 s |
| Ancient | 8,6 s | 3,8 s |
| Anubis | 10,0 s | 3,5 s |
| Dust2 sem a luz assada | 10,1 s | 3,4 s |

Uma rodada cada. Todos os shaders compilaram, conferido com `BENCH_QUERY="&check=1"`.

## Partida inteira, gráfico automático (Dust2, 1280x720, 15 s)

Antes esta máquina sem vídeo abria no alto; agora abre no leve.

| | Antes (4 rodadas) | Depois (3 rodadas) |
|---|---:|---:|
| Quadros por segundo | 0,2 a 0,9 | 1,3 a 1,6 |
| Quadro, mediana | 1,3 a 1,9 s | 0,53 a 0,6 s |
| Quadro, p95 | 6,0 a 11,5 s | 0,85 a 1,5 s |
| Quadro, p99 | 6,0 a 11,5 s | 0,93 a 1,5 s |
| Tempo até a cena | 22 a 28 s | 15 a 16 s |

Com 4 a 25 quadros por rodada, p95 e p99 são quase o pior quadro. Quando a placa se diz boa e não aguenta (nome trocado de propósito), a cena é montada duas vezes: 48 s até abrir, contra 15 s.

## JavaScript (placa anulada)

Não mudou, e nem era para mudar: média de 2,7 para 2,5 ms por quadro, 50 para 52 quadros por segundo, 25 MB baixados, pico de memória de 69 para 72 MB. Com processador 4x mais lento a média foi de 15,7 para 9,9 ms, mas nada no código explica essa diferença: é a carga da máquina.

## Experimentos que não entraram

- **Profundidade antes do desenho:** 12% mais caro.
- **Detalhe ligado por uniforme**, para aliviar o alto em jogo: não deu para provar ganho sem placa real.
- **Tirar oclusão e poeira quando a placa afoga:** 2%, dentro do ruído.
- **Baixar o multiamostrado de 4 para 2 na abertura:** sem ganho e com suspeita de travar a abertura.
- **Cortar alocações por quadro:** o coletor de lixo leva 0,2% do tempo.
