"""Conversa com o Ollama. Usado pelos embeddings e pela LLM."""

from typing import Any

import httpx

from app.config import config


class ErroIA(Exception):
    """A IA falhou, com uma mensagem que pode ser mostrada ao usuário."""


def abrir() -> httpx.Client:
    # O primeiro pedido espera o modelo ser lido do disco. Com a LLM, isso já levou perto
    # de 3 minutos logo depois do download.
    # trust_env=False: um proxy do sistema não deve entrar no caminho de um serviço local.
    return httpx.Client(
        base_url=config.ollama_url, timeout=httpx.Timeout(300, connect=5), trust_env=False
    )


def enviar(cliente: httpx.Client, rota: str, corpo: dict[str, Any]) -> httpx.Response:
    try:
        resposta = cliente.post(rota, json=corpo)
    except httpx.TimeoutException:
        raise ErroIA("O Ollama demorou demais para responder") from None
    except httpx.HTTPError:
        raise ErroIA("O Ollama está fora do ar") from None
    if resposta.status_code == 404:
        raise ErroIA(f"O modelo {corpo['model']} não foi baixado no Ollama")
    return resposta
