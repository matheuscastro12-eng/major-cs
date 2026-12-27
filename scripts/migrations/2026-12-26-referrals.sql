-- Indicação de amigos (server/referrals.ts) e o post de apoio no X (server/support-post.ts).
-- Pode rodar mais de uma vez. NÃO rodada. Sem estas tabelas a indicação fica desligada: o painel não aparece,
-- e o cadastro e o pagamento seguem iguais.
--
-- Como rodar em produção, no SQL Editor do Neon ou por: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <este arquivo>
BEGIN;

CREATE TABLE IF NOT EXISTS rtm_referral_codes (
  code        TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL UNIQUE,
  secret_hash TEXT,                          -- sha256 da chave que fica no aparelho: ver o progresso sem ter conta
  rewarded_at TIMESTAMPTZ,                   -- quando quem indicou ganhou a própria conta vitalícia
  gifts_given INT NOT NULL DEFAULT 0,        -- contas já dadas de presente por quem é vitalício (até 5)
  review_at   TIMESTAMPTZ,                   -- passou de 5 pagantes: conferir à mão (CRM, aba Integridade)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rtm_referrals (
  referred_email TEXT PRIMARY KEY,           -- o primeiro link vale
  code           TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rtm_referrals_code_idx ON rtm_referrals (code);

-- A mesma tabela de chaves das travas de pagamento.
CREATE TABLE IF NOT EXISTS rtm_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMIT;

-- Para ligar o pedido de apoio, com o número que fica no fim do endereço do post:
--   INSERT INTO rtm_settings (key, value) VALUES ('support_tweet_id', '1234567890123456789')
--   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
-- Para desligar:
--   DELETE FROM rtm_settings WHERE key = 'support_tweet_id';
