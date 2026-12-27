#!/usr/bin/env bash
set -euo pipefail

# Road to Major — Build macOS (.dmg / .app)
# Requisitos: Node.js 20+, Rust stable, Xcode command line tools.
# Execute de dentro da raiz do projeto.

echo "=== Road to Major — macOS Build ==="

export VITE_DESKTOP_LAUNCHER=1

echo "[1/3] Compilando TypeScript..."
npx tsc -b

echo "[2/3] Gerando bundle Vite..."
npx vite build

echo "[3/3] Compilando app Tauri..."
npx --yes @tauri-apps/cli@2 build

echo ""
echo "Pronto! O .dmg está em src-tauri/target/release/bundle/dmg/"
echo "O .app está em src-tauri/target/release/bundle/macos/"
