"""Importação de um repositório: lê o histórico com o Git e grava no banco.

Roda em segundo plano, depois que a API já respondeu. Por isso nenhum erro pode
escapar daqui: não há mais ninguém esperando a resposta, e o motivo precisa ficar
gravado no repositório.
"""

import logging
from collections.abc import Iterator
from threading import Lock

from psycopg import Connection, OperationalError

from app.banco import pool
from app.servicos import embeddings
from app.servicos.git import Commit, ErroGit, clonar, ler_branch, ler_commits, ler_leia_me
from app.servicos.ollama import ErroIA
from app.servicos.trechos import Trecho, quebrar

registro = logging.getLogger("uvicorn.error")

# Uma importação por vez. As outras esperam aqui, com o status "na_fila".
_vez = Lock()


def importar(repositorio_id: int) -> None:
    with _vez:
        try:
            _importar(repositorio_id)
        except (ErroGit, ErroIA) as erro:
            _marcar_erro(repositorio_id, str(erro))
        except Exception:
            registro.exception("Falha ao importar o repositório %s", repositorio_id)
            _marcar_erro(repositorio_id, "Falha inesperada na importação")


def _importar(repositorio_id: int) -> None:
    with pool.connection() as conexao:
        linha = conexao.execute(
            """
            UPDATE repositorios SET status = 'importando', atualizado_em = now()
            WHERE id = %s RETURNING dono, nome
            """,
            [repositorio_id],
        ).fetchone()
    if linha is None:  # foi apagado enquanto esperava na fila
        return

    # Sem conexão aberta aqui: o clone e os embeddings podem levar minutos.
    with clonar(linha["dono"], linha["nome"]) as pasta:
        branch, commits = ler_branch(pasta), ler_commits(pasta)
        leia_me = ler_leia_me(pasta)
    trechos = [quebrar(commit) for commit in commits]
    vetores = iter(embeddings.gerar([t.texto for do_commit in trechos for t in do_commit]))

    # Tudo em uma transação só: ou entra o histórico inteiro, ou não entra nada.
    with pool.connection() as conexao:
        existe = conexao.execute(
            "SELECT 1 FROM repositorios WHERE id = %s FOR UPDATE", [repositorio_id]
        ).fetchone()
        if existe is None:  # foi apagado durante o clone
            return
        conexao.execute("DELETE FROM commits WHERE repositorio_id = %s", [repositorio_id])
        for ordem, (commit, do_commit) in enumerate(zip(commits, trechos, strict=True), start=1):
            _gravar_commit(conexao, repositorio_id, ordem, commit, do_commit, vetores)
        conexao.execute(
            """
            UPDATE repositorios
            SET status = 'pronto', erro = NULL, branch = %s, ultimo_hash = %s,
                leia_me = %s, atualizado_em = now()
            WHERE id = %s
            """,
            [branch, commits[-1].hash, leia_me, repositorio_id],
        )


def _gravar_commit(
    conexao: Connection,
    repositorio_id: int,
    ordem: int,
    commit: Commit,
    trechos: list[Trecho],
    vetores: Iterator[list[float] | None],
) -> None:
    commit_id = conexao.execute(
        """
        INSERT INTO commits (repositorio_id, hash, autor, data, ordem, titulo, corpo, total_linhas)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id
        """,
        [
            repositorio_id, commit.hash, commit.autor, commit.data, ordem,
            commit.titulo, commit.corpo, commit.total_linhas,
        ],
    ).fetchone()["id"]  # fmt: skip

    mudancas_ids = [
        conexao.execute(
            """
            INSERT INTO mudancas
                (commit_id, caminho, caminho_antigo, tipo, adicionadas, removidas, diff)
            VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id
            """,
            [commit_id, m.caminho, m.caminho_antigo, m.tipo, m.adicionadas, m.removidas, m.diff],
        ).fetchone()["id"]
        for m in commit.mudancas
    ]

    with conexao.cursor() as cursor:
        cursor.executemany(
            """
            INSERT INTO trechos (commit_id, mudanca_id, origem, texto, embedding)
            VALUES (%s, %s, %s, %s, %s::vector)
            """,
            [
                (
                    commit_id,
                    None if t.mudanca is None else mudancas_ids[t.mudanca],
                    "mensagem" if t.mudanca is None else "diff",
                    t.texto,
                    next(vetores),
                )
                for t in trechos
            ],
        )


def _marcar_erro(repositorio_id: int, motivo: str) -> None:
    try:
        with pool.connection() as conexao:
            conexao.execute(
                "UPDATE repositorios SET status = 'erro', erro = %s, atualizado_em = now() WHERE id = %s",
                [motivo, repositorio_id],
            )
    except OperationalError:
        # O banco caiu. Ao reiniciar, marcar_interrompidas() resolve.
        registro.error("Não foi possível gravar o erro do repositório %s", repositorio_id)


def marcar_interrompidas() -> None:
    """Se a API parou no meio de uma importação, ninguém vai terminá-la."""
    try:
        with pool.connection() as conexao:
            conexao.execute(
                """
                UPDATE repositorios
                SET status = 'erro', erro = 'A importação foi interrompida. Importe de novo.',
                    atualizado_em = now()
                WHERE status IN ('na_fila', 'importando')
                """
            )
    except OperationalError:
        registro.warning("Banco fora do ar: importações interrompidas não foram conferidas")
