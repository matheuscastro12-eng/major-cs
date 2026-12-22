# Design log

## 22/12/2026: partida 3D em 1ª pessoa (modo autônomo)
- Pedido: integrar a engine 3D pronta na tela da partida. Não é redesign.
- Composição mantida: placar no topo, faixas TR/CT, killfeed e rodapé de botões, com os tokens e classes de `src/v3/styles/cabine.css`.
- Controles novos (câmera, POV, REC, replay, voz) usam o padrão `footer button` / `.on` que já existe. A legenda do caster usa `--panel` e `--white`.
- Não houve direções, mockups nem referências externas: a sessão rodou sem o Matheus na conversa, e a composição não mudou.
- Antes: `prints-validacao/03-partida-3d-ao-vivo.png`.
- Revisão: 1440, 1100, 900 e 375 abertos no Chrome. Em 900 e 375 nenhum botão de câmera fica coberto e não há rolagem lateral. Zero erro no console.
- Corrigido na revisão: 1ª pessoa escura em lugar coberto (exposição adaptativa), arma lavada, inspeção girando para o lado errado e controles sob o killfeed em tela estreita.
- Não testado: GPU e celular reais (só renderização por software, 2 a 3 quadros por segundo), som ouvido de fato, tema claro.
- `/unslop` não foi rodado: a composição não mudou.

## 22/12/2026: fiação completa da UI, Etapa D1 (modo autônomo)
- Pedido: ligar os engines de carreira, imersão, solo e Ultimate Team na interface. Não é redesign: tokens, fontes, claro/escuro e as 9 cidades continuam os mesmos.
- Sem direções nem mockups para escolha: a sessão rodou sem o Matheus na conversa. As telas novas usam `--panel`, `--line`, `--lamp` e as classes que já existiam; o bloco "Etapa D1" fica no fim de `cabine.css`.
- Navegação: abas por hash (`#modo/aba/sub`). No celular a barra rola até a aba ativa.
- Rostos, camisas e escudos: só `PlayerJerseyPortrait` e `Logo`.
- Partida: HUD embaixo, câmeras e troca rápida à esquerda, killfeed e chat à direita. No celular o killfeed mostra 2 linhas ao lado da troca de jogador e o chat some.
- Revisão: 35 rotas em 1440 escuro e 375 claro sem rolagem lateral; no console, só a recusa de conexão esperada com o servidor da Arena desligado. Medido em 375×812, 1440×800 e 1440×1000: killfeed e chat não cobrem botões, HUD, placar nem a lista de jogadores. As 9 cidades foram trocadas em claro e escuro: contraste do texto e do destaque sempre acima de 5:1.
- Corrigido na revisão: killfeed sobre os botões no celular, HUD quebrando linha, chat atrás da lista de jogadores, nick quebrado no elenco, texto selecionado durante o mini-game, link do perfil para ele mesmo.
- Não testado: GPU e celular reais, som ouvido de fato.
- `/unslop` não foi rodado: a linguagem visual não mudou.
