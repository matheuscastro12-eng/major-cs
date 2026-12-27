#!/bin/bash
# Baixa um lote pequeno de .dem reais, minera com demoparser2 e apaga os .dem logo em seguida.
set -u
B=https://huggingface.co/datasets/${DS:-blanchon/opencs2_dataset_demo}/resolve/main
cd /workspace/cs2-demo-mining
mkdir -p raw data/dem
for p in "$@"; do
  f=raw/$(basename "$p")
  curl -sL --retry 3 -o "$f" "$B/$p" || { echo "falha $p"; rm -f "$f"; continue; }
  if [ "$(head -c 7 "$f")" != "PBDEMS2" ]; then echo "nao e demo CS2: $p"; rm -f "$f"; continue; fi
  /workspace/.venv-cs2demo/bin/python mine-cs2-demos.py dem --dem "$f" --out-dir data/dem 2>&1 | tail -2
  rm -f "$f"
  echo "apagado $f; livre: $(df -h /workspace | tail -1 | awk '{print $4}')"
done
