"""Ponto de entrada: cria a API e registra as rotas."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from psycopg import OperationalError

from app.banco import aplicar_migracoes, pool
from app.rotas import busca, commits, perguntas, repositorios
from app.servicos import git, leitura
from app.servicos.importacao import marcar_interrompidas
from app.servicos.limites import LimiteAtingido
from app.servicos.ollama import ErroIA


@asynccontextmanager
async def ciclo_de_vida(_: FastAPI) -> AsyncIterator[None]:
    """O que vem antes do yield roda ao iniciar; o que vem depois, ao encerrar."""
    pool.open()
    aplicar_migracoes()
    marcar_interrompidas()
    git.apagar_sobras()
    leitura.iniciar()
    yield
    leitura.parar()
    pool.close()


app = FastAPI(
    title="Máquina do Tempo do Código",
    description="Importa o histórico de um repositório e responde por que o código mudou.",
    version="0.8.0",
    lifespan=ciclo_de_vida,
)

app.include_router(repositorios.router)
app.include_router(commits.router)
app.include_router(busca.router)
app.include_router(perguntas.router)


@app.exception_handler(OperationalError)
def banco_fora_do_ar(_: Request, __: OperationalError) -> JSONResponse:
    return JSONResponse({"detail": "Banco de dados fora do ar"}, status_code=503)


@app.exception_handler(ErroIA)
def ia_fora_do_ar(_: Request, erro: ErroIA) -> JSONResponse:
    return JSONResponse({"detail": str(erro)}, status_code=503)


@app.exception_handler(LimiteAtingido)
def limite_atingido(_: Request, erro: LimiteAtingido) -> JSONResponse:
    return JSONResponse({"detail": str(erro)}, status_code=429)


@app.get("/saude", tags=["sistema"])
def saude() -> dict[str, str]:
    with pool.connection() as conexao:
        conexao.execute("SELECT 1")
    return {"status": "ok"}
