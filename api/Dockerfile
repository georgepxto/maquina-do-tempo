FROM python:3.13-slim

# A API usa o próprio Git para ler o histórico.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /projeto/api

# As dependências vêm antes do código: enquanto o requirements.txt não mudar, o Docker
# reaproveita esta camada e a construção leva segundos.
COPY api/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY api/app app
COPY db ../db

# Se alguém explorar uma falha na API, não será como administrador do container.
RUN useradd --create-home app
USER app

ENV PYTHONUNBUFFERED=1
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=8s --start-period=60s --start-interval=2s --retries=3 \
    CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/saude', timeout=7)"]

# --proxy-headers: quem fala com a API é o Caddy, e o IP do visitante vem em um cabeçalho.
# É seguro confiar nele porque a API não tem porta aberta para fora do Docker.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--no-access-log"]
