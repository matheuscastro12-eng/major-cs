#!/usr/bin/env bash
# Compila cliente e servidor do GOTV como módulos laterais do Xash3D em WASM. Precisa de clang e wasm-ld 18+ e git.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# Fora do repositório: o emscripten traz testes que o vitest tentaria rodar.
cache="${GOTV_ENGINE_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/gotv-engine}"
out="$here/../src/v3/engine/gotvEngine/wasm"
XASH_COMMIT=833df889073b25503f912d85bd030256873f96da
EMSCRIPTEN_TAG=3.1.53
mkdir -p "$cache" "$out"
if [ ! -d "$cache/xash3d-fwgs" ]; then
  git init -q "$cache/xash3d-fwgs"
  git -C "$cache/xash3d-fwgs" fetch -q --depth 1 https://github.com/FWGS/xash3d-fwgs.git "$XASH_COMMIT"
  git -C "$cache/xash3d-fwgs" checkout -q FETCH_HEAD
  git -C "$cache/xash3d-fwgs" submodule -q update --init --depth 1 3rdparty/library_suffix
fi
[ -d "$cache/emscripten" ] || git clone -q --depth 1 --branch "$EMSCRIPTEN_TAG" https://github.com/emscripten-core/emscripten.git "$cache/emscripten"
x="$cache/xash3d-fwgs"; m="$cache/emscripten/system/lib/libc/musl"
flags=(--target=wasm32-unknown-emscripten -O2 -fPIC -fvisibility=hidden -nostdinc -std=gnu11 -Wall -Wno-unused-function -D__linux__
  -isystem "$cache/emscripten/system/include" -isystem "$cache/emscripten/system/include/compat" -isystem "$m/arch/emscripten" -isystem "$m/arch/generic" -isystem "$m/include"
  -isystem "$(clang -print-resource-dir)/include"
  -I"$x/common" -I"$x/engine" -I"$x/pm_shared" -I"$x/public" -I"$x/3rdparty/library_suffix/include" -I"$x/3rdparty/library_suffix" -I"$here/src")
for module in client server; do
  clang "${flags[@]}" -c "$here/src/$module.c" -o "$cache/$module.o"
  wasm-ld -shared --experimental-pic --allow-undefined --export-dynamic --no-entry --strip-all -o "$out/$module.wasm" "$cache/$module.o"
done
ls -l "$out"
