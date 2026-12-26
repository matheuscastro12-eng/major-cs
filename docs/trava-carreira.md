# Trava da segunda temporada do Modo Carreira

Quem não tem a conta vitalícia joga uma temporada inteira. A trava nasce **desligada**.

## Uma chave só dela

| Chave no banco (`rtm_settings`) | Reserva na Vercel | Resposta de `/api/liveops` | O que trava |
|---|---|---|---|
| `carreira_paywall_gate` | `CARREIRA_PAYWALL_GATE` | `flags.carreiraPaywallGate` | segunda temporada do Modo Carreira |
| `paywall_gate` | `PAYWALL_GATE` | `flags.paywallGate` | Road to Pro e Pick'em do site anterior |

Uma não lê a outra. Ligar a do Modo Carreira não muda o site anterior, e o contrário também vale. O banco vence a reserva.
O que um aparelho lembrava da chave antiga não vale para a nova.

## Ligar e desligar

```sql
-- ligar
INSERT INTO rtm_settings (key, value) VALUES ('carreira_paywall_gate', 'on')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
-- desligar
UPDATE rtm_settings SET value = 'off', updated_at = now() WHERE key = 'carreira_paywall_gate';
```

A tabela sai de `scripts/migrations/2026-12-26-carreira-paywall-gate.sql`. Vale em até cinco minutos, sem novo deploy: é o
tempo que o navegador guarda a resposta. Sem a tabela, `CARREIRA_PAYWALL_GATE=on` faz o mesmo, mas pede novo deploy.

## O que muda para quem já joga

- Quem é grátis e já passou da primeira temporada para na trava. A carreira fica inteira no aparelho, abre a lista de
  carreiras e segue do mesmo ponto quando a conta for paga.
- Sem rede, vale a última resposta do servidor neste aparelho.

## Por que a trava é só no navegador

A carreira grátis mora só no aparelho: o servidor nunca a recebe, e `/api/cloud-save` já recusa qualquer save de conta não
paga (403). Não há ponto no servidor onde conferir a temporada. Quem mexer no próprio navegador destrava a própria carreira,
que não vale nada fora dali: guardar na conta e jogar em outro aparelho continuam exigindo a compra, conferida no servidor.
