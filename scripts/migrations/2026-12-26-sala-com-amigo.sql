-- Salas da carreira com um amigo (/online?sala=CODIGO). Pode rodar mais de uma vez. NÃO rodada.
-- Sem estas tabelas, só /api/room responde erro: a carreira solo não passa por aqui.
-- Uma sala ocupa cerca de 0,3 MB: o mundo e as duas mesas vão em gzip.
CREATE TABLE IF NOT EXISTS rooms (
  code        TEXT PRIMARY KEY CHECK (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  -- LOBBY: falta o amigo. ATIVA: em jogo.
  status      TEXT NOT NULL DEFAULT 'LOBBY' CHECK (status IN ('LOBBY', 'ATIVA')),
  -- Trava otimista: toda gravação diz qual versão leu, e só passa se ela ainda valer.
  version     INT NOT NULL DEFAULT 1,
  season      INT NOT NULL DEFAULT 1,
  week        INT NOT NULL DEFAULT 1,
  -- Quando o assistente assume por quem não marcou Pronto. Não há cron: quem consulta depois disso vira a semana.
  deadline_at TIMESTAMPTZ,
  seed        TEXT NOT NULL,
  world       BYTEA,
  -- Formato da sala. Servidor mais velho que ela se recusa a abrir.
  engine_rev  INT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rooms_updated_idx ON rooms (updated_at);

CREATE TABLE IF NOT EXISTS room_seats (
  code        TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  seat        INT NOT NULL CHECK (seat IN (0, 1)),
  nick        TEXT NOT NULL,
  -- SHA-256 do token que só o navegador do técnico tem.
  token_hash  TEXT NOT NULL,
  -- Reservado para ligar o assento a uma conta.
  email       TEXT,
  club_id     TEXT NOT NULL,
  desk        BYTEA,
  -- Semana absoluta em que o técnico marcou Pronto.
  ready_week  INT,
  seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (code, seat),
  -- Reserva do clube: quem chega depois no mesmo recebe erro.
  UNIQUE (code, club_id)
);

CREATE TABLE IF NOT EXISTS room_offers (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  week        INT NOT NULL,
  seat        INT NOT NULL,
  player_id   TEXT,
  kind        TEXT NOT NULL CHECK (kind IN ('LANCE', 'LIVRE', 'MULTA', 'TROCA')),
  terms       JSONB NOT NULL,
  status      TEXT NOT NULL,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_offers_code_idx ON room_offers (code, week);

CREATE TABLE IF NOT EXISTS room_duels (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL REFERENCES rooms (code) ON DELETE CASCADE,
  week        INT NOT NULL,
  seat_a      INT NOT NULL,
  seat_b      INT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('AMISTOSO', 'OFICIAL')),
  status      TEXT NOT NULL,
  best_of     INT NOT NULL,
  season      INT NOT NULL,
  season_week INT NOT NULL,
  event       TEXT,
  orders      JSONB,
  result      JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_duels_code_idx ON room_duels (code, created_at DESC);
