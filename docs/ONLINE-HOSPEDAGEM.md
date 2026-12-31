# Hospedagem do online do Road to Ultimate

Rivals, Weekend Major, UT Draft e amistosos por código rodam em `scripts/ut-online-server.ts`: um processo Node ligado o tempo todo, com as salas e a fila na memória. O Postgres só é consultado para conferir a conta e gravar o resultado.

**Nada foi contratado, criado ou publicado.** Os arquivos estão em `deploy/ut-online/`.

## Onde hospedar

| | Oracle Always Free (A1.Flex) | Hostinger VPS que já existe |
| --- | --- | --- |
| Custo extra | zero | zero |
| Máquina | 2 núcleos ARM, 12 GB, 200 GB de disco, 10 TB de saída por mês | a do plano atual |
| Risco | falta de vaga na região; a Oracle pode recolher máquina ociosa | divide processador com o que já roda nela |

**Recomendação:** Oracle, com o Hostinger de reserva. Os limites da Oracle foram conferidos na [página oficial](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm) em 29/12/2026: 1.500 horas de OCPU e 9.000 GB-hora por mês. Textos antigos falam em 4 núcleos e 24 GB, que já não valem.

Cuidados com a Oracle:

- A máquina e o disco precisam ficar na região de origem da conta, senão são cobrados.
- "Out of host capacity" é falta de vaga: tente outro domínio de disponibilidade ou espere.
- Ela pode recolher a máquina que passar 7 dias com processador (p95), rede **e** memória abaixo de 20%. Com 2 processos, o servidor usa perto de 0,8 GB parado, menos de 7% de 12 GB. Para escapar da regra da memória, crie a máquina com **4 GB** (0,8 GB já são 20%, no limite) e acompanhe o aviso por e-mail no começo, com poucos jogadores.

## Quanto aguenta

Teste local de 29/12/2026 (`npm run ut-online:carga`): dois jogadores por sala, com veto, freeze, partida, chamadas e pausa, em máquina x86 de 8 núcleos dividida com outros trabalhos. O gerador de carga rodou na mesma máquina.

**Antes** (salas no banco, um processo, PGlite):

| Salas | Jogadores | Pedidos/s | p50 / p95 / p99 (ms) | Erros | Quedas | Núcleos | Memória |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 20 | 45 | 11 / 37 / 52 | 0 | 0 | 0,46 | 756 MB |
| 25 | 50 | 113 | 25 / 130 / 226 | 0 | 0 | 0,83 | 880 MB |
| 50 | 100 | 174 | 145 / 441 / 4.027 | 0,5% | 22 | 1,23 | 1.029 MB |
| 100 | 200 | 198 | 213 / 603 / 4.411 | 0,55% | 107 | 1,21 | 1.008 MB |

**Depois** (salas na memória; 2 processos em 5 salas, 4 nas demais):

| Salas | Jogadores | Pedidos/s | p50 / p95 / p99 (ms) | Erros | Quedas | Núcleos | Memória |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | 10 | 23 | 6 / 13 / 23 | 0 | 0 | não anotado | 502 MB |
| 50 | 100 | 224 | 3 / 7 / 9 | 0 | 0 | 0,81 | 1.396 MB |
| 100 | 200 | 448 | 3 / 9 / 16 | 0 | 0 | 1,33 | 1.602 MB |
| 200 | 400 | 891 | 7 / 79 / 279 | 0 | 0 | 2,30 | 1.980 MB |

O gargalo era gravar a sala inteira no banco a cada pedido, num processo só. Agora cada sala mora na memória de um processo, e o código dela diz qual.

**Para a Oracle com 2 núcleos, comece com teto de 100 salas (200 jogadores).** É estimativa: 100 salas usaram 1,33 núcleo em x86, e o ARM não foi medido. Rode o teste de carga na própria máquina antes de subir o teto. Passou do teto, quem tenta entrar recebe "Servidor cheio".

O teste usa salas por código. A fila e a entrega de sala entre processos têm teste automático (`server/ut-online-server.test.ts`), mas não foram medidas sob carga.

## Passo a passo

**1. Máquina** (Ubuntu 24.04): na Oracle, forma `VM.Standard.A1.Flex` com 2 OCPU. Libere as portas 80 e 443 na lista de segurança e no firewall do sistema.

**2. DNS:** um registro A de `online.roadtomajor.com.br` para o IP da máquina.

**3. Servidor, com Docker (recomendado):**

```bash
git clone <repositório> /opt/rtm && cd /opt/rtm
nano deploy/ut-online/.env      # DATABASE_URL=... (só aqui; nunca no repositório)
chmod 600 deploy/ut-online/.env
docker compose -f deploy/ut-online/docker-compose.yml up -d --build
```

O Caddy tira o certificado HTTPS sozinho. Se o VPS da Hostinger já usa as portas 80 e 443, suba só o serviço `online`, publique a porta em `127.0.0.1:8787` e aponte o proxy que já existe para ela.

**3b. Sem Docker, com systemd** (Node 22.18 ou mais novo):

```bash
sudo useradd -r rtm && sudo mkdir -p /etc/rtm
sudo cp deploy/ut-online/package.json /opt/rtm/package.json   # numa cópia só do servidor: instala apenas o driver do banco
cd /opt/rtm && sudo npm install --omit=dev
sudo nano /etc/rtm/ut-online.env && sudo chmod 600 /etc/rtm/ut-online.env
sudo cp deploy/ut-online/ut-online.service /etc/systemd/system/
sudo systemctl enable --now ut-online
```

Use o `deploy/ut-online/Caddyfile` no Caddy do sistema.

**4. Confira:** `curl https://online.roadtomajor.com.br/health` responde 200 com `"ok":true` e `"ranked":true`. Se algum processo parar de responder, vira 503. Se um cair, o servidor sai e o Docker ou o systemd o sobe de novo.

**5. Site:** na Vercel, crie `VITE_UT_SERVER_URL=https://online.roadtomajor.com.br/api/ut-online` e publique. O `connect-src` do `vercel.json` já libera esse endereço.

Para voltar atrás, apague a variável e publique: o site usa de novo a função `/api/ut-online` da Vercel. Não deixe parte dos jogadores em cada servidor, porque as filas são separadas.

## Variáveis

| Nome | Padrão | Para quê |
| --- | --- | --- |
| `DATABASE_URL` | vazio | contas e resultados. Sem ela, só amistoso e treino |
| `UT_WORKERS` | núcleos menos um, até 4 (compose: 2) | processos de partida |
| `UT_MAX_ROOMS` | 200 (compose: 100) | teto de salas |
| `UT_ORIGINS` | os dois endereços do site | quem pode chamar pelo navegador |
| `UT_TRUST_PROXY` | desligado (compose: 1) | ler o IP informado pelo proxy |

## Uso de Vercel e Neon

- **Vercel:** nenhuma chamada durante a partida. O site e as ações do clube seguem lá.
- **Neon:** consulta na entrada e gravação no fim, em vez de leitura e gravação a cada pedido.

## Limites conhecidos

- Reiniciar encerra as partidas em andamento, e elas não contam para ninguém. Atualize fora do pico.
- Um servidor só: se a máquina cair, o online para até ela voltar.
- A imagem Docker e a unidade do systemd não foram executadas (este ambiente não dá acesso ao Docker). O que foi testado: a mesma pasta que a imagem monta, com só o driver do banco instalado, subiu com 2 processos, respondeu `/health` e CORS e saiu limpa com SIGTERM, em x86.
