# Treino de troca de função (modo Carreira)

O técnico treina um jogador do elenco para jogar em outra função. Vale só na Carreira: o Ultimate Team não muda.

## O que já existia

| Sistema | Como funciona | Como a troca usa |
|---|---|---|
| Funções | Cinco: IGL, AWP, Entry, Lurker e Support (`ANCHOR` no código, âncora na defesa) | As mesmas cinco. Nenhuma função nova |
| Plano de evolução | `depth/growPlan.ts`: um jogador, um assunto, prazo sabido antes. Uma vaga, ou duas com assistente tático nível 3 | Divide as mesmas vagas. Um jogador não faz os dois ao mesmo tempo |
| Agenda da semana | Cinco dias; cada bloco ensina mais a certas funções (`growth.ts`, `LESSONS`) | Os dias que ensinam a função nova adiantam o treino |
| Atributos e overall | Nove atributos; `roleScore` pesa cada um conforme a função | A diferença entre as duas funções diz quanto o overall anda |
| Química | Duplas têm sinergia por função; o extrato diz por que mudou | As duplas mudam sozinhas com a função; a troca entra no extrato |
| Jogadas | Cada função tem um lugar na jogada (`castPlay`) | O elenco troca de lugar e perde parte do domínio do livro |
| Força do time | −1,5 por função sem titular | A tela mostra a força antes e depois |
| Save | JSON compactado; campos opcionais em `FmDepthState` | `rolePlans` e `roleMoves`, opcionais. Save antigo abre igual, sem migração |

## Regras

**Afinidade (5 a 98).** Sai de quanto overall ele perde com os atributos de hoje, da dificuldade da função nova (AWP e IGL são as mais difíceis), da idade acima de 22 e da ética de treino.

| Faixa | Afinidade | Prazo base | Queda no rendimento |
|---|---|---|---|
| Combina | 65 ou mais | 4 semanas | −1,5 |
| Dá para aprender | 40 a 64 | 7 semanas | −2,5 |
| Longe do jogo dele | menos de 40 | 11 semanas | −4 |

- **Prazo.** Quem treina bem ganha uma semana. Cada sessão individual na agenda adianta 0,5 semana, e cada dia que ensina a função nova, 0,15.
- **Queda temporária.** Só em campo, em pontos de força, e diminui conforme o treino anda. Entra na partida ao vivo e na chance que a tela mostra. O overall da ficha não muda durante o treino.
- **Fadiga.** +4 por semana.
- **Risco.** De 3% a 40%, menor com afinidade alta e assistente tático melhor. É fixado no começo. O sorteio usa a semente da carreira: recarregar não muda o resultado.
- **Fim com sucesso.** A função muda. Três atributos da função nova sobem 2, e o que mais marcava a antiga cai 2. O overall anda o que os pesos da função mandam, entre −8 e +2. Moral +5, relação +4. Se for titular: química −3 e domínio das jogadas −4.
- **Fim sem sucesso.** Segue na função antiga, sem perder atributo. Moral −8.
- **Depois.** 12 semanas até outro treino de função com o mesmo jogador.
- **Parar no meio.** Moral −3 e o progresso se perde. A tela avisa antes do botão e pede confirmação.

**Reação do jogador.** Pesa a relação com o técnico, a afinidade, a ambição, o temperamento, a idade, se ele é destaque ou reserva e se há vaga na função nova.

| Reação | Efeito no começo |
|---|---|
| Topa | Moral +2 |
| Aceita | Moral −3 |
| Só obrigado | Moral −8, relação −6 |
| Recusa | Não começa. Muda se a relação ou a situação mudar |

**Quem não pode:** emprestado, quem está de saída, quem está em plano de evolução, quem terminou um treino de função há menos de 12 semanas, com ou sem sucesso e o AWP com promessa ativa de ser o AWP titular (a promessa precisa ser cumprida antes).

## Onde aparece

- **Tática e treino › Funções:** o elenco com a função de cada um e quem está treinando; ao lado, a escolha com tudo que muda antes do clique. Isso inclui o que vem se der certo (função que o time perde, química, jogadas, moral, relação), se não der, e a espera até o próximo treino.
- **Ficha do jogador:** a mesma escolha e o andamento. A função em treino aparece ao lado da atual, também na tabela do elenco.
- **Notícias do clube:** começo e fim, com ou sem sucesso.
- **Caixa de entrada:** no meio do treino o jogador pede sessões individuais (dá para prometer, e a promessa é cobrada); no fim, a carta do assistente ou do jogador.
- **Registro do dia, extrato da química e da relação:** uma linha com o motivo.

## Fora desta versão

- Clubes rivais não retreinam os próprios jogadores.
- Garoto do academy só muda de função depois de subir.
- Função secundária, com o jogador rendendo em duas ao mesmo tempo.
- Matéria própria no portal de notícias do circuito.
