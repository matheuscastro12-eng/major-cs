# ROAD TO MAJOR v2 — Football Manager × 3D Broadcast × Ultimate Team

> **Reboot Oficial 2026** — Nova identidade visual (`/brand/rtm-v2-logo.jpg`), **Recalibração HLTV Dezembro 2026** (FURIA #1, MOUZ #2, Spirit #3, Vitality #4, NaVi #5; donk/ZywOo/m0NESY/KSCERATO/molodoy), **3D Key-Round Broadcast Viewer em Three.js/WebGL** nos 7 mapas ativos e **Ultimate Team v2 reconstruído do zero** como principal motor de retenção e monetização limpa.

## Os 3 Pilares do Reboot v2

### 1. 3D Key-Round Broadcast Viewer (Three.js / WebGL — `src/fm/arena3d/`)
- Geometria 3D procedural fiel aos **7 mapas reais** (`Mirage`, `Dust2`, `Inferno`, `Nuke`, `Ancient`, `Anubis`, `Train`) gerada a partir do mesmo grafo tático do motor de partida (marching-squares walls, rampas/elevações, bombsites A/B luminosos, props característicos de cada mapa).
- **10 operadores CT/TR 3D** interpolados a 60fps com mira orientada, cone de visão, marcadores de eliminação e labels 3D→2D (nick, HP, C4/AWP).
- **Efeitos táticos ao vivo**: tracers de disparo, smokes volumétricas expansivas, flashes, molotovs e C4 pulsando.
- **4 câmeras de transmissão**: Broadcast Isométrica, Free Orbit (drag/zoom), Clutch Cam e Tática 2.5D + controles `0.5x / 1x / 2x`, timeline scrubber, killfeed ao vivo e temas de arena cosméticos (`Rio Gold`, `Katowice Ice`, `Obsidian Tactical`).

### 2. Ultimate Team v2 — Principal Motor de Monetização Limpa (`src/fm/ultimateTeam.ts`)
- **Base real completa**: 80 times CS2 2026 + **Era Icons históricos** (SK 2016, Astralis 2018, NaVi 2021, fnatic 2015, NiP 87-0, FaZe 2022) com fotos e logos reais.
- **Química real de CS2**: 5 slots táticos (`IGL`, `AWP`, `Entry`, `Lurker`, `Anchor`), bônus por região/idioma e clube/era, **penalidade real (-18 química) sem IGL natural** e linhas luminosas de química.
- **7 Raridades de Luxo**: Bronze, Prata, Ouro, Live Form (dinâmicas), HLTV Top 20, Major MVP e Era Icon.
- **Packs com Walkout Cinematográfico** (revelação progressiva em 6 etapas: raridade → país → função → OVR → clube/era → walkout), **6 SBCs reais** (incluindo recompensa exclusiva *coldzera 2016 Era Icon 95 OVR*), **Weekend League / Major Champions** (15 jogos com matchmaking justo por faixa de OVR e highlight 3D), e **Mercado de Transferências** (compra direta, leilão e venda rápida).
- **Monetização sem P2W tóxico (pronta para PIX/Stripe)**: Season Pass Temporada 1 (Trilha Gratuita + Premium R$ 19,90), Loja de Cosméticos (Arenas 3D, Walkout VFX, Camisas, Stickers) e Founder / Pro Pass Vitalício (R$ 79,90).

### 3. Modo Carreira FM Profundo (`src/fm/`)
- Drama Engine & Política de Vestiário (74 KB de eventos narrativos ramificados, panelinhas, ego, vazamentos na HLTV, coletivas pós-jogo), Anti-Strat & Veto, Zero to Hero no VRS 2026, Scouting com névoa de guerra, Negociação real de contratos, Academy de wonderkids e Gerador de Prints Virais HLTV em 1 clique + Desafio Semanal com seed compartilhada.

---

# Road to Major v2 · FM Reboot

**Master plan de produto, game design, crescimento e receita.**
Branch `feat/road-to-major-v2-fm-reboot` · Engine em `src/fm/` · Dezembro de 2026

## A ideia em uma frase

Um Football Manager de Counter-Strike 2 que abre no navegador, em que **o vestiário decide tanto quanto a mira** e toda carreira rende pelo menos uma história que dá vontade de postar.

### Os quatro pilares

| Pilar | O que significa | Como sabemos que funciona |
|---|---|---|
| **Cada semana é uma escolha difícil** | Descansar ou treinar, vender ou segurar, bancar o ídolo ou o grupo | O jogador hesita antes de clicar |
| **Consequência com memória** | A promessa da semana 4 volta na semana 7 | O jogador cita uma decisão antiga ao explicar uma derrota |
| **Você vê o round acontecer** | Radar 2D e pausa tática no momento em que a partida vira | O jogador pausa por leitura, não por reflexo |
| **Toda carreira é compartilhável** | A mesma seed recria o mesmo mundo para o amigo | Cards levam gente nova ao jogo |

---

## 1. Auditoria honesta: v1 contra v2

### O que a v1 já fazia bem

A v1 não era vazia. O modo carreira já tinha moral de 0 a 100, contratos com prazo, patrocinadores, ranking VRS, objetivo da diretoria, treino de mapa com teto, playbook, propostas de rivais, idade com fases (subindo, auge, declínio) e cerimônia de Top 20. O motor simulava round a round com economia, e a comunidade tinha draft histórico, modo online e Hall da Fama.

### Por que o loop ficava raso

1. **A unidade de tempo era o split.** Quase tudo (moral, treino, contratos, notícias) mudava uma vez por torneio. Entre um campeonato e outro havia pouco a decidir.
2. **O jogador era um pacote de cinco números.** `aim`, `consistency`, `clutch`, `awp` e `igl`. Sem personalidade, dois jogadores de mesmo overall eram a mesma pessoa.
3. **Ninguém se relacionava.** Existia moral individual, mas não amizade, rixa, ego ou panelinha.
4. **As notícias informavam, não perguntavam.** O feed contava o que aconteceu e não pedia decisão.
5. **A informação era perfeita.** Todo mundo via o overall de todo mundo, então mercado virava ordenar uma lista.
6. **O código dificultava crescer.** `CareerScreen.tsx` tem 3.904 linhas e mistura regra de jogo com tela. Não havia testes automatizados.

### O que encontramos nos dados

| Achado | Impacto | O que a v2 faz |
|---|---|---|
| Os stats do BO3 são relativos à liga de cada um: o #79 do ranking tem média de stats de time do top 20 | Times fracos pareciam fortes | Calibra pela posição no ranking, até 11 pontos |
| `mapPrefs` vazio nos 80 times | Veto sem sentido | Gera mapa-casa, segundo mapa e mapa fraco por time |
| Todos os técnicos têm nota 70 ou 72 | Técnico não diferenciava nada | A identidade tática nasce de cada organização |
| 204 dos 400 jogadores sem idade real | Evolução quebrada | Estima por função, com seed fixa: sempre a mesma idade |
| 95 jogadores só como "Rifler" | Elencos sem identidade | Distribui em Star Rifler, Lurker e Suporte |
| 25 dos 95 elencos históricos estão pendentes no CRM | Entrariam sem revisão | A v2 usa só os 70 aprovados |
| `npx tsc --noEmit` na raiz não checa nada (`"files": []`) | Falsa sensação de segurança | Usar `npx tsc -p tsconfig.app.json --noEmit` ou `npm run build` |

### O que foi reaproveitado e o que nasceu do zero

| Reaproveitado | Refeito em `src/fm/` |
|---|---|
| 80 times e 400 jogadores de 2026 | 16 atributos, personalidade, potencial e traços |
| 196 idades reais e fotos | Relações entre jogadores e química |
| Elencos históricos (free agents e Era de Ouro) | Calendário de 18 semanas com torneios de verdade |
| Logos, fotos dos 7 mapas e mapa de regiões | Motor de partida com radar 2D |
| Infra Vercel e Neon, para nuvem e rankings | Diretor de história, scouting, negociação e academy |

A v1 continua no ar, intacta. A v2 não toca em nenhum arquivo dela.

---

## 2. Game design

### 2.1 O loop

```
        ┌────────────── SEMANA ──────────────┐
Inbox → Decisões → Treino/Scouting → Veto → Partida ao vivo → Coletiva → Feed
  ▲                                                                       │
  └──────── consequências (moral, relações, caixa, diretoria) ◄───────────┘
```

Três ritmos encaixados:

- **Minuto:** o round. Pausar agora ou guardar a pausa?
- **Sessão:** a semana. Um dilema, um jogo, uma reação da torcida.
- **Vida:** a temporada. Contratos vencem, garotos viram titulares, veteranos perdem reflexo.

### 2.2 A temporada

| Semanas | Fase | Formato | O que está em jogo |
|---|---|---|---|
| 1 a 3 | **Open Qualifier** | Suíço de 8, duas vitórias | Vaga na Série A da liga |
| 4 a 8 | **Liga Regional** | Pontos corridos de 6, MD3 | Série A classifica 4, Série B classifica 2 |
| 9 | **Bootcamp** | Sem jogos oficiais | Casa barata ou Europa cara |
| 10 a 12 | **RMR (LAN)** | Suíço de 8, duas vitórias | Quatro vagas no Major |
| 13 | **Semana de mídia** | Sem jogos | Última chance de curar o vestiário |
| 14 a 16 | **Major, fase suíça** | 16 times, três vitórias | Playoffs |
| 17 e 18 | **Major, playoffs** | Mata-mata, final em MD5 | A história |

**Perder nunca trava a carreira.** Quem cai no qualifier joga a Série B. Quem não chega ao RMR ou ao Major disputa a Challenger Cup nas mesmas semanas. O Major acontece de qualquer jeito, e quem está fora acompanha o chaveamento.

O **ranking VRS é vivo**: vencer um favorito vale muito, bater em lanterna vale pouco, e o resto do mundo também joga toda semana. O **jetlag** entra como fadiga na partida e some com o tempo. Times de fora da Europa chegam ao Major com o fuso trocado.

### 2.3 Jogadores são pessoas

- **10 atributos de jogo:** aim, reflex, spray, utility, gameSense, clutch, entry, awp, igl, composure.
- **5 de personalidade:** tiltResistance, ego, loyalty, professionalism, ambition.
- **1 de futuro:** potential.

O overall depende da função. Um IGL vale pela leitura e pela call; um Entry, pela abertura. Trocar alguém de função muda o overall e pode quebrar uma promessa de contrato.

O auge também varia: Entry por volta dos 23 anos, IGL por volta dos 30. Depois dele, o reflexo cai e a leitura de jogo ainda pode subir.

**Relações** vão de -100 a 100 entre cada par. Vitória aproxima, bootcamp brutal afasta. `dressingRoom` lê esse mapa e aponta duplas, panelinhas, rixas e quem está isolado. A química do time soma relações, idioma, encaixe de funções e choque de egos.

> **Cânone da comunidade:** personalidade e atributos de cada jogador são iguais em todas as carreiras. Isso cria conhecimento coletivo ("o fulano é impossível de segurar"). O que muda de mundo para mundo é potencial, relações, contratos e força dos mapas.

### 2.4 O diretor de história

São **49 cenas** em 8 categorias, cada uma com 2 a 4 respostas. Cada cena declara quem pode vivê-la e quando. Sem moral baixa não há motim, sem ego alto não há cobrança da estrela, sem caixa curto não há folha atrasada.

- **Encadeamento:** montar o time em volta da estrela traz a conta três semanas depois, na voz de quem ficou com as smokes.
- **Risco honesto:** apostas mostram a probabilidade antes do clique.
- **Silêncio é resposta:** dilema vencido cobra moral, hype ou diretoria.
- **O feed reage:** HLTV, Dust2 Brasil e perfis fictícios de torcida comentam partidas, vendas e crises.

**Regra editorial.** Os jogadores são pessoas reais, então as cenas ficam na rotina esportiva: função, cansaço, contrato, convivência. Nada de crime, doping, manipulação de resultado ou vida íntima. Nenhum criador real recebe falas inventadas.

### 2.5 Partida ao vivo

Cada round sai de duelos entre jogadores posicionados no mapa. Placar, economia, estatística e radar usam os **mesmos** duelos, então o que aparece na tela é o que aconteceu.

- **MR12 com prorrogação MR3**, loss bonus de US$ 1.400 a US$ 3.400, drop entre companheiros, armas guardadas em save.
- **8 keyframes por round** com os 10 jogadores, mira, smokes, kills, plant e defuse.
- **7 mapas** com spawns, bombas, rotas e posições reconhecíveis.
- **Plano tático com contrapeso:** ritmo explosivo pune o retake e sofre contra CT agressivo; o lento faz o contrário. Quem insiste na mesma bomba é lido.
- **2 pausas por mapa**, com efeito por 3 rounds: acalmar, anti-strat, trocar o ritmo ou forçar a compra.

**Calibração medida** (1.476 mapas simulados; as três últimas linhas usam 700 mapas por situação, com margem de uns 4 pontos):

| Medida | Resultado |
|---|---|
| Rating médio | 1,00 |
| Kills por round, ADR, headshots | 0,72 · 78 · 48% |
| Rounds vencidos pelo CT | 51% |
| Mapas com prorrogação | 7% |
| Diferença de 4 pontos de força | o melhor vence 77% dos mapas |
| Diferença de 10 pontos de força | o melhor vence 93% dos mapas |
| Ritmo certo e errado contra um CT de retake | 55% contra 38% de mapas vencidos |
| Times iguais, só o rival pausando | 46% |
| Times iguais, os dois pausando | 47% a 52%, conforme a chamada |

O Rating 2.1 é uma aproximação da regressão pública do 2.0. A fórmula da HLTV é fechada, e a tela deve dizer isso.

### 2.6 Mercado, scouting e academy

- **Névoa de guerra:** um desconhecido aparece como `72–86`. O intervalo encolhe a cada semana, sempre contém o valor real e **a média dele não entrega a resposta**. A personalidade só aparece no fim da observação.
- **Negociação:** o jogador pesa salário, multa, bônus de Major, função, duração e o tamanho do projeto. O agente faz contraproposta, perde a paciência e vai embora. Oferecer o que ele pede sempre fecha.
- **Academy:** garotos de 16 a 18 anos com potencial escondido. Joia é raridade, e subir cedo demais cobra em forma e moral.

### 2.7 Cenários

| Cenário | Plano | Fantasia |
|---|---|---|
| Do Open Qualifier ao Major | Free | Cinco desconhecidos e um sonho |
| O Gigante Caído | Free | Reerguer a fnatic com a torcida cobrando |
| BR Last Dance | Free | FalleN, fer, coldzera, TACO e fnx, uma última vez |
| Desafio Semanal | Free | Mesma seed e mesma regra maluca para todos |
| O Gigante Falido | Pro | Elenco de elite, caixa vazio, organização fictícia |
| Era de Ouro 2016 | Pro | Defender o topo contra lendas de várias eras |

**Dificuldade medida** em 20 temporadas por linha, com escolhas automáticas e sem ajustar tática. São números para achar problemas grandes, não para afinar:

| Cenário | Bate a meta respondendo ao acaso | Bate a meta ignorando tudo | Demitido ignorando tudo |
|---|---|---|---|
| Open Qualifier | 15 em 20 | 12 em 20 | 4 em 20 |
| Gigante Caído | 5 em 20 | 2 em 20 | 5 em 20 |
| BR Last Dance | 7 em 20 | 5 em 20 | 0 em 20 |
| Desafio Semanal | 6 em 20 | 6 em 20 | 4 em 20 |
| Gigante Falido | 10 em 20 | 8 em 20 | 8 em 20 |
| Era de Ouro 2016 | 8 em 20 | 8 em 20 | 0 em 20 |

**Ponto a melhorar:** ignorar o vestiário custa moral, torcida e emprego, mas em alguns cenários ainda não custa resultado (Era de Ouro e Desafio Semanal empatam). As respostas ao acaso também vendem estrelas, o que mascara o efeito. Vale observar gente de verdade antes de mexer.

---

## 3. Plano para estourar de novo

### 3.1 O loop viral

```
Momento forte → Card em um clique → Post com a seed → Amigo joga o MESMO mundo → Compara → Posta
```

A diferença para um card comum é o **código da seed** (`RTM-XXXXXXX`). O post vira um desafio jogável: "fui demitido na semana 9 com esse time, quem aguenta mais?".

### 3.2 Os cinco cards

| Card | Gatilho | Por que alguém posta |
|---|---|---|
| **Última Hora** | Transferência grande, zebra, notícia do dia | Parece manchete de verdade |
| **Campeão do Major** | Título ou melhor campanha | Orgulho |
| **Drama no Vestiário** | Dilema de alta urgência | "O que você faria?" gera resposta |
| **Demitido** | Confiança zerada ou falência | Fracasso engraçado viaja mais que vitória |
| **Desafio Semanal** | Fim da temporada na seed da semana | Comparação direta |

Os dados já saem prontos de `exportShareCardData`. O PNG deve ser desenhado no navegador, em 1200×675 para X e Discord e 1080×1920 para stories.

**Regras do card:** legível em miniatura, marca pequena, uma frase forte, código da seed sempre visível e botão de copiar o texto junto.

> **Cuidado:** o card "Última Hora" não pode se passar por publicação real da HLTV. Use identidade própria do Road to Major e a palavra "simulação". Sem isso, o primeiro print fora de contexto vira problema com jogador, clube e veículo.

### 3.3 Aquisição orgânica

| Canal | O que fazer | Métrica |
|---|---|---|
| **X/Twitter** | Desafio na segunda, ranking na sexta, melhores demissões no domingo | Sessões por card |
| **Discord** | Canal por semana de desafio, ligas entre servidores | Retorno na semana seguinte |
| **Criadores BR** (perfil Gaules, Apoka, Liminha) | Levar pronta a "Seed do Criador": um mundo batizado por ele, para o chat jogar junto | Partidas iniciadas por seed |
| **Europa e CIS** | Inglês primeiro, depois russo. O dataset já é global | Conclusão da semana 1 por idioma |
| **Majors reais** | Cenário do torneio no dia em que ele começa | Pico de novos jogadores |

**Como abordar criadores:** entregar uma experiência de 20 minutos que renda live, com a seed e uma regra especial prontas. Não usar nome, rosto ou voz de ninguém sem autorização escrita.

### 3.4 Primeira sessão

A meta é chegar ao primeiro dilema em menos de um minuto e ao primeiro round em menos de três:

1. Escolher cenário e nome do técnico. Sem cadastro.
2. Primeira reunião com a diretoria, já com três respostas.
3. Uma cena de vestiário ligada ao elenco.
4. Veto e partida.
5. Coletiva, feed reagindo e o primeiro card oferecido.

### 3.5 O que medir

| Etapa | Evento | Pergunta |
|---|---|---|
| Ativação | `first_match_finished` | A pessoa viu o jogo de verdade? |
| Hábito | `week_advanced` (5 ou mais) | O loop prende? |
| Viral | `card_shared`, `seed_opened` | Cada jogador traz quantos? |
| Retorno | volta em 7 dias | O Desafio Semanal funciona? |
| Receita | `pro_viewed`, `pro_started` | O Pro interessa? |

Antes de investir em divulgação, medir a base com os jogadores atuais. Não há número de referência confiável hoje, então as metas saem dessa primeira leitura.

---

## 4. Plano para gerar dinheiro

### 4.1 A promessa

**O jogo inteiro é grátis.** Sem energia, sem anúncio no meio da partida, sem caixa surpresa e sem vantagem comprada. O Pro vende **conteúdo, conveniência e identidade**. Nenhuma flag de plano altera partida, salário ou sorteio.

### 4.2 Os planos

| | Free | Pro Manager | Founder |
|---|---|---|---|
| **Preço** | R$ 0 | R$ 14,90 por mês | R$ 79,90 uma vez |
| Carreira completa e infinita | ✅ | ✅ | ✅ |
| Cenários | 4 | Todos | Todos |
| Saves | 3, no navegador | Ilimitados, na nuvem | Ilimitados, na nuvem |
| Cards compartilháveis | Todos | Todos | Todos |
| Desafio Semanal | Joga e compartilha | Entra no ranking | Entra no ranking |
| Editor de Database | Não | ✅ | ✅ |
| Telemetria avançada de scouting | Não | ✅ | ✅ |
| Cosméticos da organização | Não | ✅ | ✅ |
| Selo e mural | Não | Não | ✅ |

**Telemetria avançada** são gráficos e comparações melhores sobre a **mesma** informação. A névoa baixa na mesma velocidade para todos.

### 4.3 Atenção ao preço do Founder

R$ 79,90 equivalem a **5,4 mensalidades**. Quem ficaria seis meses ou mais paga menos com o vitalício, e o custo de nuvem dessa pessoa não acaba. Recomendação:

- Vender o Founder em **lote limitado e com data para acabar**, como campanha de lançamento.
- Depois, oferecer um plano anual.
- Prometer "vitalício enquanto o jogo existir", por escrito.

### 4.4 Riscos que precisam de decisão antes de cobrar

1. **Direitos de imagem e marca.** Um projeto gratuito de fã e um produto pago são coisas diferentes. Nomes e fotos de jogadores, logos de clubes, "HLTV" e "Major" têm dono. As fotos vêm de servidores do bo3.gg e da Liquipedia, que têm regras próprias de uso e de atribuição.
   *Caminho sugerido:* consulta jurídica antes da primeira cobrança; versão paga pronta para rodar com nomes fictícios e um Editor de Database em que a comunidade troca os dados; nenhum cenário Pro anunciado com nome ou rosto de jogador.
2. **Cenário Era de Ouro 2016.** Hoje usa SK Gaming e jogadores reais dentro de um item pago. É o ponto de maior exposição. Pode ir para o Free ou ganhar nomes fictícios.
3. **Validação no servidor.** O plano atual vive no navegador e serve só para demonstração. Com cobrança, plano, ranking e saves precisam ser conferidos no servidor.
4. **Ranking honesto.** O placar semanal precisa refazer a carreira no servidor a partir da seed e da lista de decisões. A engine é determinística, então isso é possível.

---

## 5. Arquitetura

### Módulos

| Arquivo | Papel |
|---|---|
| `types.ts` | Contrato completo, comentado |
| `rng.ts` | Sorteio com seed, desafio semanal e código do card |
| `worldGen.ts`, `playerFactory.ts`, `names.ts` | Mundo, cenários e jogadores |
| `dynamics.ts` | Overall, química, força, finanças e ranking |
| `season.ts`, `tournament.ts` | Calendário, torneios e premiação |
| `matchEngine.ts`, `mapGeometry.ts` | Veto, partida, pausas, radar e estatística |
| `narrative.ts`, `narrativeLibrary.ts`, `feed.ts` | Histórias, consequências e feed |
| `market.ts` | Scouting, negociação, elenco e academy |
| `monetization.ts`, `storage.ts` | Planos em modo demonstração e armazenamento |
| `careerStore.ts` | Fluxo da carreira, saves e cards |
| `index.ts` | Porta de entrada para a UI |

### Regras da engine

- **Estado é dado puro**, cabe em JSON. Uma temporada completa ocupa cerca de 530 kB, então três saves cabem no navegador.
- **Funções públicas não alteram o que recebem**, o que encaixa direto no React.
- **O sorteio mora no save.** Fechar o navegador e voltar dá no mesmo futuro.
- **Keyframes não entram no save.** Só o resumo da partida.

### Como a UI usa

```ts
const fm = await import('./fm'); // sob demanda: o módulo carrega os datasets

let career = fm.createNewCareer({ scenarioId: 'open_qualifier', managerName: 'Matheus' });

// 1. Veto: o usuário age nos passos do slot 0, a engine responde pelo rival (slot 1)
const { fixture, squads, bestOf, isLan } = fm.prepareMatch(career)!;
let veto = fm.createVeto(bestOf, fixture.teamIds);
while (!veto.done) {
  const map = fm.suggestVetoMap(veto, squads)!;          // na tela: o mapa que o usuário clicou
  veto = fm.applyVetoStep(veto, map);
  veto = fm.autoCompleteVeto(veto, squads, 1);
}

// 2. Série: um LiveMatchState por mapa, até alguém fechar
const rng = fm.createRng(career.rngState);
const maps = [];
const wins = [0, 0];
for (const { map } of veto.maps) {
  if (Math.max(...wins) === Math.ceil(bestOf / 2)) break;
  let match = fm.createLiveMatch(...squads, map, career.plan, rng, isLan);
  while (match.status === 'live') {
    if (match.teams[0].losingStreak >= 3) match = fm.callTacticalTimeout(match, 'calm_tilt').match;
    match = fm.simulateNextRound(match);                 // match.rounds.at(-1)!.frames → radar
  }
  wins[match.winner!]++;
  maps.push(match);
}

// 3. Resultado, dilemas e próxima semana
career = fm.completeMatchAndUpdateCareer(career, fm.buildSeriesResult(fixture.id, bestOf, maps));
for (const event of fm.openEvents(career)) career = fm.applyEventChoice(career, event.id, event.choices[0].id);
career = fm.advanceWeek(career);
```

**Cinco cuidados para a tela:**

1. Overall de rival vem de `visibleOvr` ou do relatório do olheiro. Ler `player.ovr` direto entrega a névoa.
2. Potencial da base vem de `AcademyProspect.potentialRange`.
3. Depois de cada partida, olhar `pendingFixture` de novo: o Major tem dias com dois jogos.
4. Radar: links como traços grossos, nodes como círculos, jogadores por cima. Interpolar entre keyframes.
5. Ações de elenco e mercado (`setPlayerRole`, `runBootcamp`, `assignScout`, `submitOffer`, `finalizeSigning`, `promoteProspect`...) devolvem `{ state, ok, message }`. Guarde o `state` e mostre a `message`.

---

## 6. Roadmap

Cada fase só começa quando a anterior passa no portão. A ordem segue dependência, não calendário.

| Fase | Entrega | Portão de saída |
|---|---|---|
| **0. Engine** (feita) | `src/fm/`, testes, este plano | Testes e typecheck passando |
| **1. Primeira sessão** | Tela inicial, inbox, elenco, veto, radar ao vivo, feed | Uma pessoa nova termina a semana 1 sem ajuda |
| **2. Temporada completa** | Mercado, scouting, academy, calendário, bootcamp, saves | Cinco testadores terminam uma temporada e querem outra |
| **3. Viral** | PNG dos cinco cards, link com seed, Desafio Semanal | Cards trazem sessões novas medidas |
| **4. Beta aberto** | Inglês, métricas, balanceamento com dados reais | Retorno em 7 dias estável |
| **5. Receita** | Parecer jurídico, conta, nuvem, pagamento, ranking validado | Primeiro ciclo de cobrança sem suporte manual |
| **6. Mundo vivo** | Oferta de emprego após demissão, técnicos com estilo, seleções, multiplayer assíncrono | A definir com a comunidade |

### Ideias guardadas para depois

- **Job market do técnico:** ser demitido e receber proposta de um time menor.
- **Rivalidades com memória:** o time que eliminou você no RMR volta com provocação.
- **Modo comissão:** dois amigos dividem a mesma carreira, um cuida do vestiário e outro da tática.
- **Replay do Major:** a final em um vídeo curto gerado a partir do radar.

---

## 7. Decisões que são do Matheus

| Decisão | Recomendação | Por quê |
|---|---|---|
| Nomes e fotos reais na versão paga | Parecer jurídico antes de cobrar | Maior risco do projeto |
| Era de Ouro 2016 no Pro | Mover para o Free ou usar nomes fictícios | Hoje vende jogadores reais |
| Founder a R$ 79,90 | Lote limitado | Vitalício compete com a mensalidade |
| Identidade do card "Última Hora" | Marca própria, com "simulação" | Evita se passar pela HLTV |
| O que fazer com a carreira v1 | Manter no ar até a fase 2 | Ninguém perde save |
