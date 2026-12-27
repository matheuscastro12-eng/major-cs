# Instruções para agentes

## Mapas, modelos 3D e sons ficam no Cloudflare R2

**Alterou, criou ou apagou algo em `public/maps3d/`, `public/models/`, `public/textures/` ou `public/audio/`? Rode o sync antes de abrir PR e antes de qualquer deploy:**

```bash
npm run r2:sync -- --dry-run   # confira o que subiria; não precisa de credenciais
npm run r2:sync                # envia
```

O site não publica essas pastas na Vercel: ele as baixa do R2, com `?v=<hash>` calculado de `public/`, e o navegador guarda cada endereço por 1 ano. Se o deploy sair antes do sync, quem abrir o jogo guarda o arquivo antigo no endereço novo, e só outra mudança no arquivo conserta. Sem as credenciais, não faça o deploy: diga no PR que falta rodar o sync.

- **Bucket:** `road-to-major-assets`, nas chaves `maps3d/<arquivo>`, `models/<caminho>`, `textures/<caminho>` e `audio/<caminho>`.
- **URL pública atual:** `https://assets.roadtomajor.com.br` (`R2_URL`, em `scripts/heavy-assets.ts`).
- **Alternativa:** `https://pub-3ab0edd673bf468d9c1d5202f725669d.r2.dev`, o endereço r2.dev do mesmo bucket, continua funcionando. Para usá-lo, aponte `VITE_R2_ASSETS_URL` para ele. O `connect-src` do `vercel.json` libera os dois.
- **Credenciais**, só em variáveis de ambiente, nunca no repo: `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY` (token de API do R2 com leitura e escrita de objetos nesse bucket).

### Regras do que está no bucket

- `.bin`, `.glb` e `.hdr` ainda abertos vão em gzip nível 9 se perderem pelo menos 10%. Os que já são gzip (`_dress`, `_engine`, `_gi`, `_mini`, `_shape`) vão como estão. O script faz isso num diretório temporário; `public/` não muda.
- `.json`, `.webp`, `.png`, `.ogg` e `.mp3` nunca são comprimidos: o jogo os lê direto.
- **Nunca ponha `Content-Encoding`.** O jogo descomprime na mão; se o navegador descomprimisse antes, os mapas não abririam. Por isso, não envie arquivos por fora do script.
- O script pula o que já está igual e avisa do que sobra no bucket. `--prune` apaga as sobras: use só depois do deploy, porque o site no ar ainda pode pedir esses arquivos.
