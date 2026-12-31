#!/usr/bin/env bash
# ignoreCommand da Vercel (vercel.json). Atenção à semântica: sair com 0 PULA o build, sair com 1 SEGUE com ele.
#
# Só pula preview de branch comum. Produção, master, branches "preview/..." e qualquer caso
# inesperado (variável vazia, ambiente desconhecido) buildam.

ambiente="${VERCEL_ENV:-}"
branch="${VERCEL_GIT_COMMIT_REF:-}"

if [[ "$ambiente" == "preview" && -n "$branch" && "$branch" != "master" && "$branch" != preview/* ]]; then
  echo "Build pulado: \"$branch\" é preview de branch comum. Para forçar uma prévia, use uma branch com o prefixo preview/ (ex.: preview/$branch)."
  exit 0
fi

echo "Build segue: ambiente \"${ambiente:-vazio}\", branch \"${branch:-vazia}\"."
exit 1
