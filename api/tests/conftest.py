"""Peças usadas por vários testes. O pytest carrega este arquivo sozinho."""

import os
import subprocess

import pytest

BANCO_DE_TESTE = "maquina_do_tempo_teste"


class Repo:
    def __init__(self, pasta):
        self.pasta = pasta
        self.git("init", "-q", "-b", "main")

    def git(self, *argumentos):
        pessoa = {"NAME": "Ana Júlia", "EMAIL": "ana@exemplo.com", "DATE": "2026-01-02T03:04:05-03:00"}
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

    def commit(self, mensagem):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", mensagem)


@pytest.fixture
def repo(tmp_path):
    return Repo(tmp_path)


@pytest.fixture(scope="session")
def aplicacao():
    """A API ligada a um banco só de testes. Os seus dados não são tocados."""
    psycopg = pytest.importorskip("psycopg")
    os.environ["POSTGRES_DB"] = BANCO_DE_TESTE
    try:
        from app.config import RAIZ, config
    except ValueError:
        pytest.skip("Sem o arquivo .env")
    assert config.postgres_db == BANCO_DE_TESTE

    administracao = psycopg.conninfo.make_conninfo(config.conexao, dbname="postgres")
    try:
        with psycopg.connect(administracao, autocommit=True) as conexao:
            conexao.execute(f"DROP DATABASE IF EXISTS {BANCO_DE_TESTE} WITH (FORCE)")
            conexao.execute(f"CREATE DATABASE {BANCO_DE_TESTE}")
    except psycopg.OperationalError:
        pytest.skip("Banco desligado")
    with psycopg.connect(config.conexao) as conexao:
        conexao.execute((RAIZ / "db" / "schema.sql").read_text(encoding="utf-8"))

    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as cliente:
        yield cliente


@pytest.fixture
def api(aplicacao):
    """Cada teste começa com o banco vazio."""
    from app.banco import pool

    with pool.connection() as conexao:
        conexao.execute("TRUNCATE repositorios RESTART IDENTITY CASCADE")
    return aplicacao
