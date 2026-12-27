-- Chave da trava da segunda temporada do Modo Carreira. Pode rodar mais de uma vez. NÃO rodada.
-- Sem a tabela ou sem a linha, a trava segue desligada. Não toca em paywall_gate, que é do site anterior.
-- Como ligar: docs/trava-carreira.md
CREATE TABLE IF NOT EXISTS rtm_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO rtm_settings (key, value) VALUES ('carreira_paywall_gate', 'off')
ON CONFLICT (key) DO NOTHING;
