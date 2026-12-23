# GOTV pela engine do CS 1.6

Teste: o mapa, o céu e os corpos da partida são desenhados pelo [Xash3D FWGS](https://github.com/FWGS/xash3d-fwgs), a
reimplementação aberta do motor do CS 1.6, em WebAssembly. A simulação continua sendo a do jogo: a engine só mostra.

- Ligar: abrir a partida com `?gotv=engine`. Desligar: `?gotv=atual`. A escolha fica no navegador.
- Se a engine não subir, a partida segue no renderizador de hoje.

## Como as duas camadas se dividem

| Engine (canvas de baixo) | three.js (canvas de cima) |
|---|---|
| mapa com luz assada, céu, corpos dos jogadores, clarão de tiro e fogo no mapa | mãos e arma, arma na mão dos outros, granadas, fumaça, C4, objetos, horizonte, mira, nomes, contorno pela parede |

A camada de cima leva uma cópia invisível do mapa e dos corpos, que só recorta: objeto atrás da parede some atrás da parede.
A cada quadro a página escreve câmera, ossos e luzes na memória da engine (`src/shared.h` e `src/v3/engine/gotvEngine/protocol.ts`) e
manda ela desenhar. O corpo usa a mesma animação do GOTV atual, osso por osso.

## O que está em cada pasta

- `src/`: cliente e servidor mínimos, em C. `./build.sh` compila para `src/v3/engine/gotvEngine/wasm/` (pede clang e wasm-ld 18).
- `tools/bake.c`: raios de sol e de céu para a luz do mapa. Quem chama é o conversor.
- `scripts/gotv-engine/build-map.ts`: `node scripts/gotv-engine/build-map.ts de_dust2` converte a malha do projeto em
  `public/gotv-engine/maps/de_dust2.bin`. Leva de 3 a 10 minutos por mapa e guarda a luz em `/tmp`. Rodar de novo quando mudar malha,
  materiais (`mapSkins.ts`) ou luz (`mapThemes.ts`) do mapa.
- `lab.html`: só no `npm run dev`. `/gotv-engine/lab.html?map=de_dust2&view=GOTV_FPS&t=22&gotv=engine` para a partida no segundo 22, para
  comparar com `gotv=atual`.

## Licença: ler antes de publicar

A engine é GPL-3.0, e os cabeçalhos dela que vêm do SDK do Half-Life trazem uma cláusula da Valve que limita o uso a fins não comerciais.
Por isso ela **só pode ir para o público com o jogo gratuito.** Hoje `?gotv=engine` só responde em `localhost` e nas prévias de branch da
Vercel (`src/v3/engine/gotvEngine/allowed.ts`); em produção não faz nada. Quando a cobrança sair, `VITE_GOTV_ENGINE=1` no build libera.
Os arquivos vão junto no deploy mesmo desligados, então o melhor é não levar isto para a `master` antes disso. Publicar também pede oferecer o código
destes módulos a quem recebe o binário, como a GPL exige. Nenhum arquivo do Half-Life ou do Counter-Strike é usado além da malha dos mapas
que o projeto já tinha (`CREDITS.md`).
