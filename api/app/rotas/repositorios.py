"""Rotas de repositórios.

A importação ainda é simulada: o repositório fica em "na_fila" até o Dia 4.

Os valores vão sempre separados do SQL, no lugar de cada %s. Juntar texto do
usuário dentro do comando abriria a porta para SQL injection.
"""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, status
from psycopg.errors import UniqueViolation

from app.banco import pool
from app.modelos import RepositorioEntrada, RepositorioSaida, separar_endereco

router = APIRouter(prefix="/repositorios", tags=["repositórios"])

# Limite do tipo integer do Postgres.
IdRepositorio = Annotated[int, Path(ge=1, le=2_147_483_647)]
NAO_ENCONTRADO = {404: {"description": "Repositório não encontrado"}}


@router.post(
    "",
    status_code=status.HTTP_202_ACCEPTED,
    responses={409: {"description": "Repositório já importado"}},
)
def importar(entrada: RepositorioEntrada) -> RepositorioSaida:
    dono, nome = separar_endereco(entrada.url)
    try:
        with pool.connection() as conexao:
            linha = conexao.execute(
                """
                INSERT INTO repositorios (dono, nome) VALUES (%s, %s)
                RETURNING id, dono, nome, status, criado_em
                """,
                [dono, nome],
            ).fetchone()
    except UniqueViolation:
        # Quem impede a duplicata é o índice único do banco. Conferir antes com um
        # SELECT falharia se dois pedidos iguais chegassem ao mesmo tempo.
        raise HTTPException(status.HTTP_409_CONFLICT, "Este repositório já foi importado") from None
    return RepositorioSaida.model_validate(linha)


@router.get("")
def listar() -> list[RepositorioSaida]:
    with pool.connection() as conexao:
        linhas = conexao.execute(
            "SELECT id, dono, nome, status, criado_em FROM repositorios ORDER BY id"
        ).fetchall()
    return [RepositorioSaida.model_validate(linha) for linha in linhas]


@router.get("/{repositorio_id}", responses=NAO_ENCONTRADO)
def buscar(repositorio_id: IdRepositorio) -> RepositorioSaida:
    with pool.connection() as conexao:
        linha = conexao.execute(
            "SELECT id, dono, nome, status, criado_em FROM repositorios WHERE id = %s",
            [repositorio_id],
        ).fetchone()
    if linha is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Repositório não encontrado")
    return RepositorioSaida.model_validate(linha)


@router.delete("/{repositorio_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NAO_ENCONTRADO)
def apagar(repositorio_id: IdRepositorio) -> None:
    with pool.connection() as conexao:
        apagados = conexao.execute(
            "DELETE FROM repositorios WHERE id = %s", [repositorio_id]
        ).rowcount
    if apagados == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Repositório não encontrado")
