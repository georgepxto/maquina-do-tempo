"""Pede uma resposta à LLM, no formato de um modelo Pydantic."""

from typing import TypeVar

from pydantic import BaseModel, ValidationError

from app.config import config
from app.servicos import ollama
from app.servicos.ollama import ErroIA

# Tokens que cabem na conversa, somando pergunta e resposta. Sem definir isto, o Ollama
# usa um valor próprio e corta o começo do texto sem avisar.
CONTEXTO = 8192
MAXIMO_RESPOSTA = 1000

T = TypeVar("T", bound=BaseModel)


def perguntar(sistema: str, usuario: str, formato: type[T]) -> T:
    corpo = {
        "model": config.modelo_llm,
        "messages": [
            {"role": "system", "content": sistema},
            {"role": "user", "content": usuario},
        ],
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
    try:
        return formato.model_validate_json(resposta.json()["message"]["content"])
    except ValidationError:
        # Acontece se a resposta passar do limite e o JSON ficar pela metade.
        raise ErroIA("A LLM não respondeu no formato esperado") from None
