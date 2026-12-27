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

## 22/12/2026: Onda 4, Parte 1 · fontes, retratos e Manager (modo autônomo)
- Direção: `design/wave4-polish-spec.md` §1 a 3, pedida pelo Matheus. A troca de fonte (Plex por Inter e Barlow Condensed) está nesse pedido. A composição do Manager foi mantida; não houve novas direções nem mockups.
- Antes: `/workspace/rtm-v3-screenshots-wave3/`.
- Fontes: Inter 400–700 e Barlow Condensed 500–800 (latin e latin-ext com `unicode-range`). Nenhum elemento renderiza em Plex ou monoespaçada. 111 e 888 medem a mesma largura nas duas famílias.
- Superfícies frias nos dois temas. Dentro do Manager o destaque é o azul da spec; a cor da arena segue valendo fora dele.
- Retratos: sem foto própria, com imagem em erro ou carregando, entra o SVG de `AcademyPortraitSvg.tsx`. Os traços vêm só do nick (`rtm-face-v1`), a camisa vem do clube.
- Inbox: uma faixa de partida e um CTA; efeitos previstos dentro de cada resposta; ações fixas no rodapé da leitura.
- Tática: recorte por mapa e piso, discos de 22 px, colisão em anel com linha até o ponto real, etiqueta só no selecionado. Treino mostra o efeito e pede confirmação.
- Revisão: Inbox, Elenco e Tática em 1440, 1280, 900, 390 e 320, sem rolagem lateral e sem erro no console.
- Não testado: celular e leitor de tela reais, partida 3D (fora desta parte). `/unslop` não foi rodado.

## 22/12/2026: Onda 4, Parte 2 · armas, materiais e transmissão (modo autônomo)
- Direção: `design/wave4-polish-spec.md` §4 e 5, pedida pelo Matheus. Sem novas direções nem mockups.
- Armas e braços: `node scripts/generate-weapon-glbs.mjs` gera os `.glb` do mesmo desenho que serve de reserva síncrona. Enquadramento por arma, `viewmodel_fov` 68, mira livre.
- Mapas: fotos PBR da Poly Haven (CC0), tingidas pela cor de cada mapa e no tamanho real em metros. Reflexos do céu HDR. Sem rede, vale a textura procedural.
- Sombra: `PCFShadowMap`. O three r188 removeu `PCFSoftShadowMap` e troca por ele.
- HUD: cena em tela cheia, placar no topo, radar no lugar do chat, times nas laterais, K/D real, uma barra de controles que recolhe em 3 s. Escuro nos dois temas.
- Radar: lê as posições da própria cena, então vale no replay. Nuke e Train trocam de piso.
- Diferenças da spec: radar de 196 px (pedido do Matheus, a spec dizia 220) e fumaça em partículas, não em volume por raio.
- Revisão: 1440×900, 1100×720, 844×390 e 390×844 em Mirage, Dust2, Inferno, Nuke e Train.
- Não testado: placa de vídeo e celular reais (as capturas saíram de renderização por CPU), tempo de quadro, Ancient e Anubis, partida online. `/unslop` não foi rodado.

## 22/12/2026: Manager FM · Visão Geral, Avançar por dias e simulação rápida
- Direção: `ASTRA-FM-OVERVIEW-SPEC.md` e pedido do Matheus durante a sessão: o GPT-6.3 Astra (xhigh, sem fast) imagina e faz a Visão Geral, a simulação rápida em pop-up e as telas do mesmo fluxo. Sem rodada de mockups: o pedido era fazer.
- Autoria: motor de dias, controlador do Avançar, rotas, traduções e primeira versão das telas por Claude Opus 5.6. Composição visual atual, pop-up da simulação e relatório de rounds pelo Astra. Os créditos do Codex acabaram na etapa de testes dele; o Opus terminou os testes, revisou e corrigiu.
- Composição: foto do mapa atrás do confronto, régua da semana no topo, barra de estimativa entre os clubes, moral em segmentos, retratos grandes no pré-jogo e vitórias por mapa lado a lado. Tokens, fontes e temas por sede continuam os mesmos.
- Simulação: o resultado é o mesmo da delegação e é salvo antes do primeiro round. O motor da delegação só decide placar e estatísticas; a ordem dos rounds é reconstituída do placar por seed, e a tela diz isso.
- Corrigido na revisão: rating quebrando linha em 390, sublinha do botão cortada, logo passando do quadro, troféu sobre o texto na chave, "Sem participação" em Major que ainda não abriu, foco perdido depois de responder e simulação que não abria no modo "só nesta sessão".
- Revisão: 1440×900, 1280×800 e 390×844 sem rolagem lateral e sem erro no console; contraste medido em 9 sedes, claro e escuro, sem falha; alvos de 44 px no celular. Venda, adiamento, recarga, delegação, veto, Espaço, Esc e Enter exercidos no navegador.
- `/unslop`: ok. Exceções do sistema: títulos em caixa alta e peso 800.
- Não testado: celular e leitor de tela reais, zoom de 200%.
- Barra lateral (pedido do Matheus na mesma sessão, feita pelo Opus porque os créditos do Astra acabaram): 13 destinos em quatro grupos (semana, Time, Clube, Mundo), clube em bloco compacto, sede, tema, som, idioma e perfil numa linha de ícones, Novo Save no menu do logo. Em 1280×800 tudo aparece sem rolar; antes a lista cortava no oitavo item em 1440×900.

## 26/12/2026: carreiras salvas, limite do plano e parada da temporada 2 (modo autônomo)
- Pedido: até cinco carreiras lado a lado, com o limite de cada plano à vista, e a recuperação do save que não abriu. Não é redesign: fontes, tokens, botões e a barra/miolo/rodapé da escolha de clube ficam como estão.
- Público e uso: quem já joga e volta para trocar de história. A primeira coisa a ver é qual carreira está aberta e onde cada uma parou.
- Composição: uma coluna larga de fichas, uma por carreira, e ao lado a coluna do plano. A ficha tem o escudo no tamanho da análise do elenco, o nome em Barlow e a régua das 26 semanas, que é o mesmo jeito de contar tempo da Visão Geral. Os números (ranking, caixa, títulos, último acesso) ficam em linha, sem cartões dentro de cartões.
- O plano é uma tabela de duas colunas, grátis e vitalícia, com o preço do servidor e um botão só. A linha das temporadas só aparece quando a trava está ligada: a tela não promete limite que não existe.
- Apagar pergunta no mesmo lugar, com o nome e a semana da carreira, e o botão que confirma não ouve o segundo clique de um duplo.
- Direções descartadas, sem código: grade de cinco cartões iguais (vaga vazia pesa tanto quanto carreira) e uma gaveta por cima do jogo (não cabe a recuperação).
- Estados: nenhuma carreira, uma, cinco, partida aberta, sem espaço, save que não abriu, conta fora do ar, renomeando e apagando.
- Movimento: só o que a tela de escolha já tem; nada novo.
- Revisão: dez cenas em 1280×800, 1440×900 e 390×844, claro e escuro, sem rolagem lateral, sem erro no console e com o contraste do texto medido acima de 4,5:1 (3:1 nos títulos grandes). A foto da parada da temporada 2 não entra nessa conta: lá os números ficam sobre um fundo escuro próprio.
- Corrigido na revisão: linhas e molduras herdadas dentro da lista, régua das semanas em pontos soltos, preço que não aparecia quando se chegava direto na tela, "Sem limite" encostado no número ao lado e números da temporada sobre a foto.
- `/unslop` não foi rodado como passo à parte: a linguagem visual não mudou.
- Não testado: celular e leitor de tela reais.

## 26/12/2026: sala com um amigo, `/online?sala=CODIGO` (modo autônomo)
- Pedido: a tela da carreira a dois, no padrão da v3. Não é redesign: fontes, tokens, botões, tabelas e claro/escuro são os de `cabine.css`, e nenhuma tela da carreira solo mudou.
- Público e uso: duas pessoas que jogam em horas diferentes, muitas vezes pelo link do WhatsApp no celular. A primeira coisa a ver é de quem é a vez: quem já deu Pronto, quem falta e até quando.
- Composição: os dois clubes frente a frente no topo, em toda a tela, com a semana no meio; o comando da semana fica fixo no rodapé, como na escolha de clube. O miolo tem cinco abas: Semana, Elenco, Mercado, Amigo e Clássico.
- Direções descartadas, sem código: uma barra lateral igual à do Manager (faria a sala parecer a carreira solo com menos telas) e um painel de cartões iguais (dá o mesmo peso ao Pronto e ao treino).
- Estados: sem código, sala que não existe, sala cheia, esperando o amigo, minha vez, vez do amigo, prazo vencido, sem conexão, recusa do servidor, listas vazias e semana virada pelo assistente.
- Movimento: só a transição de cor que os botões já têm.
- Idiomas: português e inglês. Os outros oito mostram o inglês até a tradução.
- Revisão: os dois técnicos jogando de verdade no navegador, contra um Postgres em memória, em 1440×900 e 390×844, claro e escuro, sem rolagem lateral e sem erro no console. O contraste de todo texto à vista nas cinco abas foi medido nos dois temas: nada abaixo de 4,5:1.
- Corrigido na revisão: ponto solto no placar do Clássico, coluna do contrato colada na anterior, números desalinhados e última aba cortada no celular, caixas de seleção na cor da sede e campo do código escondido depois dos 160 clubes.
- `/unslop`: ok, em modo polimento. Achados e corrigidos: preço e salário que mudavam de coluna a cada ficha do mercado no celular, botões colados nos números das fichas, "O assistente decide" cortado nos seletores do plano, número do ranking fora da coluna nas linhas marcadas e espaçamentos fora da grade de 4 px. Exceções do sistema: Barlow em peso 700 e 800 nos títulos e placares.
- Não testado: celular e leitor de tela reais, e as telas em inglês (só a paridade dos textos).
