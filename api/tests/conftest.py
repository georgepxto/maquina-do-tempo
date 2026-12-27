"""Peças usadas por vários testes. O pytest carrega este arquivo sozinho."""

import os
import re
import subprocess
import zlib
from contextlib import contextmanager
from pathlib import Path

import pytest

BANCO_DE_TESTE = "maquina_do_tempo_teste"
CHAVE = "chave-de-teste"

# Antes de qualquer teste importar a configuração: ela é lida uma vez só, e nenhum
# teste pode enxergar o banco de verdade.
os.environ["POSTGRES_DB"] = BANCO_DE_TESTE
os.environ["CHAVE_API"] = CHAVE
if not (Path(__file__).parents[2] / ".env").exists():
    os.environ.setdefault("POSTGRES_USER", "teste")
    os.environ.setdefault("POSTGRES_PASSWORD", "teste")


class Repo:
    def __init__(self, pasta):
        self.pasta = pasta
        self.git("init", "-q", "-b", "main")

    def git(self, *argumentos, data="2026-01-02T03:04:05-03:00"):
        pessoa = {"NAME": "Ana Júlia", "EMAIL": "ana@exemplo.com", "DATE": data}
        ambiente = os.environ | {
            "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_CONFIG_NOSYSTEM": "1",
            **{f"GIT_{papel}_{k}": v for papel in ("AUTHOR", "COMMITTER") for k, v in pessoa.items()},
        }
        subprocess.run(["git", *argumentos], cwd=self.pasta, env=ambiente, check=True, capture_output=True)

    def escrever(self, caminho, conteudo):
        arquivo = self.pasta / caminho
        arquivo.parent.mkdir(parents=True, exist_ok=True)
        arquivo.write_bytes(conteudo if isinstance(conteudo, bytes) else conteudo.encode())

    def commit(self, mensagem, dia="2026-01-02"):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", mensagem, data=f"{dia}T03:04:05-03:00")


@pytest.fixture
def repo(tmp_path):
    return Repo(tmp_path)


@pytest.fixture(scope="session")
def aplicacao():
    """A API ligada a um banco só de testes. Os seus dados não são tocados."""
    import psycopg

    from app.config import RAIZ, config

    assert config.postgres_db == BANCO_DE_TESTE

    administracao = psycopg.conninfo.make_conninfo(config.conexao, dbname="postgres")
    try:
        with psycopg.connect(administracao, autocommit=True) as conexao:
            conexao.execute(f"DROP DATABASE IF EXISTS {BANCO_DE_TESTE} WITH (FORCE)")
            conexao.execute(f"CREATE DATABASE {BANCO_DE_TESTE}")
    except psycopg.OperationalError:
        if os.environ.get("EXIGIR_BANCO"):
            raise
        pytest.skip("Banco desligado")
    with psycopg.connect(config.conexao) as conexao:
        conexao.execute((RAIZ / "db" / "schema.sql").read_text(encoding="utf-8"))  # as migrações rodam com a API

    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app, headers={"X-API-Key": CHAVE}) as cliente:
        yield cliente


@pytest.fixture
def api(aplicacao):
    """Cada teste começa com o banco vazio."""
    from app.banco import pool

    with pool.connection() as conexao:
        conexao.execute("TRUNCATE repositorios, uso RESTART IDENTITY CASCADE")
    return aplicacao


def embeddings_de_mentira(textos, na_placa=True):
    """Conta palavras em 1024 posições: textos com palavras em comum ficam próximos."""
    vetores = []
    for texto in textos:
        vetor = [0.0] * 1024
        for palavra in re.findall(r"\w+", texto.lower()):
            vetor[zlib.crc32(palavra.encode()) % 1024] += 1
        vetores.append(vetor)
    return vetores


@pytest.fixture
def github(api, repo, monkeypatch):
    """Troca o GitHub pelo repositório do teste e o Ollama por embeddings de mentira."""
    from app.servicos import embeddings, importacao, leitura
    from app.servicos.git import _clonar_endereco

    @contextmanager
    def clonar(dono, nome):
        with _clonar_endereco(repo.pasta.as_uri()) as pasta:
            yield pasta

    monkeypatch.setattr(importacao, "clonar", clonar)
    monkeypatch.setattr(embeddings, "gerar", embeddings_de_mentira)
    # Sem a thread: a leitura termina antes de a importação devolver a resposta.
    monkeypatch.setattr(leitura, "acordar", leitura.calcular_pendentes)
    return repo
