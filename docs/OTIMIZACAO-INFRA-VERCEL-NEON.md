# Consumo de infra: Vercel e Neon (CEN-310)

Auditoria de 26/12/2026 sobre `75750ab0`. Nada aqui tira função, muda visual ou regra de jogo.
**Medido** = rodado nesta máquina. **Estimado** = conta com premissa escrita ao lado.

## Resumo

| Medido | Antes | Depois | Diferença |
|---|---:|---:|---:|
| Pedidos de save ao reabrir o jogo com tudo em dia | 16 | 1 | −94% |
| Idas da função ao Neon nessa abertura | 53 | 8 | −85% |
| Saída do Neon nessa abertura | 3.672 KB | 1,3 KB | −99,9% |
| Saída do Neon ao entrar num aparelho novo | 1.838 KB | 407 KB | −78% |
| Resposta da API ao entrar num aparelho novo | 1.834 KB | 406 KB | −78% |
| Save de carreira na semana 12, como sai do banco | 961 KB | 239 KB | −75% |
| O mesmo save no disco do Postgres | 311 KB | 239 KB | −23% |
| Envios do save em jogo contínuo | até 2 por minuto | até 1 por minuto | −50% |
| Primeira partida em 3D (Inferno, veto incluído) | 16,4 MB | 11,3 MB | −31% |
| Arquivos do 3D conferidos de novo na partida seguinte | todos os de mapa, sempre | nenhum | −100% |

O disco cai menos que o tráfego porque o Postgres já comprime texto grande. Só que ele o entrega aberto: era na saída que se pagava.

## Como foi medido

- Rotas reais de `api/` sobre um Postgres local (PGlite), build de produção e Chrome, com o mesmo roteiro na base e na branch.
- Conta com cinco saves gerados pelo motor do jogo: carreira na semana 12 (961 KB), carreira nova (489 KB), solo, Ultimate e perfil.
- "Saída do Neon" é o corpo da resposta HTTP que o driver recebe. A fatura do Neon pode contar com pequena diferença.
- Partida: Arena do Ultimate em Inferno, 28 segundos de jogo. A soma é a do tamanho dos arquivos servidos.
- Nenhum banco nem painel de produção foi acessado. Não há aqui número da fatura real.

## Maiores vilões, em ordem

As linhas são as da base (`75750ab0`).

1. **Save inteiro lido para ser jogado fora.** `api/cloud-save.ts:85` buscava o texto no Neon e só depois via que o aparelho já tinha aquela versão. Custa saída do Neon e tempo de função.
2. **Oito pedidos por conferência.** `src/state/cloudSync.ts:170` pergunta por cada um dos oito saves, ao abrir e ao voltar para a aba depois de um minuto. Cada pedido fazia três consultas, uma depois da outra.
3. **A conferência rodava duas vezes ao abrir.** `src/v3/components/account/cloud.ts:224` recomeçava tudo quando o servidor confirmava a mesma conta que já estava lembrada.
4. **Save aberto no banco.** O envio do navegador já ia em gzip (`src/state/cloudCodec.ts`), mas o servidor descomprimia antes de gravar, e a leitura voltava aberta até o jogador.
5. **Save inteiro a cada 30 segundos de jogo.** `src/state/cloudSync.ts:107`. Cada envio é uma função e uma nova versão da linha no histórico do Neon.
6. **Arquivos do 3D sem compressão.** `.bin`, `.glb` e `.hdr` não estão na [lista de tipos que a Vercel comprime](https://vercel.com/docs/how-vercel-cdn-works/compression). A lista não se diz completa, então vale conferir o primeiro deploy.
7. **`/maps3d` sem regra de cache** no `vercel.json`: uns 65 MB em `.bin` conferidos a cada uso. Em `/models` e `/textures` o `stale-while-revalidate` é consumido pela CDN e não chega ao navegador: na prática, uma hora de cache.
8. **Pix aberto perguntando a cada 6 segundos por 15 minutos.** `PixPay.tsx:15`, até 150 pedidos por código abandonado, cada um com várias consultas.

### Olhado e sem ganho a fazer

- **`/api/liveops`, `/api/account?price=1`, `/api/account` (vagas), `/api/hall`, `/api/donors` e `/api/teams`** já têm cache público. Conferido no site atual: `/api/liveops` e o preço respondem `x-vercel-cache: HIT`. Aumentar o prazo só atrasaria a trava de pagamento e os eventos.
- **`/api/track`**: só a visita e os marcos do funil saem do navegador. O aviso de presença não tem quem o chame.
- **`/api/error`** é limitado a 20 por minuto por IP. **`/api/metrics`** só é usado pelo painel.
- **Polling**: dos `setInterval` de `src`, só dois falam com o servidor: o do Pix, que já parava com a aba oculta, e o da licença do launcher, a cada 10 minutos. Os de `OnlineScreen`, `CareerGate` e afins estão em telas que `main.tsx` não alcança mais.
- **Conexões**: todas as rotas já usam o driver HTTP do Neon. Não há conexão presa.
- **Crons e middleware**: não existem.

## O que mudou

### Save na nuvem
- **O banco decide se o texto sai.** A versão conhecida entra na consulta, e o que não mudou volta sem o texto.
- **`pull-many`**: um pedido para todos os saves. Os pedidos feitos em até 20 ms se juntam em `cloudWire.ts`. O que não couber numa resposta (2,5 MB guardados) vem marcado e é buscado sozinho. Servidor antigo responde 400 e o jogo volta ao pedido por save.
- **Gzip no banco**: `gz1:<bytes>:<base64>`, só nos slots `v3-*`. O que o navegador comprimiu é o que fica gravado, sem comprimir de novo. Save antigo, aberto, segue legível e passa ao formato novo quando for gravado. Sem migration.
- **Uma conferência ao abrir.** Se algum save tropeçou, ele é refeito quando a conta responde.
- **Intervalo entre envios de 30 para 60 segundos.** O save mora no aparelho o tempo todo. Sair da aba ou fechar continua mandando na hora, e o fim da partida agora sobe em 2,5 segundos, sem esperar o intervalo.
- Já existiam e continuam: comparação de conteúdo antes de enviar, espera de 2,5 s, nada durante a partida.
- **Só o que mudou (31/12/2026).** Um dia de carreira muda cerca de 1 KB, e virar a semana, de 65 a 92 KB, de um save que viaja com 180 a 300 KB. O jogo lembra, na memória da aba, do texto que a conta já tem e manda a receita para montar o novo (`push-delta`, `src/state/cloudDelta.ts`). O servidor (`server/cloud-save-delta.ts`) confere a versão e o SHA-256 do resultado e grava o save **inteiro**, no `gz1:` de sempre. Se não der para montar, responde 422 e o jogo manda tudo na mesma hora.
  - Em sessões simuladas de 30 a 32 minutos com o motor do jogo, os envios caíram de 76% a 85%.
  - A base vem da memória da função (até 24 MB). Quando não está lá, o servidor lê aquele save do Neon uma vez, cerca de 250 KB.
  - Voltar o servidor não estraga nada: o anterior recusa `push-delta` com 400, o jogo manda o save inteiro, e o banco só tem formatos que ele já lê.

### Arquivos do 3D
- **Versão no endereço** (`?v=`), tirada do conteúdo no build (`scripts/heavy-assets.ts`), com cache de um ano só quando ela está lá. Cada mapa tem a sua. Isso também impede código novo de ler mapa velho.
- **Gzip no build**: 47 arquivos, de 36,3 MB para 18,6 MB. Todos foram abertos e comparados byte a byte com o original: idênticos.
- `public/`, desenvolvimento, testes e launcher seguem com os arquivos abertos.
- Os demais ícones (`/events`, `/partners`, `/staff`) ganharam a regra de uma hora que `/art` já tinha.

### Outros
- **CSP**: relatório causado por extensão do navegador não acorda mais o banco, e o `report-to` deixa o navegador juntar relatórios num pedido. O jogo em si não gerou nenhum na capa, no veto e na partida.
- **Pix**: depois de 3 minutos, pergunta a cada 12 segundos. Voltar do aplicativo do banco confere na hora. Máximo por código: de 150 para 90.

## Estimativa mensal

Premissa, não medição: 1.000 jogadores com conta, 20 sessões cada, uma volta à aba por sessão, 30 minutos na carreira **mexendo sem parar** (o pior caso dos envios), save de 961 KB.

| Estimado por mês | Antes | Depois |
|---|---:|---:|
| Invocações de conta e save | 1,7 milhão | 0,66 milhão |
| Saída do Neon nas conferências | 110 GB | menos de 0,1 GB |
| Envio de saves para a função (Fast Origin Transfer) | 290 GB | 145 GB |
| 1.000 primeiras partidas em 3D (Fast Data Transfer) | 16,4 GB | 11,3 GB |

Contas: invocações = 20.000 × (1 + 16 + 8 + 60) contra 20.000 × (1 + 1 + 1 + 30). Saída = 20.000 × (3,67 + 1,84 MB). Envio = 20.000 × 60 ou 30 × 242 KB.

Em dinheiro, pelos preços públicos consultados em 26/12/2026 (Vercel: US$ 0,60 por milhão de invocações e US$ 0,06 a 0,43 por GB de origem; Neon: US$ 0,09 por GB acima de 500 GB):
- Transferência de origem: **US$ 9 a 62 por mês** a menos, conforme a região.
- Invocações: perto de US$ 0,60 a menos.
- Neon: 110 GB cabem nos 500 GB dos planos pagos, então ali a economia é folga e tempo de computação. No plano grátis, o limite é 5 GB.

O valor real depende do número de jogadores e do plano.

### Suspensão automática do Neon
- Conferir saves com tudo em dia ocupa o banco por 8 consultas curtas, e não 53 com o texto inteiro.
- Aba parada não faz consulta nenhuma, e nada foi criado que rode sozinho.
- Quem joga continua acordando o banco: com movimento constante, ele não dorme. O que cai é o trabalho feito acordado.

## Cuidados ao publicar

- **Volta de versão.** Um servidor anterior a esta mudança não abre o save comprimido. O jogo mostraria "gravado por um jogo mais novo" e **não** o sobrescreveria. Se for preciso voltar, publique antes com `CLOUD_SAVE_GZIP=0`: os saves voltam a ser gravados abertos conforme cada um for salvo. Reverter o código direto deixa os já comprimidos ilegíveis até ele voltar.
- **Prévia da Vercel** grava aberto, porque pode dividir o banco com uma produção mais velha. O site anterior usa outros slots e não é afetado.
- **Troca de aparelho.** Se o navegador morrer sem avisar (queda de energia), o outro aparelho pode estar até 60 s atrás, e não 30 s. O save daquele aparelho continua nele.
- **Mapas, modelos e sons vêm do Cloudflare R2.** `maps3d/`, `models/` e `audio/` não são publicados na Vercel: o build os tira de `dist/` e o jogo os baixa do bucket (`R2_URL`, em `scripts/heavy-assets.ts`; `VITE_R2_ASSETS_URL` troca o endereço, e vazia volta para a própria origem). **Mudou um arquivo de `public/maps3d`, `public/models` ou `public/audio`? Rode `npm run r2:sync` antes do deploy** (confira antes com `npm run r2:sync -- --dry-run`; credenciais e regras no `CLAUDE.md`). No bucket, os `.bin` e `.glb` que encolhem pelo menos 10% estão em gzip, **sem** `Content-Encoding`: quem descomprime é o jogo. São 72,0 MB, contra 89,6 MB em `public/`. O `?v=` muda sozinho com o arquivo: se o R2 ainda tiver o antigo, o navegador guarda o antigo no endereço novo por um ano.

## Só documentado

Nada disto foi aplicado.

1. **Índices** (criar com `CONCURRENTLY`, em janela combinada, depois de ver se já existem). O código cita os três primeiros, mas nenhum arquivo os cria:
   ```sql
   CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_events_type_time ON events (type, created_at);
   CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_events_created ON events (created_at);
   CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_client_errors_ts ON client_errors (ts);
   CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_online_sessions_seen ON online_sessions (last_seen);
   ```
   `rtm_saves` não precisa: a chave `(email, slot)` atende todas as consultas.
2. **Firewall da Vercel** para `/api/track`, `/api/error` e `/api/csp-report`: o limite de hoje vive na memória de cada instância.
3. **Histórico do Neon**: reduzir o prazo de restauração diminui o armazenamento, e também a proteção. É decisão do dono.
4. **`/api/bo3-edits`** lê o conteúdo inteiro mesmo quando responde 304. Nenhuma tela da v3 o chama; vale mexer só se voltar a ser usado.
5. **Texturas** em KTX2 poupariam mais, mas podem mudar a imagem. Fica fora por regra.

## Testes

Novos: `server/cloud-save-storage.test.ts`, `src/state/cloudWire.test.ts`, `src/state/syncRhythm.test.ts`, `src/v3/components/account/cloud.test.ts`, `src/v3/assets.test.ts` e os cabeçalhos em `server/security-headers.test.ts`.

- `npm run build`: passa. `tsc` das rotas de pagamento: passa.
- `npm run lint`: 65 problemas na base e os mesmos 65 aqui. Nenhum novo.
- Suíte completa, 2 workers: 3.930 de 3.932 passaram. `coach.test.ts` e `roleplay.test.ts` tiveram um teste cada estourando os 60 s, com a máquina em carga 32 para 8 núcleos. Rodados sozinhos, os 31 testes dos dois arquivos passam aqui e na base, e esses dois levam 9 s em ambas.
