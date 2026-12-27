# Road to Major — Build Windows (.exe / .msi)
# Requisitos: Node.js 20+, Rust stable, cargo-tauri (ou npx @tauri-apps/cli@2)
# Execute de dentro da raiz do projeto.

$ErrorActionPreference = "Stop"

Write-Host "=== Road to Major — Windows Build ===" -ForegroundColor Cyan

# 1. Build do frontend
$env:VITE_DESKTOP_LAUNCHER = "1"
Write-Host "[1/3] Compilando TypeScript..."
npx tsc -b
Write-Host "[2/3] Gerando bundle Vite..."
npx vite build

# 3. Build Tauri
Write-Host "[3/3] Compilando executavel Tauri..."
npx --yes @tauri-apps/cli@2 build

Write-Host ""
Write-Host "Pronto! O instalador esta em src-tauri/target/release/bundle/" -ForegroundColor Green
Write-Host "  .msi -> src-tauri/target/release/bundle/msi/"
Write-Host "  .exe -> src-tauri/target/release/bundle/nsis/"
