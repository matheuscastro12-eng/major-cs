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

## 26/12/2026: Road to Pro · casca, semana e telas do atleta (modo autônomo)
- Pedido do Matheus (CEN-306): levar o Road to Pro ao mesmo nível de imersão e composição do Modo Carreira, sem perder nenhuma função central. Sem direções nem mockups para escolha: a sessão rodou sem o Matheus na conversa.
- Mantido: Inter e Barlow Condensed, os tokens e os componentes de `cabine.css`, claro e escuro. A referência é o próprio Manager. Criação e assinatura ficaram como estavam.
- Casca: `.fm-shell` com menu por assunto (Semana e Celular, Você, Time, Carreira, Mundo), trilho e gaveta nas telas menores. O cabeçalho global some no Solo; tema, som, idioma e perfil passam para o rodapé do menu.
- Régua: os sete dias saem do que o atleta faz na semana (dois treinos, vestiário, imprensa, celular, jogo, mercado) e cada um leva ao lugar dele. Os dias não travam a ordem do jogo.
- Comando: um só botão principal, no canto do Avançar do Manager, com o próximo passo da semana. "Deixar para depois" fica no mesmo lugar, sem o peso do principal.
- Semana: mapa e confronto em cena, com o que muda na vitória e na derrota antes do jogo. Abaixo, o que espera resposta, a rotina e a chance explicada parte por parte.
- Jogador, Habilidades, Dinheiro e Radar: contrato e troca de função com prévia, habilidades por caminho com o requisito visível, propostas comparadas em mesa, olheiros com o que falta.
- Corrigido na revisão: rosto cortado no celular, comando passando da largura em 390, nick partido no resultado, rótulos da régua cortados entre 768 e 1099, estilo global de `header` vazando na proposta.
- Revisão: 1440, 1280, 820 e 390 em claro e escuro nas cinco telas, sem rolagem lateral; alvos de 44 px no celular (no Radar o alvo é a linha inteira) e contraste medido.
- Não testado: celular e leitor de tela reais, zoom de 200%. `/unslop` não foi rodado.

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

## 26/12/2026: Convite de amigos, card de campeão e apoio no X (modo autônomo)
- Direção: pedido do Matheus. Tokens, fontes, componentes e temas por sede continuam os mesmos; não houve novas direções nem mockups.
- Trava da segunda temporada: comprar continua sendo a ação principal. "Ou chame 2 amigos" vem abaixo, separado por uma linha, com contagem "0 de 2", duas barras e o link da pessoa. O mesmo painel serve à tela `#convite` e a Sua conta.
- Card de campeão: 1600×900, foto da arena em corte diagonal, troféu do circuito, clube, evento, temporada e o link. Sai no tema da tela, claro ou escuro, e aparece pronto no passo do título.
- Apoio no X: faixa dentro da Visão Geral, só depois de zebra ou semifinal vencida. Nunca abre por cima, nunca aparece no título (ali o pedido é o card), em derrota, na partida ou na trava. Diz que não dá prêmio.

## 27/12/2026: apoio mensal opcional de quem já é vitalício (modo autônomo)
- Pedido do Matheus: quem já é Fundador ou vitalício pode apoiar com R$ 9,90 por mês, sem obrigação. Sem mockups para escolha: fontes, tokens, botões e telas ficam como estão.
- Uma tela decide: assinar, cancelar e voltar atrás moram em Sua conta. O Hub e as carreiras salvas só contam que existe e levam até lá.
- Ordem do texto: primeiro que a conta vitalícia continua garantida, depois o convite, o valor e o que muda (só o selo). Cancelar é um botão à vista, com uma pergunta e a data em que o selo sai.
- Selo de Apoiador: a mesma inclinação do selo da conta, só no contorno. O selo cheio continua sendo o de Fundador ou vitalícia, porque apoiar não vale mais do que ter comprado.
- Hub: uma linha no mesmo formato dos avisos que já existem. Respondeu, não volta naquele aparelho.
- Descartado, sem código: janela por cima do jogo, selo colorido próprio e o convite na Visão Geral da carreira.

## 27/12/2026: trava dos três campeonatos e tela de compra (modo autônomo)
- Pedido do Matheus: de 13 pessoas que chegaram à trava, nenhuma abriu o checkout; dentro dele, 6 de 8 compraram. O que muda é a trava e o caminho até o Pix. Preço, cobrança e regras da conta ficam iguais.
- Mantido: fontes, tokens, botões, a coluna de texto com o palco ao lado, a foto da arena, o convite de amigos depois da compra. Só a composição muda, sem mockups: a sessão rodou sem o Matheus na conversa, e a direção fica pendente do olhar dele no PR.
- Defeitos medidos no antes: em 390 px a carreira só aparecia depois de 1.350 px, abaixo do convite; o botão da trava ficava depois de quatro parágrafos; na compra o e-mail vinha depois da lista; a cor da sede trocava entre a trava e a compra.
- Trava: o palco passa a ser a carreira (próximo campeonato em letra grande, clube, séries, ranking, os cinco titulares e as três campanhas). No celular ele vem primeiro, compacto. Na coluna: título, preço, botão com o preço, e só depois a lista do que a conta dá.
- Compra: preço, e-mail e Pix antes da lista. Quem vem da carreira vê o mesmo palco e a mesma cor de sede.
- Só entra dado que o save tem: sem títulos, a linha de títulos some; save antigo sem campanhas mostra o resto.
- Direções descartadas, sem código: pagar dentro da própria trava (ao confirmar, a trava some e leva junto o comprovante e a criação da senha) e janela por cima do jogo (não cabe a carreira em 390 px).
- Movimento: nada novo.
- Corrigido na revisão: botão da trava fora da tela com as barras do navegador (agora cabe em 390×664), nomes de jogador cortados, retratos pequenos e desalinhados do nome, data colada no rótulo.
- Revisão: 1440×900, 820×1100, 390×844 e 390×664 sem rolagem lateral e sem erro no console; tema claro, alemão, nome de clube longo e save antigo sem campanhas conferidos em captura.
- Não testado: celular e leitor de tela reais, teclado virtual do iPhone. Contraste não foi medido: as cores são os tokens que já existiam. `/unslop` não foi rodado.

## 27/12/2026: rodada 2 da conta vitalícia · promoção, convites na carreira e comparador (modo autônomo)
- Pedido do Matheus: preço de lançamento de R$ 30 ancorado em R$ 35, com a urgência verdadeira da 1ª semana, o card mais vezes durante a gameplay e benefícios novos.
- Preço: o cheio vem riscado ao lado do de hoje, e a linha de baixo diz até quando vale e para quanto volta. Sem contador, sem selo e sem cor nova. Passou a data, o risco e a linha somem sozinhos.
- Convites: placa no pé do menu, selo no alto da Visão Geral onde o menu se recolhe, card na Visão Geral e depois do jogo. A regra de quando o card aparece fica em `moments.ts`: nunca em dois momentos seguidos, vitória que marca uma vez por sessão, "Depois" cala até a semana seguinte.
- Comparador de reforços: até três nomes do mercado lado a lado, com o melhor de cada linha em cor e peso. Quem joga de graça vê as duas primeiras linhas e o que falta. Só junta o que o mercado já mostra a todos: a conta não vende vantagem no jogo.
- A compra continua sendo a tela `#entrar/criar`, e não uma janela por cima do jogo, como decidido na rodada 1.
- Corrigido na revisão: card depois do jogo no fim de uma página de 2.100 px (foi para baixo do desempenho, também na janela da simulação), convite contado como visto sem ninguém rolar até ele, selo repetindo o card no celular, preço riscado colado no novo, última coluna do comparador em negrito, nick quebrado no meio em 390 e placa alta cobrindo o menu.
- Revisão: 1440×900 e 390×844 em trava, compra, Pix, Visão Geral, pós-jogo, fim de campeonato, mercado, comparador, carreiras salvas e nova carreira; Visão Geral também em 820, 1000 e 1200. Sem rolagem lateral e sem erro no console. Conta paga não vê convite nenhum.
- Não testado: cobrança real, celular e leitor de tela reais. `/unslop` não foi rodado. A tabela de desempenho da página da partida já se sobrepunha em 390 antes desta mudança e ficou como estava.

## 27/12/2026: volume de Interface e Partida (modo autônomo)
- Pedido do Matheus: volumes separados, no mesmo controle de som da partida, sem poluir o layout.
- Composição mantida: dois controles deslizantes logo abaixo do volume geral, no menu "Mais", com as regras de `.gotv-menu label` que já existiam. Sem cor, fonte ou componente novo; não houve direções nem mockups.
- Corrigido na revisão: no celular, com uma decisão aberta, o menu começava acima dela e saía pelo topo da tela. Agora ele abre logo acima da barra e cobre a decisão enquanto está aberto.
- Revisão: 1440×900 e 390×844 na visão de minimapa, e 1280×720 e 390×844 na 3D, no tema escuro.
- Não testado: aparelho real, tema claro e o volume de cada som ouvido de fato.
- `/unslop` não foi rodado: a linguagem visual não mudou.

## 27/12/2026: conversão, onda 1 · cinco campeonatos grátis e a janela entre eles (modo autônomo)
- Pedido do Matheus: cinco campeonatos grátis no lugar de três, uma janela que chama para a conta vitalícia a cada campeonato, Entrar que diz que dá para jogar sem conta, volta do cartão com aviso e compra mais limpa.
- Mantido: tokens, fontes, botões, `dialog.sheet`, preço riscado e linha da promoção. Sem componente nem cor nova, e sem mockups: a composição veio no pedido.
- Janela entre campeonatos: as rodadas 1 e 2 descartaram janela por cima do jogo; esta existe a pedido explícito do Matheus. Abre depois do balanço, do 1º ao 4º campeonato, com quantos já foram, quantos restam, o preço de hoje e dois botões. Fechar é seguir jogando, e ela não volta para o mesmo campeonato. No 5º quem fala é a trava.
- Ela espera partida, veto, simulação e avanço dos dias. Conta paga e quem ganhou temporada de amigos não a veem.
- Entrar: o aviso e "Jogar grátis" vêm antes do formulário, no contorno: a ação principal da tela continua sendo entrar. Quem já gastou os grátis não o vê, porque o botão levaria à trava.
- Compra: botões, prazo de reembolso e só depois o texto legal. O selo passa a dizer o preço.
- Revisão: 1440×900 e 390×844 em Entrar, compra, volta do cartão, os dois 409, janela no 1º e no 4º, Visão Geral e trava, no build de produção. Sem rolagem lateral em Entrar, compra e trava, onde foi medida, e sem erro no console.
- Não testado: cobrança real no Stripe e no Woovi, celular e leitor de tela reais, tema claro. `/unslop` não foi rodado: a linguagem visual não mudou.

## 29/12/2026: treino de função na carreira (modo autônomo)
- Pedido do Matheus: treinar um jogador para mudar de posição, na tela de treino e na ficha.
- Composição: terceira aba de Tática e treino, com a mesma divisão das Chamadas (duas listas e o escolhido por extenso). Na ficha, uma seção logo abaixo do Plano de evolução, com as mesmas peças dele: botões de escolha, barra de progresso e "antes → depois".
- Sem cor, fonte ou componente novo, e sem mockups: a linguagem é a das duas telas vizinhas.
- Regra da tela: reação do jogador, prazo, chance, queda em campo e resultado aparecem antes do botão.
- Corrigido na revisão: Banco em coluna própria deixava um vazio no meio da tela (o elenco virou uma coluna só, com o detalhe mais largo); no celular o elenco vem antes do detalhe, em duas colunas; o aviso de treino quebrava em cinco linhas na coluna Papel do Elenco em 390 (foi para baixo do nome); na ficha, o treino de função em andamento sobe acima do Plano de evolução.
- A barra de progresso do Plano de evolução media 7 px e tinha ponta oval, por herdar o estilo de ícone. Agora ocupa a faixa inteira, nos dois planos.
- Revisão: 1440×900 e 390×844 em Funções, ficha e Elenco, com e sem treino em andamento; Funções também em alemão, russo e japonês em 390. Sem rolagem lateral e sem erro da página no console.
- Não testado: tema claro, celular e leitor de tela reais. `/unslop` não foi rodado: a linguagem visual não mudou.
- Crítica independente, no mesmo dia: o fim do treino ganhou duas linhas antes do botão, "Se der certo" e "Se não der", no molde de "Boa hora / Hora ruim" das Chamadas; a função que o time perde e a força que cai usam `--negative`; o painel de Funções tem retrato, função de hoje e a que ele aprende; parar pede confirmação; a ficha avisa que é um treino por vez; o caminho de volta diz "Funções". Retratos com `PlayerJerseyPortrait`. Em 390, a função desce para baixo do nome, por extenso.
- Ficou como estava: dez valores sem agrupamento forte, afinidade só depois de tocar na função e "Mental" sozinho na segunda linha em 390.

## 28/12/2026: conversão · Entrar e Comprar separados, clube já marcado no celular (modo autônomo)
- Pedido do Matheus: muita gente abria a compra pelo topo por curiosidade, porque lá só havia "Entrar". Agora são dois botões, e o de compra diz o preço.
- Mantido: tokens, fontes, o contorno da porta da conta e a composição das telas. O botão cheio usa a cor de ação que já existia. Sem mockups: a composição veio no pedido.
- No menu do Manager só há "Entrar": a placa da conta vitalícia já vende ali. Quem pagou continua vendo o selo, e nenhum botão de compra.
- Espaço no topo, só para quem ainda não comprou: até 1000 px sai a escolha da sede; até 480, o atalho do perfil e as barras da marca; até 389, o tema claro ou escuro. Sede e tema continuam no menu do Manager; o perfil, no cartão da Central.
- Escolha do clube abaixo de 1024 px: vem marcado o mesmo clube do desktop, e o comando de começar aparece no rodapé. Tocar no clube marcado abre a ficha dele, como em qualquer outro.
- Compra fora do Brasil: some o Pix, o botão e os textos que o prometiam. O e-mail e o resto do formulário não mudaram.
- Revisão: topo em 320, 360, 390, 600, 820, 940, 1024 e 1440, com alemão, russo e cazaque nas larguras estreitas, sem rolagem lateral; clube em 390, 800 e 1440.
- Não testado: cobrança real no Stripe e no Woovi, celular e leitor de tela reais, tema claro. `/unslop` não foi rodado: a linguagem visual não mudou.
