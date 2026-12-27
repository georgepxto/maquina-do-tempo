"""Transforma textos em embeddings usando o Ollama.

A pergunta e os trechos precisam passar pelo mesmo modelo: vetores de modelos
diferentes não podem ser comparados.
"""

import logging

import httpx

from app.config import config

registro = logging.getLogger("uvicorn.error")

DIMENSOES = 1024  # do bge-m3; a coluna "embedding" do banco tem o mesmo tamanho
LOTE = 32


class ErroIA(Exception):
    """A IA falhou, com uma mensagem que pode ser mostrada ao usuário."""


def gerar(textos: list[str]) -> list[list[float] | None]:
    """Um vetor por texto, na mesma ordem.

    O vetor é None se o modelo falhar em um texto específico. Um trecho sem
    embedding não justifica perder a importação inteira.
    """
    vetores: list[list[float] | None] = []
    with _cliente() as cliente:
        for i in range(0, len(textos), LOTE):
            lote = textos[i : i + LOTE]
            try:
                vetores += _pedir(cliente, lote)
            except _FalhaNoTexto:
                vetores += [_pedir_um(cliente, texto) for texto in lote]
    falhas = vetores.count(None)
    if falhas:
        registro.warning("%s de %s trechos ficaram sem embedding", falhas, len(textos))
    if textos and falhas == len(textos):
        raise ErroIA("O modelo de embeddings não conseguiu processar os textos")
    return vetores


def gerar_um(texto: str) -> list[float]:
    return gerar([texto])[0]


class _FalhaNoTexto(Exception):
    pass


def _cliente() -> httpx.Client:
    # O primeiro pedido espera o modelo ser carregado na placa de vídeo.
    # trust_env=False: um proxy do sistema não deve entrar no caminho de um serviço local.
    return httpx.Client(
        base_url=config.ollama_url, timeout=httpx.Timeout(180, connect=5), trust_env=False
    )


def _pedir_um(cliente: httpx.Client, texto: str) -> list[float] | None:
    try:
        return _pedir(cliente, [texto])[0]
    except _FalhaNoTexto:
        return None


def _pedir(cliente: httpx.Client, textos: list[str]) -> list[list[float]]:
    try:
        resposta = cliente.post(
            "/api/embed", json={"model": config.modelo_embeddings, "input": textos}
        )
    except httpx.TimeoutException:
        raise ErroIA("O Ollama demorou demais para responder") from None
    except httpx.HTTPError:
        raise ErroIA("O Ollama está fora do ar") from None
    if resposta.status_code == 404:
        raise ErroIA(f"O modelo {config.modelo_embeddings} não foi baixado no Ollama")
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
