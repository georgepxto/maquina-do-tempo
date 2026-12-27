"""Rotas da linha do tempo: commits, diffs e arquivos."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query, status

from app.banco import pool
from app.modelos import ArquivoSaida, CommitDetalhe, CommitResumo
from app.rotas.repositorios import NAO_ENCONTRADO, IdRepositorio, obter

router = APIRouter(
    prefix="/repositorios/{repositorio_id}", tags=["linha do tempo"], responses=NAO_ENCONTRADO
)

Hash = Annotated[str, Path(pattern="^[0-9a-f]{40}$", description="Hash completo do commit")]

COLUNAS_RESUMO = """
    c.ordem, c.hash, c.autor, c.data, c.titulo, c.total_linhas,
    count(m.id) AS arquivos,
    coalesce(sum(m.adicionadas), 0) AS adicionadas,
    coalesce(sum(m.removidas), 0) AS removidas
"""


@router.get("/commits")
def listar_commits(
    repositorio_id: IdRepositorio,
    arquivo: Annotated[
        str | None,
        Query(max_length=1000, description="Só os commits que mexeram neste arquivo"),
    ] = None,
) -> list[CommitResumo]:
    """Do mais antigo para o mais novo. Com `arquivo`, as linhas contadas são só as dele."""
    with pool.connection() as conexao:
        obter(conexao, repositorio_id)
        if arquivo is None:
            linhas = conexao.execute(
                f"""
                SELECT {COLUNAS_RESUMO}
                FROM commits c LEFT JOIN mudancas m ON m.commit_id = c.id
                WHERE c.repositorio_id = %s
                GROUP BY c.id ORDER BY c.ordem
                """,
                [repositorio_id],
            ).fetchall()
        else:
            # A consulta recursiva junta os nomes antigos do arquivo: começa pelo nome
            # pedido e segue cada renomeação para trás.
            linhas = conexao.execute(
                f"""
                WITH RECURSIVE nomes (caminho) AS (
                    SELECT %(arquivo)s::text
                    UNION
                    SELECT m.caminho_antigo
                    FROM nomes n
                    JOIN mudancas m ON m.caminho = n.caminho AND m.caminho_antigo IS NOT NULL
                    JOIN commits c ON c.id = m.commit_id AND c.repositorio_id = %(id)s
                )
                SELECT {COLUNAS_RESUMO}
                FROM commits c JOIN mudancas m ON m.commit_id = c.id
                WHERE c.repositorio_id = %(id)s AND m.caminho IN (SELECT caminho FROM nomes)
                GROUP BY c.id ORDER BY c.ordem
                """,
                {"id": repositorio_id, "arquivo": arquivo},
            ).fetchall()
    return [CommitResumo.model_validate(linha) for linha in linhas]


@router.get("/commits/{hash_}")
def buscar_commit(repositorio_id: IdRepositorio, hash_: Hash) -> CommitDetalhe:
    with pool.connection() as conexao:
        commit = conexao.execute(
            f"""
            SELECT c.id, c.corpo, {COLUNAS_RESUMO}
            FROM commits c LEFT JOIN mudancas m ON m.commit_id = c.id
            WHERE c.repositorio_id = %s AND c.hash = %s
            GROUP BY c.id
            """,
            [repositorio_id, hash_],
        ).fetchone()
        if commit is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Commit não encontrado")
        mudancas = conexao.execute(
            """
            SELECT caminho, caminho_antigo, tipo, adicionadas, removidas, diff
            FROM mudancas WHERE commit_id = %s ORDER BY caminho
            """,
            [commit["id"]],
        ).fetchall()
    return CommitDetalhe.model_validate(commit | {"mudancas": mudancas})


@router.get("/arquivos")
def listar_arquivos(repositorio_id: IdRepositorio) -> list[ArquivoSaida]:
    """Arquivos do projeto. Quem foi renomeado aparece só com o nome atual."""
    with pool.connection() as conexao:
        obter(conexao, repositorio_id)
        # Vale o último acontecimento de cada caminho. "saiu" é o nome antigo de um
        # arquivo renomeado.
        linhas = conexao.execute(
            """
            WITH eventos AS (
                SELECT m.caminho, c.ordem, m.tipo
                FROM mudancas m JOIN commits c ON c.id = m.commit_id
                WHERE c.repositorio_id = %(id)s
                UNION ALL
                SELECT m.caminho_antigo, c.ordem, 'saiu'
                FROM mudancas m JOIN commits c ON c.id = m.commit_id
                WHERE c.repositorio_id = %(id)s AND m.caminho_antigo IS NOT NULL
            ), resumo AS (
                SELECT caminho,
                       count(*) FILTER (WHERE tipo <> 'saiu') AS commits,
                       (array_agg(tipo ORDER BY ordem DESC, (tipo = 'saiu')))[1] AS ultimo
                FROM eventos GROUP BY caminho
            )
            SELECT caminho, commits, ultimo <> 'removido' AS existe
            FROM resumo WHERE ultimo <> 'saiu'
            ORDER BY caminho
            """,
            {"id": repositorio_id},
        ).fetchall()
    return [ArquivoSaida.model_validate(linha) for linha in linhas]
