"""Pede uma resposta à LLM, no formato de um modelo Pydantic.

São dois caminhos, escolhidos pelo .env. Sem LLM_URL, usa o Ollama, que precisa de placa de
vídeo para ser rápido. Com LLM_URL, usa um serviço externo que siga o formato da OpenAI, que é
o caso da maioria, para servidores sem placa.
"""

import logging
from copy import deepcopy
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.config import config
from app.servicos import ollama
from app.servicos.ollama import ErroIA

registro = logging.getLogger("uvicorn.error")

# Tokens que cabem na conversa, somando pergunta e resposta. Sem definir isto, o Ollama
# usa um valor próprio e corta o começo do texto sem avisar.
CONTEXTO = 8192
MAXIMO_RESPOSTA = 1000
# Modelos que raciocinam antes de responder gastam parte deste total pensando.
MAXIMO_RESPOSTA_EXTERNA = 2000

T = TypeVar("T", bound=BaseModel)


def perguntar(sistema: str, usuario: str, formato: type[T]) -> T:
    mensagens = [
        {"role": "system", "content": sistema},
        {"role": "user", "content": usuario},
    ]
    pedir = _pedir_externa if config.llm_url else _pedir_ollama
    texto = pedir(mensagens, formato)
    try:
        return formato.model_validate_json(texto)
    except ValidationError:
        # Acontece se a resposta passar do limite e o JSON ficar pela metade.
        raise ErroIA("A LLM não respondeu no formato esperado") from None


def _pedir_ollama(mensagens: list[dict[str, str]], formato: type[BaseModel]) -> str:
    corpo = {
        "model": config.modelo_llm,
        "messages": mensagens,
        # O Ollama só deixa a LLM escrever texto que siga este formato.
        "format": formato.model_json_schema(),
        "think": False,
        "stream": False,
        # Temperatura 0: a mesma pergunta tende a dar a mesma resposta.
        "options": {"temperature": 0, "num_ctx": CONTEXTO, "num_predict": MAXIMO_RESPOSTA},
    }
    with ollama.abrir() as cliente:
        resposta = ollama.enviar(cliente, "/api/chat", corpo)
    if resposta.is_error:
        raise ErroIA(f"O Ollama respondeu com o erro {resposta.status_code}")
    return resposta.json()["message"]["content"]


def _pedir_externa(mensagens: list[dict[str, str]], formato: type[BaseModel]) -> str:
    corpo: dict[str, Any] = {
        "model": config.modelo_llm,
        "messages": mensagens,
        "temperature": 0,
        "max_completion_tokens": MAXIMO_RESPOSTA_EXTERNA,
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": formato.__name__,
                "strict": True,
                "schema": _esquema_estrito(formato),
            },
        },
    }
    if config.llm_raciocinio:
        corpo["reasoning_effort"] = config.llm_raciocinio
    try:
        with abrir_externa() as cliente:
            resposta = cliente.post("chat/completions", json=corpo)
    except httpx.TimeoutException:
        raise ErroIA("A LLM demorou demais para responder") from None
    except httpx.HTTPError:
        raise ErroIA("A LLM está fora do ar") from None
    if resposta.status_code == 429:
        raise ErroIA("A LLM atingiu o limite de uso. Tente de novo em um minuto.")
    if resposta.is_error:
        # O detalhe vai para o registro do servidor. O visitante não precisa ver.
        registro.error("A LLM respondeu %s: %s", resposta.status_code, resposta.text[:500])
        raise ErroIA("A LLM recusou o pedido")
    return resposta.json()["choices"][0]["message"]["content"] or ""


def abrir_externa() -> httpx.Client:
    return httpx.Client(
        base_url=config.llm_url.rstrip("/") + "/",
        headers={"Authorization": f"Bearer {config.llm_chave}"},
        timeout=httpx.Timeout(60, connect=10),
    )


def _esquema_estrito(formato: type[BaseModel]) -> dict[str, Any]:
    """O modo estrito exige todos os campos obrigatórios e nenhum campo a mais."""

    def ajustar(parte: Any) -> None:
        if isinstance(parte, list):
            for item in parte:
                ajustar(item)
        elif isinstance(parte, dict):
            parte.pop("maxItems", None)  # nem todo serviço aceita
            if parte.get("type") == "object":
                parte["additionalProperties"] = False
                parte["required"] = list(parte.get("properties", {}))
            for item in parte.values():
                ajustar(item)

    esquema = deepcopy(formato.model_json_schema())
    ajustar(esquema)
    return esquema
