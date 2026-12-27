"""Rotas da linha do tempo: commits, diffs e arquivos."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query, status

from app.banco import pool
from app.modelos import ArquivoSaida, CommitDetalhe, CommitResumo
from app.rotas.repositorios import NAO_ENCONTRADO, IdRepositorio, obter
from app.servicos.busca import NOMES_DO_ARQUIVO
from app.servicos.git import gerado_por_ferramenta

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
            linhas = conexao.execute(
                f"""
                {NOMES_DO_ARQUIVO}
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
    """Arquivos do projeto. Quem foi renomeado aparece com o nome atual e a história toda."""
    with pool.connection() as conexao:
        obter(conexao, repositorio_id)
        # Vale o último acontecimento de cada caminho. "saiu" é o nome antigo de um
        # arquivo renomeado.
        linhas = conexao.execute(
            """
            WITH RECURSIVE toques AS (
                SELECT m.caminho, m.caminho_antigo, m.tipo, c.ordem
                FROM mudancas m JOIN commits c ON c.id = m.commit_id
                WHERE c.repositorio_id = %(id)s
            ), eventos AS (
                SELECT caminho, ordem, tipo FROM toques
                UNION ALL
                SELECT caminho_antigo, ordem, 'saiu' FROM toques WHERE caminho_antigo IS NOT NULL
            ), atuais AS (
                SELECT caminho, (array_agg(tipo ORDER BY ordem DESC, (tipo = 'saiu')))[1] AS ultimo
                FROM eventos GROUP BY caminho
            ), nomes (atual, caminho) AS (
                SELECT caminho, caminho FROM atuais WHERE ultimo <> 'saiu'
                UNION
                SELECT n.atual, t.caminho_antigo
                FROM nomes n JOIN toques t ON t.caminho = n.caminho
                WHERE t.caminho_antigo IS NOT NULL
            )
            SELECT n.atual AS caminho, a.ultimo <> 'removido' AS existe,
                   count(DISTINCT t.ordem) AS commits,
                   array_agg(DISTINCT t.ordem ORDER BY t.ordem) AS ordens
            FROM nomes n
            JOIN atuais a ON a.caminho = n.atual
            JOIN toques t ON t.caminho = n.caminho
            GROUP BY n.atual, a.ultimo ORDER BY n.atual
            """,
            {"id": repositorio_id},
        ).fetchall()
    return [
        ArquivoSaida.model_validate(linha | {"gerado": gerado_por_ferramenta(linha["caminho"])}) for linha in linhas
    ]
