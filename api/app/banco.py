"""Conexões com o Postgres.

O pool mantém algumas conexões abertas e as empresta às rotas, porque abrir uma
conexão nova a cada requisição é lento. Uso nas rotas:

    with pool.connection() as conexao:
        conexao.execute("SELECT ...", [valor])

Se o bloco termina bem, o pool faz COMMIT. Se dá erro, faz ROLLBACK.
"""

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import config

pool = ConnectionPool(
    config.conexao,
    min_size=1,
    max_size=5,
    timeout=5,
    open=False,  # quem abre é o main.py, quando a API inicia
    check=ConnectionPool.check_connection,  # troca conexões que caíram
    kwargs={"row_factory": dict_row},  # cada linha vem como dicionário
)
