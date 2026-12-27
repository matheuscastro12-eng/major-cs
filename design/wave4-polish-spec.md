# Road to Major v3 · Onda 4
## Direção de arte e contrato de implementação

Objetivo de leitura em três segundos. No Manager, identificar adversário, mapa e decisão pendente. Na transmissão, localizar placar, ameaça no radar e estado do jogador acompanhado sem desviar a atenção da mira.

Base visual em 1440 × 900, arquivos de /workspace/rtm-v3-screenshots-wave3/. As medidas abaixo são metas de projeto. Demo Trace orienta a composição descrita no briefing. O vídeo não acompanhou os seis PNGs, portanto a câmera exige validação em movimento.

| Print | Evidência | Decisão |
|---|---|---|
| 01 · Inbox | Caixa aparece duas vezes, jogo e CTA também. Divisórias têm o mesmo peso do assunto. Respostas encostam no recorte inferior. | Um destaque de partida e ações sempre acessíveis. |
| 02 · Elenco | OVR pequeno, números igualmente densos, botões Banco mais fortes que os titulares. Três cabeças escuras idênticas. | Dar peso a rosto, nick e rendimento. Rebaixar ações secundárias. |
| 03 · Tática | A malha domina a área vazia. Nomes, funções e sites se sobrepõem no centro da Nuke. | Enquadrar geometria útil por piso e separar legenda de marcadores. |
| 04 e 05 · GOTV | Navegação ocupa 68 px, controles ocupam duas faixas, chat repete mensagens. Armas atravessam o centro, luvas parecem blocos. | Cena até as bordas, radar fixo e câmera da arma recalibrada. |
| 07 · Claro | Bege em fundo, controles e efeito da resposta reduz a separação entre notícia, ação e estado. | Superfícies frias, seleção azul e efeito positivo identificado por sinal e cor. |

## 1 · Tipografia

Em src/v3/styles/cabine.css substituir os dois Plex e completar os pesos de Barlow. Hospedar WOFF2 latin com acentos em public/fonts, incluir licenças, font-display swap. Registrar Barlow Condensed normal 500/600/700/800 e Inter normal variável 400–700. Pré-carregar Inter e Barlow 700. Proibir pesos sintéticos. Stratum2 é referência de proporção.

```css
:root {
  --font-display: 'Barlow Condensed', 'Arial Narrow', sans-serif;
  --font-ui: 'Inter', Arial, sans-serif;
  --display: var(--font-display);
  --sans: var(--font-ui);
  --title: 800 32px/34px var(--font-display);
  --section: 700 22px/26px var(--font-display);
  --subtitle: 600 16px/22px var(--font-ui);
  --body: 400 14px/21px var(--font-ui);
  --control: 600 13px/18px var(--font-ui);
  --label: 600 11px/14px var(--font-ui);
  --cell: 500 13px/18px var(--font-ui);
  --kpi: 700 28px/30px var(--font-display);
  --score: 800 40px/40px var(--font-display);
  --clock: 600 30px/32px var(--font-display);
  --hud-stat: 700 34px/34px var(--font-display);
  --hud-name: 500 20px/24px var(--font-display);
}
body { font: var(--body); font-synthesis: none; }
button, input, select, textarea { font-family: var(--font-ui); }
.pageTitle { font: var(--title); letter-spacing: -.01em; }
.sectionTitle { font: var(--section); letter-spacing: .01em; }
.eyebrow { font: var(--label); letter-spacing: .045em; text-transform: uppercase; }
:is(.stat, .clock, .score, .hud, td, .money) {
  font-variant-numeric: lining-nums tabular-nums;
  letter-spacing: 0;
}
```

Aplicar a regra numérica depois de qualquer shorthand font, inclusive nos filhos que o redefinem. Verificar largura real de 111 e 888 após document.fonts.ready. Se o arquivo de display variar, reservar uma célula fixa centralizada por algarismo no relógio e placar. Corpo, subtítulos e células com tracking zero. Caixa alta só em títulos curtos, lados e rótulos. Nicks mantêm grafia. Usar Inter 700 para dados destacados. Unidades em Inter 500 12/16, separadas por 4 px. Alinhar números à direita, reservar 5ch para rating. Exibir US$ 4,35 mi, 1,18 e 100 HP conforme localidade e unidade de origem.

Remover --mono, var(--mono), fontes inline e referências monoespaçadas em SVG, canvas e overlays de replay. Migrar por função conforme tabela de tokens. Verificar também src/index.css. No HUD trocar FOCO 0/0 por marcador de seleção e coluna K/D com valores reais.

## 2 · Manager

### Superfícies e luz

Grade de 4 px, espaçamento interno 16, entre seções 16, margem externa 24. Raio 6 em painéis e 4 em controles. Reservar sombra para destaque da rodada, menus e painel flutuante. Sem contorno em cada célula. Separar blocos internos com espaço ou uma linha horizontal.

| Token | Escuro | Claro |
|---|---|---|
| --bg | #0B1017 | #EFF3F8 |
| --panel | #131B26 | #FFFFFF |
| --raised | #1B2736 | #F7F9FC |
| --line | #2B3849 | #D9E1EB |
| --control-edge | #637994 | #73839A |
| --text | #F4F7FC | #101C30 |
| --muted | #A8B8CC | #495C73 |
| --accent | #83BBFF | #174EA6 |
| --selected | #1B3350 | #E4EFFF |
| --positive / --negative | #69DDA9 / #FF9292 | #12633F / #A12736 |
| --cta / --on-cta | #83BBFF / #08182A | #154EA7 / #FFFFFF |

Aliar --white a --text e --gray a --muted nos componentes legados. No destaque, luz radial elíptica no topo central, azul com opacidade 14% até transparente em 68%, filete superior branco 9%, sombra 0 8px 24px #02081433. No claro reduzir luz a 6%, usar filete azul 12% e sombra 0 6px 18px #24395712. Proteger o texto da textura com fundo sólido local. Hover eleva a superfície um nível em 120 ms. Foco de teclado com anel de 2 px em --accent e offset 2. Desativar deslocamentos com reduced-motion. Exigir contraste 4,5:1 no texto normal e 3:1 em controles essenciais e texto grande.

### Dia de jogo e clube · CareerFmShell.tsx

- Manter trilho de 232 px e topo de 52 px com temporada, semana, evento e perfil. Na Inbox substituir o pequeno confronto do topo e o quadro fragmentado por uma faixa única de 128 px abaixo do título. Nas demais telas usar versão compacta no topo, com um único CTA visível por vez.
- Faixa em três colunas minmax(180px,1fr) minmax(320px,1.6fr) 216px. Esquerda com torneio, Royal Arena, BO1 e Nuke prevista sobre recorte escurecido do mapa. Centro com escudos de 48 px, tags em Barlow 700 28/30, VS discreto e régua de 4 px com FURIA 61% e MGLZ 39%. Rotular como estimativa do modelo, calculando o complemento após arredondar. Público 57% em detalhe separado. Sem estimativa válida, ocultar régua. Após veto remover “prevista”.
- Direita com Jogar partida 3D, 192 × 48, seta e preenchimento --cta. Se faltar escalação, levar a Escalar titulares com justificativa. Mover forma, moral, química e fadiga para linha compacta abaixo da faixa. Sem repetir caixa ou confiança.
- Sidebar com escudo 52 px em suporte neutro adaptado ao contraste da marca, nome 26/28, VRS e HLTV em Inter 12. Usar versão ampliada do emblema a 5% como marca d’água recortada apenas no cabeçalho. Caixa em valor único e confiança explicitamente rotulada 60/100 com barra de 4 px proporcional. Cor do clube restrita ao filete superior. Navegação ativa com trilho 3 px, ícone e peso 600. Agrupar preferências no rodapé rolável.

### Caixa de Entrada · career/FmInboxScreen.tsx

Lista de 35% com mínimo de 320 px e leitura flexível. Filtros com contadores em Inter, ativo sublinhado. Linha de 80 px com remetente e semana, assunto 14/20 e resumo de uma linha. Não lida usa ponto e peso 700. Pendente usa ícone de resposta e nome acessível. Seleção persiste em --selected. Leitura com padding 24, assunto 26/30 e texto até 68ch. Mostrar cada efeito previsto junto à opção correspondente, inclusive ao navegar com teclado. Exemplo “Aceitar meta · Diretoria +4”. Rodapé de respostas em fluxo fixo dentro do painel, corpo com min-height:0 e overflow:auto. Reservar pelo menos 400 px ao conjunto. Notícias descem abaixo da dobra antes de cortar respostas. No claro, efeitos em fundo #E8F6EF com texto --positive.

### Elenco · RosterScreen.tsx

Cabeçalho fixo de 36 px. Grupos Titulares, Banco e Academia com contagem e fundo --raised de 30 px. Linhas de 56 px, retrato 40, nick 14/20 700, país e idade 12/16 em --muted. Alternância de luminosidade de 2%, hover na linha inteira. OVR em Barlow 700 24/26 azul, Rating 2.1 em Inter 700 15/20, ADR e KAST secundários. Distinguir ausente com travessão. Moral com valor e barra 48 × 4. Contrato em duas linhas, salário mensal acima do prazo. Banco como ação textual, Escalar e Promover com contorno apenas quando disponíveis.

Badges de 22 px com ícone 14 e texto Inter 600 12. IGL azul, AWP violeta, Entry âmbar, Lurker verde, Support neutro. Fundo a 12% da tinta e texto escurecido no claro. Forma com cinco quadrados 18 × 18, intervalo 3, V/D e descrição do resultado, mais recente à direita. Destaque de foco independente da cor do desempenho.

### Tática · career/FmTacticsScreen.tsx e TacticsBoardModal.tsx

Dividir 56/44. Abas de mapas com estado selecionado e marcador distinto de próxima partida. Remover grade padrão. Usar radar de alta resolução, ajustar aos limites úteis do piso com margem de 6%, preservar proporção e aplicar a mesma transformação aos pontos. Realçar paredes, dessaturar chão, manter sites A/B legíveis. Nuke e Train com seletor Superior/Inferior e indicação de atletas no outro piso.

Mostrar apenas discos numerados de 22 px com contorno de 2 px, legenda persistente com nick, função e posição. Ao selecionar, abrir uma etiqueta junto ao disco, testar quatro quadrantes e evitar sites. Para colisões, distribuir em arco com linha fina até a posição verdadeira. Mover por toque ou teclado com confirmação e desfazer. Rota tracejada e seta apenas ao pedir rotações. Na tabela destacar mapa ativo, domínio, diferença assinada em pontos percentuais e diretriz. Substituir “+” por ação com nome acessível específico. Agrupar treinos abaixo com saldo de sessões e efeito antes de confirmar.

### Largura reduzida

Abaixo de 1100 px recolher trilho para 64 px. Abaixo de 768 usar gaveta, topo 48 px e uma coluna. Em 390 px reservar 12 px de cada lado, 366 úteis, min-width:0 em filhos de grid. Faixa empilha evento, confronto, régua e CTA de largura total. Inbox alterna lista e leitura com Voltar preservando filtro e scroll. Respostas empilham e respeitam safe-area. Elenco mostra retrato, nome, role, OVR e rating. Toque expande forma, contrato e ações. Tática usa abas Prancheta, Pool e Treino, mapa quadrado e seletor de mapa compacto. Alvos de toque 44 × 44. Testar a 390 × 844 e 320 × 640 sem scroll horizontal da página.

## 3 · Retrato ilustrado determinístico

Em PlayerJerseyPortrait.tsx, a ausência de own hoje aciona shadowHead sobre torso doador. Remover ambos nesse caminho e excluir CSS órfão. Usar foto própria válida do clube, local antes da remota. Quando indisponível, em erro, durante carregamento ou sem composição compatível com a camisa atual, renderizar um SVG completo. Nunca emprestar rosto. Reservar dimensões desde o primeiro frame.

1. Normalizar nick com NFKC, trim e toLowerCase. Formar a chave rtm-face-v1|nick. Para cada atributo acrescentar |nomeDoAtributo e aplicar FNV-1a de 32 bits aos bytes UTF-8, início 2166136261, XOR por byte e Math.imul com 16777619. Índice = (hash >>> 0) % tamanho. Sem Math.random, data, clube ou ordem da lista. Para nick vazio usar ID persistente.
2. Biblioteca vetorial autoral com 6 formatos de rosto, 8 tons de pele com luz e sombra, 12 cortes de cabelo, 6 cores, 5 sobrancelhas, 4 olhos e 4 expressões esportivas discretas. Sortear separadamente, sem inferir aparência por nacionalidade. Guardar versão no save. Em transferência trocar apenas camisa e escudo.
3. viewBox 0 0 160 192. Ombros de x8 a 152 desde y140, pescoço até y154, rosto x42–118 de y30 a 130, olhos y78, nariz y95, boca y111, cabelo acima da testa com 8 de respiro. Pintar arco traseiro do headset, busto, pescoço, orelhas, face, olhos com pupila e brilho, sobrancelhas, nariz, boca, cabelo, conchas e microfone lateral. Camisa com costuras, gola em V, dois tons do clube e escudo local no peito. Luz superior esquerda e sombra suave sob queixo. Separar cabelo escuro do fundo com luz de recorte.
4. Abaixo de 48 px simplificar costuras e reflexos, manter olhos e boca com espessura mínima de 1 px renderizado. Prefixar IDs de gradientes por instância. SVG decorativo dentro do wrapper com aria-label do nick. Memorizar traços pela chave, uniforme por displayClubId. Clube ausente usa kit neutro.

Aceite com rede bloqueada e erro 404. Comparar troyz (trovz no relato), andinox e charrua em 32, 40 e 128 px nos dois temas. Exigir três rostos visualmente distintos, mesmos traços após reload, troca de ordem e promoção. Validar transferência e foto real de titular sem regressão.

## 4 · Transmissão GOTV

Implementar em RoadToMajorV3.tsx, LiveMatchScreen.tsx e MatchViewport3D.tsx. Durante partida 3D desmontar navegação global, zerar espaço reservado e ocupar 100dvh com canvas absoluto. Redimensionar câmeras via ResizeObserver. Sair no alto à direita com confirmação se abandonar a partida. Restaurar rota, foco e scroll ao voltar. Tela cheia do navegador opcional por gesto. HUD permanece escuro nos dois temas.

### Composição em 1440 × 900

- Origem no topo esquerdo. Insets 16 px mais safe-area. Reservar área central de 40% da largura por 36% da altura para ação. Overlays sem interação deixam passar eventos. Base rgba(8,14,23,.84), texto #F8FAFF, T #E5A93B e CT #5B9CF5. Iluminação do cenário não pode apagar dados.
- Placar central y12, 520 × 64, colunas 208/104/208. Escudo 32, tag 22 e pontos 40 junto ao relógio. T sempre à esquerda, CT à direita. Centro com Round 4 e 1:53. Filete inferior 3 px por lado. Na virada, mover clubes, pontos e jogadores juntos. No plant substituir relógio por C4 e tempo real restante. Pausa e fim de round têm rótulos próprios. Evento e torcida ficam no painel de pausa.
- Radar x16 y16, 220 × 220, fundo recortado com raio 8. Chat fechado por padrão, acessível em Mais, sem mensagens automáticas sobre o mapa. Uma camada estática para geometria e sites, outra para estado móvel. Usar public/maps3d/<mapId>_radar.png e _radar_lower.png quando disponível. Manter norte fixo. Reutilizar projeção dos metadados radarTransform e validar contra src/v3/data/radarPoints.ts. Para coordenadas normalizadas usar (ox + u × lado, oy + v × lado). Não aplicar rotação duas vezes. Projetar também um ponto à frente do jogador para obter direção do cone.
- Dez marcadores de 10 px numerados por equipe, T círculo e CT quadrado, contorno escuro. Foco com anel branco de 16 px e cone de 60° por 34 px. Morto vira X na última posição. Outro piso usa seta e opacidade 55%. C4 acompanha portador, vira losango ao cair e pulsa no site após plant. Remover ao desarmar ou explodir. Piso segue foco com opção manual. Testar A, B e spawns com erro máximo de 3 px no radar de 220.
- Laterais alinhadas a 84 px da base, largura 212 px, cinco linhas de 48 px com intervalo 3. T esquerda e CT direita, armas voltadas ao centro. Linha 1 com slot, nick, arma SVG 48 × 16 e HP. Barra 4 px com largura clamp(HP,0,100)%. Linha 2 com colete, capacete, dinheiro, K/D e inventário de granadas em SVG 14 px. Ícones ausentes deixam espaço reservado. Mortos com caveira, barra vazia e nome legível. Foco com filete branco e seta. Toque seleciona câmera. Preservar ordem dos slots no round.
- Cartela central 440 × 68 a 68 px da base. HP e colete à esquerda, nick, clube e arma ao centro, munição à direita em 34/34 com reserva 16/20. Usar pente e reserva independentes, travessão se desconhecida. Sticker vai ao detalhe do jogador. Em câmera livre sem foco recolher cartela.
- Uma barra translúcida central de 48 px a 10 px da base. Agrupar pausa, 1×/2×/4×, câmera, anterior/nick/próximo, Tática e Mais. Menu Tática contém timeout e chamadas. Mais reúne replay, clipe, áudio e chat. Manter atalhos 1–5 para seleção e indicar equipe. Esc fecha menu antes de abrir pausa. Em inatividade de 3 s recolher controles durante reprodução, restaurar ao toque, movimento ou foco. Sem sumir durante pausa ou navegação por teclado.

Todos os elementos consomem o mesmo snapshot interpolado de partida ou replay, inclusive timer, inventário e radar. Evitar relógio paralelo. Atualizar canvas do radar a 30 Hz com DPR limitado a 2. Reaproveitar CsIcons.tsx e adicionar silhuetas vetoriais originais com diferenças claras entre rifles, AWP e utilitários.

### GOTV compacto

Abaixo de 1000 px ou 700 px de altura usar radar 136, placar 340 × 48, laterais 148 com linhas de 32 e detalhes ao toque. Se radar e lista colidirem, recolher listas em contadores de vivos. Em 390 × 844 usar placar 284 × 48 centrado, Sair em ícone 44, radar 112 em x8 y64, contadores abaixo do placar à direita. Abrir dez jogadores em gaveta por equipe. Cartela 366 × 60 acima da barra única com seis alvos de 44 para pausa, velocidade, câmera, foco, tática e mais. Em 844 × 390 reduzir radar a 104 e esconder cartela expandida até interação. Nunca esticar a imagem.

## 5 · Cena 3D e acabamento

Arquivos em src/v3/engine/render3d/. Começar por duas capturas reproduzíveis, com a mesma pose, instante, exposição e seed dos testes de Mirage com AK e Dust2 com AWP. Usar modelos e texturas próprios ou licenciados com procedência registrada.

### Câmera e mãos

matchScene.ts já separa mundo e arma com FPS_FOV 72, VIEWMODEL_FOV 68 e SCOPE_FOV 20. Tratar como graus verticais da câmera Three.js. Manter 72/20 no primeiro teste e comparar arma a 60, 64 e 68 graus verticais. Iniciar em 64. Para referência horizontal converter por v = 2 atan(tan(h/2)/aspect) em radianos. Aprovar pelo enquadramento, sem alegar equivalência entre sliders de motores diferentes.

- Em 16:9, coordenadas relativas ao canvas a partir do alto esquerdo. Boca da AK em (56%,58%), receptor em (71%,76%), coronha sai pela borda inferior direita. AWP em (54%,57%), topo da luneta abaixo de 53% da altura. Tolerância de 3 pontos percentuais, preservando disco livre de raio 5% da altura ao redor da mira em repouso. Ajustar translação e rotação por arma, sem deformar malha. Em retrato recalcular distância para preservar a mira e manter empunhadura visível.
- Em weapons3d.ts carregar .glb por arma, unidades em metros, pivôs de punho, apoio, cano, carregador e ferrolho. Vincular flash ao cano. Mãos com esqueleto, polegar oposto e dedos curvos em contato, punhos contínuos até a manga. Luva com costura, reforço de palma e rugosidade variável. Corrigir a mão flutuante da 04 e o encaixe rígido da 05. Testar repouso, recarga, disparo, troca e zoom quadro a quadro.
- Balanço em repouso até 0,3° e corrida até 1,2°, recuo acionado pelo tiro e retorno amortecido em 140–220 ms. Não deslocar HUD. Em zoom ocultar modelo após transição. Pré-carregar armas equipadas, compartilhar geometria e materiais, liberar recursos ao sair.

### Materiais e luz

Valores iniciais de metalness e roughness em escala 0–1. BaseColor em sRGB, normal e ORM lineares. Texturas 2K na arma de foco e 1K nas demais, mipmaps e compressão KTX2 quando disponível.

| Material | Metalness | Roughness | Leitura |
|---|---:|---:|---|
| Aço exposto | 0,95 | 0,32–0,48 | Reflexo fino em chanfros |
| Pintura da AWP | 0 | 0,46–0,61 | Verde fosco com desgaste localizado |
| Madeira envernizada da AK | 0 | 0,38–0,52 | Veio longitudinal em escala real, sem listras repetidas |
| Polímero | 0 | 0,55–0,72 | Microgrão e juntas |
| Tecido e luva | 0 | 0,68–0,9 | Trama discreta e reforços |
| Pedra e reboco | 0 | 0,72–0,94 | Poros, quinas e sujeira de contato |

Em environment.ts, mapThemes.ts, textures.ts e mapProps.ts diferenciar Mirage por reboco, madeira e sombras frias, Dust2 por cal, poeira e metal gasto. Reduzir dominante amarela compartilhada. Variar UV e decals nas grandes paredes. Corrigir frestas luminosas, faces pretas e folhagem angular antes de adicionar efeitos. Verificar normais, UV e oclusão de contato em caixas, carro e vãos.

Sol direcional a 38° de elevação, azimute por mapa, luz quente #FFE2BD e hemisphere céu #C4DCFF / chão #997C63. Começar com razão de intensidades 3:1, exposição fixa por mapa e tone mapping ACES. Skybox coerente com sol e reflexos filtrados PMREM. Sombras PCF 2048 desktop e 1024 mobile com frustum ajustado à ação. Calibrar bias sem separar sombras dos pés. Fog linear da cor do horizonte entre 65 e 160 m, preservando todas as linhas jogáveis. Remover feixes azuis verticais das vistas 04/05 em primeira pessoa.

Em cs2Effects.ts usar volume local de fumaça com ruído 3D animado, absorção acumulada e teste de profundidade. Começar com 24 passos em meia resolução e 12 no perfil econômico. Em GPU limitada usar fatias cruzadas com bordas suaves. Sincronizar centro, raio, expansão e dissipação com a simulação e replay. Garantir a mesma ocultação do alvo em todos os perfis. Medir 60 s com dez jogadores e duas smokes, registrar GPU, resolução e p95 de frame. Metas iniciais de 16,7 ms desktop e 33,3 ms mobile. Reduzir resolução da cena e sombras antes da nitidez do HUD.

## 6 · Ordem de entrega e aceite

1. Corrigir retratos e fontes. Testar ausência de rede, acentos, valores extensos e troca 9:59 → 10:00 sem deslocar vizinhos.
2. Aplicar tokens e hierarquia aos dois temas. Repetir 01, 02, 03 e 07 em 1440 × 900, 1280 × 720 e 390 × 844. Confirmar uma ação principal, respostas inteiras, ausência de sobreposição na Nuke e navegação completa por teclado.
3. Validar transmissão com replay fixo de pistol, morte do foco, C4 caída, plant, desarme, inversão e seek. Comparar radar, placar e painéis no mesmo frame em desktop, retrato e paisagem. Confirmar chat fechado, ausência da navbar e uma única faixa de controles.
4. Repetir 04 e 05 com HUD ligado e desligado. Registrar comparativos de câmera, luvas, materiais e luz separadamente. Aprovar em movimento e guardar capturas e tempos de frame com identificação do dispositivo. Só então estender o ajuste às demais armas e mapas.
