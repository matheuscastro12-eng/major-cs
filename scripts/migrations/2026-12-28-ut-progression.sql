-- Progressão autoritativa (Objetivos, Trilha de Estreia, pacotes ganhos, XP), ofertas do UT Draft e estado completo de economia no servidor.
-- Pode rodar mais de uma vez. NÃO aplicada em produção por este PR; rodar no Neon após 2026-12-28-ut-authoritative.sql.
-- Depende de scripts/migrations/2026-12-28-ut-authoritative.sql (tabela rtm_ult_clubs).

ALTER TABLE rtm_ult_clubs
  ADD COLUMN IF NOT EXISTS progression_state JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE rtm_ult_clubs
  ADD COLUMN IF NOT EXISTS draft_offers JSONB;

ALTER TABLE rtm_ult_clubs
  ADD COLUMN IF NOT EXISTS economy_state JSONB NOT NULL DEFAULT '{}'::jsonb;
