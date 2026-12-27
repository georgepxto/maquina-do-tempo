"""Quem pode fazer o quê.

Quem tem a chave importa, apaga e pergunta à vontade. O visitante só consulta e pergunta, com
limite. A chave nunca vai para o front-end: tudo que está no navegador pode ser lido.
"""

import hashlib
import hmac
from datetime import datetime, timezone
from ipaddress import ip_address, ip_network
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader

from app.config import config

_cabecalho = APIKeyHeader(name="X-API-Key", auto_error=False)


def tem_chave(chave: Annotated[str | None, Security(_cabecalho)]) -> bool:
    if not config.chave_api or chave is None:
        return False
    # Um "==" comum para na primeira letra diferente, e o tempo de resposta ajudaria a
    # adivinhar a chave aos poucos. compare_digest leva sempre o mesmo tempo.
    return hmac.compare_digest(chave.encode(), config.chave_api.encode())


def exigir_chave(autorizado: Annotated[bool, Depends(tem_chave)]) -> None:
    if not config.chave_api:
        # Sem chave configurada, a rota fica fechada, e não aberta para todos.
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Defina CHAVE_API no arquivo .env")
    if not autorizado:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Chave da API ausente ou incorreta")


def identificar_visitante(
    pedido: Request, autorizado: Annotated[bool, Depends(tem_chave)]
) -> str | None:
    """Um código para contar as perguntas do visitante, ou None para quem tem a chave."""
    if autorizado:
        return None
    dia = datetime.now(timezone.utc).date().isoformat()
    texto = f"{dia} {_rede(pedido.client.host if pedido.client else '')}"
    return hmac.new(config.chave_api.encode(), texto.encode(), hashlib.sha256).hexdigest()


def _rede(endereco: str) -> str:
    """No IPv6, uma casa recebe bilhões de endereços. O que a identifica é o começo (/64)."""
    try:
        ip = ip_address(endereco)
    except ValueError:
        return endereco
    return str(ip_network(f"{ip}/64", strict=False)) if ip.version == 6 else str(ip)


Protegida = Depends(exigir_chave)
Visitante = Annotated[str | None, Depends(identificar_visitante)]
