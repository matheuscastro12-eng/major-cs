-- Apoio mensal opcional de quem já é vitalício (server/supporter.ts).
-- Pode rodar mais de uma vez. NÃO rodada. O primeiro checkout também cria a tabela sozinho; sem ela, ninguém apoia e
-- todo o resto da conta segue igual. Nada aqui muda rtm_accounts: o apoio não decide acesso.
--
-- Como rodar em produção, no SQL Editor do Neon ou por: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <este arquivo>
BEGIN;

CREATE TABLE IF NOT EXISTS rtm_supporters (
  email           TEXT PRIMARY KEY,                          -- a conta. Sai junto quando ela é excluída
  customer_id     TEXT NOT NULL UNIQUE,                      -- o cliente no Stripe, um por conta
  subscription_id TEXT,                                      -- a assinatura que vale
  status          TEXT NOT NULL DEFAULT 'none',              -- 'none' = abriu o checkout e não assinou; o resto é o do Stripe
  since           TIMESTAMPTZ,                               -- primeira assinatura
  paid_until      TIMESTAMPTZ,                               -- fim do mês pago
  ending          BOOLEAN NOT NULL DEFAULT false,            -- cancelada: vale até paid_until
  synced_at       TIMESTAMPTZ NOT NULL DEFAULT '-infinity',  -- quando o Stripe foi lido
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMIT;
