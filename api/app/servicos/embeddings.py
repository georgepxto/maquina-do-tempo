"""Transforma textos em embeddings usando o Ollama.

A pergunta e os trechos precisam passar pelo mesmo modelo: vetores de modelos
diferentes não podem ser comparados.
"""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from threading import Condition

import httpx

from app.config import config
from app.servicos import ollama
from app.servicos.ollama import ErroIA

registro = logging.getLogger("uvicorn.error")

DIMENSOES = 1024  # do bge-m3; a coluna "embedding" do banco tem o mesmo tamanho
LOTE = 32
TODAS_AS_CAMADAS = 99

_vez = Condition()
_perguntas = 0  # quantas estão sendo respondidas agora


class ModeloFalhou(ErroIA):
    """O Ollama respondeu, mas não conseguiu processar nenhum dos textos."""


@contextmanager
def respondendo() -> Iterator[None]:
    """Segura a leitura em segundo plano enquanto alguém espera uma resposta.

    A LLM e este modelo não cabem juntos na placa de vídeo. Sem a pausa, um tiraria o
    outro da memória a cada lote, e a pergunta demoraria muito mais.
    """
    global _perguntas
    with _vez:
        _perguntas += 1
    try:
        yield
    finally:
        with _vez:
            _perguntas -= 1
            _vez.notify_all()


def esperar_perguntas() -> None:
    with _vez:
        _vez.wait_for(lambda: _perguntas == 0)


def gerar(textos: list[str], na_placa: bool = True) -> list[list[float] | None]:
    """Um vetor por texto, na mesma ordem.

    O vetor é None se o modelo falhar em um texto específico. Um trecho sem
    embedding não justifica perder a importação inteira.
    """
    vetores: list[list[float] | None] = []
    with ollama.abrir() as cliente:
        for i in range(0, len(textos), LOTE):
            lote = textos[i : i + LOTE]
            try:
                vetores += _pedir(cliente, lote, na_placa)
            except _FalhaNoTexto:
                vetores += [_pedir_um(cliente, texto, na_placa) for texto in lote]
    falhas = vetores.count(None)
    if falhas:
        registro.warning("%s de %s trechos ficaram sem embedding", falhas, len(textos))
    if textos and falhas == len(textos):
        raise ModeloFalhou("O modelo de embeddings não conseguiu processar os textos")
    return vetores


def funcionando() -> bool:
    """Separa "estes textos são um problema" de "o modelo não está funcionando"."""
    try:
        gerar(["teste"])
    except ErroIA:
        return False
    return True


def gerar_um(texto: str) -> list[float]:
    """O vetor de uma pergunta, calculado no processador.

    A LLM ocupa quase toda a memória da placa de vídeo. Se este modelo também fosse
    para ela, um tiraria o outro da memória a cada pergunta, e só recarregar a LLM leva
    de 5 a 9 segundos. No processador, um texto curto leva menos de 0,2 segundo.
    """
    return gerar([texto], na_placa=False)[0]


class _FalhaNoTexto(Exception):
    pass


def _pedir_um(cliente: httpx.Client, texto: str, na_placa: bool) -> list[float] | None:
    try:
        return _pedir(cliente, [texto], na_placa)[0]
    except _FalhaNoTexto:
        return None


def _pedir(cliente: httpx.Client, textos: list[str], na_placa: bool) -> list[list[float]]:
    corpo = {
        "model": config.modelo_embeddings,
        "input": textos,
        # Quantas camadas do modelo vão para a placa. É preciso dizer nos dois casos: sem
        # isso, o Ollama reaproveita o modelo onde ele já estiver, e a importação ficava
        # no processador se alguém tivesse feito uma pergunta antes.
        "options": {"num_gpu": TODAS_AS_CAMADAS if na_placa and config.placa_de_video else 0},
    }
    resposta = ollama.enviar(cliente, "/api/embed", corpo)
    if resposta.status_code in (400, 500):
        raise _FalhaNoTexto
    if resposta.is_error:
        raise ErroIA(f"O Ollama respondeu com o erro {resposta.status_code}")

    vetores = resposta.json()["embeddings"]
    if len(vetores) != len(textos) or any(len(v) != DIMENSOES for v in vetores):
        raise ErroIA(
            f"O modelo {config.modelo_embeddings} não gera vetores de {DIMENSOES} números"
        )
    return vetores
