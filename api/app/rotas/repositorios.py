"""Rotas de repositórios.

Os valores vão sempre separados do SQL, no lugar de cada %s. Juntar texto do
usuário dentro do comando abriria a porta para SQL injection.
"""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, HTTPException, Path, status
from psycopg import Connection

from app.banco import pool
from app.modelos import RepositorioEntrada, RepositorioSaida, separar_endereco
from app.seguranca import Protegida
from app.servicos import importacao

router = APIRouter(prefix="/repositorios", tags=["repositórios"])

# Limite do tipo integer do Postgres.
IdRepositorio = Annotated[int, Path(ge=1, le=2_147_483_647)]
NAO_ENCONTRADO = {404: {"description": "Não encontrado"}}

SELECT_REPOSITORIOS = """
    SELECT r.id, r.dono, r.nome, r.status, r.erro, r.branch, r.criado_em,
           count(c.id) AS total_commits,
           min(c.data) AS primeiro_commit,
           max(c.data) AS ultimo_commit,
           (SELECT count(*) FROM trechos t JOIN commits x ON x.id = t.commit_id
            WHERE x.repositorio_id = r.id AND t.calcular) AS trechos_total,
           (SELECT count(*) FROM trechos t JOIN commits x ON x.id = t.commit_id
            WHERE x.repositorio_id = r.id AND t.calcular
              AND t.embedding IS NOT NULL) AS trechos_lidos
    FROM repositorios r
    LEFT JOIN commits c ON c.repositorio_id = r.id
"""


def obter(conexao: Connection, repositorio_id: int) -> RepositorioSaida:
    """Devolve o repositório ou responde 404."""
    linha = conexao.execute(
        SELECT_REPOSITORIOS + " WHERE r.id = %s GROUP BY r.id", [repositorio_id]
    ).fetchone()
    if linha is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Repositório não encontrado")
    return RepositorioSaida.model_validate(linha)


@router.post(
    "",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Protegida],
    responses={409: {"description": "Repositório já importado ou em andamento"}},
)
def importar(entrada: RepositorioEntrada, tarefas: BackgroundTasks) -> RepositorioSaida:
    """Começa a importação e responde na hora. Acompanhe em GET /repositorios/{id}."""
    dono, nome = separar_endereco(entrada.url)
    with pool.connection() as conexao:
        # Um comando só resolve três casos sem brecha entre conferir e gravar:
        # repositório novo entra, um que falhou recomeça e os outros são recusados.
        linha = conexao.execute(
            """
            INSERT INTO repositorios (dono, nome) VALUES (%s, %s)
            ON CONFLICT (lower(dono), lower(nome)) DO UPDATE
                SET status = 'na_fila', erro = NULL, atualizado_em = now()
                WHERE repositorios.status = 'erro'
            RETURNING id
            """,
            [dono, nome],
        ).fetchone()
        if linha is None:
            raise HTTPException(
                status.HTTP_409_CONFLICT, "Este repositório já foi importado ou está em andamento"
            )
        repositorio = obter(conexao, linha["id"])

    # Executada pelo FastAPI depois que a resposta sai.
    tarefas.add_task(importacao.importar, repositorio.id)
    return repositorio


@router.get("")
def listar() -> list[RepositorioSaida]:
    with pool.connection() as conexao:
        linhas = conexao.execute(SELECT_REPOSITORIOS + " GROUP BY r.id ORDER BY r.id").fetchall()
    return [RepositorioSaida.model_validate(linha) for linha in linhas]


@router.get("/{repositorio_id}", responses=NAO_ENCONTRADO)
def buscar(repositorio_id: IdRepositorio) -> RepositorioSaida:
    with pool.connection() as conexao:
        return obter(conexao, repositorio_id)


@router.delete(
    "/{repositorio_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Protegida],
    responses=NAO_ENCONTRADO,
)
def apagar(repositorio_id: IdRepositorio) -> None:
    with pool.connection() as conexao:
        apagados = conexao.execute(
            "DELETE FROM repositorios WHERE id = %s", [repositorio_id]
        ).rowcount
    if apagados == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Repositório não encontrado")
