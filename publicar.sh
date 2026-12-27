#!/usr/bin/env bash
# Atualiza o projeto na VPS: baixa o código, reconstrói e confere. Uso: ./publicar.sh
set -euo pipefail
cd "$(dirname "$0")"

[ -f .env ] || { echo "Falta o arquivo .env. Veja docs/publicar.md."; exit 1; }
valor() { grep "^$1=" .env | tail -1 | cut -d= -f2-; }
for nome in CHAVE_API LLM_URL LLM_CHAVE POSTGRES_PASSWORD COMPOSE_FILE; do
  [ -n "$(valor "$nome")" ] || { echo "Preencha $nome no arquivo .env."; exit 1; }
done
if [ "$(valor POSTGRES_PASSWORD)" = "somente-desenvolvimento" ]; then
  echo "Troque a POSTGRES_PASSWORD de exemplo por uma senha forte."
  exit 1
fi

git pull --ff-only
docker compose up -d --build --remove-orphans

if [[ "$(valor COMPOSE_FILE)" == *https* ]]; then
  site="https://$(valor SITE)"
else
  porta=$(valor WEB_PORT)
  site="http://127.0.0.1:${porta:-8080}"
fi
bash .github/conferir.sh "$site" "$(valor CHAVE_API)"
docker image prune -f >/dev/null
