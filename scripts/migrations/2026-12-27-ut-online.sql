-- PvP ao vivo do Road to Ultimate pela Vercel (api/ut-online.ts, server/ut-online.ts): as salas em andamento e a fila.
-- Pode rodar mais de uma vez. NÃO rodada. Sem estas tabelas o online responde "não foi ativado" e o resto do jogo segue
-- igual; a função nunca as cria sozinha. Nada aqui lê ou muda outra tabela.
--
-- São UNLOGGED de propósito: cada partida regrava a própria linha umas três vezes por segundo, e tudo é descartável. O
-- WAL e o histórico do banco não crescem por causa delas. Se o banco reiniciar no meio, as partidas em andamento são
-- anuladas, sem vencedor. Moedas, ELO e histórico não moram aqui.
--
-- Como rodar em produção, no SQL Editor do Neon ou por: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <este arquivo>
-- Para desfazer: DROP TABLE IF EXISTS rtm_ult_rooms, rtm_ult_queue;
BEGIN;

CREATE UNLOGGED TABLE IF NOT EXISTS rtm_ult_rooms (
  code       TEXT PRIMARY KEY,                    -- o código que se manda ao amigo
  version    INT NOT NULL DEFAULT 1,              -- só grava quem leu a última
  state      TEXT NOT NULL,                       -- a sala inteira, comprimida. Contém as chaves de volta: não exponha
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()   -- parada há 15 minutos, sai
);
CREATE INDEX IF NOT EXISTS rtm_ult_rooms_updated_idx ON rtm_ult_rooms (updated_at);
-- Já vai comprimida: o banco não precisa tentar de novo a cada gravação, e limpa as versões velhas logo.
ALTER TABLE rtm_ult_rooms ALTER COLUMN state SET STORAGE EXTERNAL;
ALTER TABLE rtm_ult_rooms SET (autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 500,
  toast.autovacuum_vacuum_scale_factor = 0, toast.autovacuum_vacuum_threshold = 5000);

CREATE UNLOGGED TABLE IF NOT EXISTS rtm_ult_queue (
  conn      TEXT PRIMARY KEY,                     -- a conexão de quem espera
  club      JSONB NOT NULL,                       -- nome, sigla, ELO e as cinco cartas
  elo       INT NOT NULL,
  delta     BOOLEAN NOT NULL,
  heard     INT NOT NULL,
  since     TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen      TIMESTAMPTZ NOT NULL DEFAULT now(),   -- sem perguntar há 6 segundos, ninguém é pareado com ele
  room_code TEXT                                  -- a sala que o par achou
);
CREATE INDEX IF NOT EXISTS rtm_ult_queue_waiting_idx ON rtm_ult_queue (since) WHERE room_code IS NULL;

COMMIT;
