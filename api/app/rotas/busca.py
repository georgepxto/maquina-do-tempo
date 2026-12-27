"""Busca nos trechos, sem a LLM. Mostra o que ela recebe em cada pergunta."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.banco import pool
from app.modelos import TrechoEncontrado
from app.rotas.repositorios import NAO_ENCONTRADO, IdRepositorio, obter
from app.seguranca import Protegida
from app.servicos import busca, embeddings
from app.servicos.busca import Modo

router = APIRouter(prefix="/repositorios/{repositorio_id}", tags=["busca"], responses=NAO_ENCONTRADO)


@router.get(
    "/busca",
    dependencies=[Protegida],
    responses={503: {"description": "IA ou banco fora do ar"}},
)
def buscar_trechos(
    repositorio_id: IdRepositorio,
    texto: Annotated[str, Query(min_length=2, max_length=500, examples=["economizar memória"])],
    limite: Annotated[int, Query(ge=1, le=20)] = 8,
    modo: Annotated[Modo, Query(description="Para comparar as formas de busca")] = Modo.hibrida,
) -> list[TrechoEncontrado]:
    with pool.connection() as conexao:
        obter(conexao, repositorio_id)
    with embeddings.respondendo():
        vetor = embeddings.gerar_um(texto)  # sem segurar uma conexão enquanto a IA trabalha
    with pool.connection() as conexao:
        linhas = busca.buscar(conexao, repositorio_id, texto, vetor, limite, modo=modo)
    return [TrechoEncontrado.model_validate(linha) for linha in linhas]
