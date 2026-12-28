-- Clube autoritativo, filas separadas (Rivals / Weekend Major / Draft) e índices de escala do Road to Ultimate.
-- Pode rodar mais de uma vez. NÃO aplicada em produção por este PR; rodar no Neon antes de liberar o Road to Ultimate.
-- Depende de scripts/migrations/2026-12-27-ut-online.sql (tabelas rtm_ult_rooms e rtm_ult_queue).

-- 1. Filas dedicadas e índices de limpeza/pareamento em rtm_ult_queue e rtm_ult_rooms.
ALTER TABLE rtm_ult_queue ADD COLUMN IF NOT EXISTS queue_mode TEXT NOT NULL DEFAULT 'rivals';
ALTER TABLE rtm_ult_queue ADD COLUMN IF NOT EXISTS account_email TEXT;
ALTER TABLE rtm_ult_queue ADD COLUMN IF NOT EXISTS match_form INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS rtm_ult_queue_mode_open_idx
  ON rtm_ult_queue (queue_mode, seen)
  WHERE room_code IS NULL;

CREATE INDEX IF NOT EXISTS rtm_ult_rooms_updated_idx
  ON rtm_ult_rooms (updated_at);

-- 2. Clube autoritativo do Road to Ultimate por conta (rtm_accounts.email).
-- Moedas, cartas possuídas, EVOs concluídas, elenco titular, ELO, divisão, metas semanais e progresso de Weekend Major e Draft.
CREATE TABLE IF NOT EXISTS rtm_ult_clubs (
  email TEXT PRIMARY KEY,
  club_name TEXT NOT NULL DEFAULT 'Meu Clube',
  club_tag TEXT NOT NULL DEFAULT 'CLB',
  coach_id TEXT,
  coins INT NOT NULL DEFAULT 0,
  elo INT NOT NULL DEFAULT 1000,
  division TEXT NOT NULL DEFAULT 'DIV_10',
  rivals_points INT NOT NULL DEFAULT 0,
  rivals_streak INT NOT NULL DEFAULT 0,
  rivals_best_streak INT NOT NULL DEFAULT 0,
  owned_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_squad JSONB NOT NULL DEFAULT '[]'::jsonb,
  weekend_state JSONB,
  draft_state JSONB,
  weekly_targets JSONB,
  version INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Registro autoritativo de partidas online (Rivals, Weekend Major, Draft e Amistoso).
-- Idempotente por match_id para evitar contabilização dupla.
CREATE TABLE IF NOT EXISTS rtm_ult_matches (
  match_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  room_code TEXT NOT NULL,
  email_a TEXT,
  email_b TEXT,
  score_a INT NOT NULL,
  score_b INT NOT NULL,
  winner_email TEXT,
  map_id TEXT,
  elo_delta_a INT NOT NULL DEFAULT 0,
  elo_delta_b INT NOT NULL DEFAULT 0,
  coins_a INT NOT NULL DEFAULT 0,
  coins_b INT NOT NULL DEFAULT 0,
  points_a INT NOT NULL DEFAULT 0,
  points_b INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rtm_ult_matches_email_a_idx ON rtm_ult_matches (email_a, created_at DESC);
CREATE INDEX IF NOT EXISTS rtm_ult_matches_email_b_idx ON rtm_ult_matches (email_b, created_at DESC);
