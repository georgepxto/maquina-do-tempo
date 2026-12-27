"""Conexões com o Postgres.

O pool mantém algumas conexões abertas e as empresta às rotas, porque abrir uma
conexão nova a cada requisição é lento. Uso nas rotas:

    with pool.connection() as conexao:
        conexao.execute("SELECT ...", [valor])

Se o bloco termina bem, o pool faz COMMIT. Se dá erro, faz ROLLBACK.
"""

import logging

from psycopg import OperationalError
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import RAIZ, config

registro = logging.getLogger("uvicorn.error")

pool = ConnectionPool(
    config.conexao,
    min_size=1,
    max_size=5,
    timeout=5,
    open=False,  # quem abre é o main.py, quando a API inicia
    check=ConnectionPool.check_connection,  # troca conexões que caíram
    kwargs={
        "row_factory": dict_row,  # cada linha vem como dicionário
        # O Postgres compilava a consulta da lista de repositórios antes de rodar: 330 ms de
        # preparo para 18 ms de trabalho. Isso só compensa em consultas muito maiores.
        "options": "-c jit=off",
    },
)


def aplicar_migracoes() -> None:
    """Aplica os arquivos de db/migracoes que ainda não rodaram neste banco.

    O schema.sql só é executado quando o banco é criado. Mudanças posteriores entram como
    um arquivo novo, para os bancos que já existem não precisarem ser apagados.
    """
    try:
        with pool.connection() as conexao:
            # Se duas cópias da API iniciarem juntas, a segunda espera a primeira.
            conexao.execute("SELECT pg_advisory_xact_lock(1)")
            conexao.execute(
                """
                CREATE TABLE IF NOT EXISTS migracoes (
                    nome text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now()
                )
                """
            )
            feitas = {linha["nome"] for linha in conexao.execute("SELECT nome FROM migracoes")}
            for arquivo in sorted((RAIZ / "db" / "migracoes").glob("*.sql")):
                if arquivo.name not in feitas:
                    conexao.execute(arquivo.read_text(encoding="utf-8"))
                    conexao.execute("INSERT INTO migracoes (nome) VALUES (%s)", [arquivo.name])
                    registro.info("Migração aplicada: %s", arquivo.name)
    except OperationalError:
        registro.warning("Banco fora do ar: as migrações não foram conferidas")
