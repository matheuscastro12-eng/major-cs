# Road to Major — Desktop Launcher

Build local do app desktop (Tauri v2). Sem GitHub Actions — tudo roda na sua máquina.

## Pré-requisitos

- **Node.js** 20+ e **npm**
- **Rust** (via [rustup.rs](https://rustup.rs))
- **Tauri CLI**: `cargo install tauri-cli@^2`
- Dependências do sistema:
  - **Linux**: `sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev`
  - **macOS**: Xcode Command Line Tools
  - **Windows**: Visual Studio Build Tools + WebView2

## Dev local

```bash
npm run desktop:dev
```

## Build de produção

### macOS (.dmg)

```bash
./desktop/build-macos.sh
```

Saída: `src-tauri/target/release/bundle/dmg/Road to Major_*.dmg`

### Windows (.exe / .msi)

```powershell
.\desktop\build-windows.ps1
```

Saída: `src-tauri\target\release\bundle\msi\Road to Major_*.msi`

## Auto-update (assinatura)

1. Gere o par de chaves:
   ```bash
   npx @tauri-apps/cli signer generate -w ~/.tauri/road-to-major.key
   ```
2. Copie a **chave pública** para `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`.
3. Exporte a chave privada no build:
   ```bash
   export TAURI_SIGNING_PRIVATE_KEY=$(cat ~/.tauri/road-to-major.key)
   ```
4. Publique `latest.json` (veja `desktop/latest.json.example`) em `https://roadtomajor.com.br/releases/latest.json`.

## Ícones

Gere os ícones a partir de `public/favicon.png`:

```bash
python3 -c "
from PIL import Image
img = Image.open('public/favicon.png')
for s in [32, 128, 256]:
    name = {32:'32x32',128:'128x128',256:'128x128@2x'}[s]
    img.resize((s,s), Image.LANCZOS).save(f'src-tauri/icons/{name}.png')
img.resize((256,256), Image.LANCZOS).save('src-tauri/icons/icon.png')
img.resize((256,256), Image.LANCZOS).save('src-tauri/icons/icon.ico')
"
```
