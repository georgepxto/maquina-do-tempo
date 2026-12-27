#!/usr/bin/env bash
# Confere um servidor no ar. Uso: conferir.sh ENDERECO CHAVE
set -euo pipefail
site=$1
chave=$2
falhas=0

esperar() { # descrição, código esperado, argumentos do curl
  local descricao=$1 esperado=$2 codigo
  shift 2
  codigo=$(curl -sS -o /tmp/corpo -w '%{http_code}' "$@" || true)
  if [ "$codigo" = "$esperado" ]; then
    echo "certo   $descricao ($codigo)"
  else
    echo "ERRADO  $descricao: veio $codigo, esperava $esperado"
    head -c 300 /tmp/corpo; echo
    falhas=$((falhas + 1))
  fi
}

for _ in $(seq 30); do curl -fsS -o /dev/null "$site/api/saude" 2>/dev/null && break; sleep 1; done

json='content-type: application/json'
esperar "API e banco no ar" 200 "$site/api/saude"
esperar "tela" 200 "$site/"
grep -q '<div id="root">' /tmp/corpo || { echo "ERRADO  a página não é a tela"; falhas=$((falhas + 1)); }
esperar "endereço interno da tela" 200 "$site/repositorios/1"
esperar "lista pública" 200 "$site/api/repositorios"
esperar "importar sem chave" 401 -X POST "$site/api/repositorios" -H "$json" -d '{"url":"https://github.com/a/b"}'
esperar "importar com chave errada" 401 -X POST "$site/api/repositorios" -H "$json" -H 'X-API-Key: errada' -d '{"url":"https://github.com/a/b"}'
esperar "endereço de fora do GitHub" 422 -X POST "$site/api/repositorios" -H "$json" -H "X-API-Key: $chave" -d '{"url":"https://gitlab.com/a/b"}'
esperar "apagar sem chave" 401 -X DELETE "$site/api/repositorios/1"
esperar "buscar sem chave" 401 "$site/api/repositorios/1/busca?texto=teste"

exit "$((falhas > 0))"
