"""Perguntas sobre o histórico."""

from fastapi import APIRouter, HTTPException, status
from psycopg.types.json import Jsonb

from app.banco import pool
from app.modelos import Evidencia, PerguntaEntrada, PerguntaSaida, Status
from app.rotas.repositorios import NAO_ENCONTRADO, IdRepositorio, obter
from app.seguranca import Visitante
from app.servicos.limites import contar_pergunta
from app.servicos.perguntas import responder

router = APIRouter(
    prefix="/repositorios/{repositorio_id}/perguntas", tags=["perguntas"], responses=NAO_ENCONTRADO
)


@router.post(
    "",
    responses={
        409: {"description": "A importação ainda não terminou"},
        429: {"description": "Limite de perguntas do dia"},
        503: {"description": "IA ou banco fora do ar"},
    },
)
def perguntar(
    repositorio_id: IdRepositorio, entrada: PerguntaEntrada, visitante: Visitante
) -> PerguntaSaida:
    with pool.connection() as conexao:
        if obter(conexao, repositorio_id).status != Status.pronto:
            raise HTTPException(status.HTTP_409_CONFLICT, "Este repositório ainda não está pronto")

    if visitante is not None:
        contar_pergunta(visitante)

    # Sem segurar uma conexão do banco enquanto a LLM escreve.
    resultado = responder(repositorio_id, entrada.texto, entrada.arquivo, entrada.ate)
    evidencias = [Evidencia.model_validate(e) for e in resultado.evidencias]

    with pool.connection() as conexao:
        obter(conexao, repositorio_id)  # pode ter sido apagado nesse meio-tempo
        linha = conexao.execute(
            """
            INSERT INTO perguntas (repositorio_id, texto, resposta, situacao, evidencias)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id, texto, resposta, situacao, evidencias, criada_em
            """,
            [
                repositorio_id,
                entrada.texto,
                resultado.resposta,
                resultado.situacao,
                Jsonb([e.model_dump(mode="json") for e in evidencias]),
            ],
        ).fetchone()
    return PerguntaSaida.model_validate(linha)
