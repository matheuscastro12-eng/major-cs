# Sala com um amigo

Duas pessoas, cada uma com um clube, no mesmo circuito: `/online?sala=CODIGO`. Para criar, `/online?sala=nova`. Sem `?sala=`, `/online`
continua levando ao Ultimate Team, como antes. Nenhuma tela do jogo aponta para cá ainda.

## Antes de ligar

1. Rodar `scripts/migrations/2026-12-26-sala-com-amigo.sql` no banco. Pode rodar mais de uma vez. Sem ela, `/api/room` responde erro e
   o resto do jogo não muda.
2. Publicar. Não há variável de ambiente nova: a rota usa `DATABASE_URL`.

## Como funciona

- O navegador manda ordens de uma lista fechada, e o servidor refaz cada uma no motor. Ele nunca aceita mundo nem mesa prontos.
- `rooms.world` guarda o circuito, e `room_seats.desk`, o que é de cada técnico. Os dois vão em gzip.
- Toda gravação é uma instrução SQL só, presa à versão lida (`rooms.version`). Quem perde a corrida lê de novo e refaz.
- A semana vira no segundo Pronto. Depois de 48 horas, basta um: quem consultar vira a semana, e o assistente joga pelo outro. Se
  ninguém deu Pronto, ela espera.
- A página pergunta por novidades a cada 5, 15 ou 30 segundos, conforme o tempo parado, e não pergunta com a aba escondida. Sem
  novidade, o servidor não abre o mundo.

## Mexeu no motor da carreira?

O servidor usa `server/room-engine.js`, o motor num arquivo só. Gere de novo e ponha no mesmo commit:

```
node scripts/build-room-engine.ts
```

`server/room-engine.test.ts` falha enquanto ele estiver velho. Se o formato da sala mudar, suba `ENGINE_REV` em
`src/v3/engine/career/room/host.ts`: um servidor mais antigo se recusa a abrir sala mais nova.
