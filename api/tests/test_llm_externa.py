import json

import httpx
import pytest
from pydantic import BaseModel, Field

from app.config import config
from app.servicos import llm, ollama


class Citacao(BaseModel):
    trecho: int
    texto: str


class Citacoes(BaseModel):
    citacoes: list[Citacao] = Field(json_schema_extra={"maxItems": 4})


def simular(monkeypatch, responder):
    pedidos = []

    def tratar(pedido):
        pedidos.append(json.loads(pedido.content))
        return responder(pedido) if callable(responder) else responder

    monkeypatch.setattr(config, "llm_url", "https://llm.exemplo/v1")
    monkeypatch.setattr(
        llm, "abrir_externa", lambda: httpx.Client(base_url="https://llm.exemplo/v1/", transport=httpx.MockTransport(tratar))
    )
    return pedidos


def resposta(conteudo):
    return httpx.Response(200, json={"choices": [{"message": {"content": conteudo}}]})


def test_usa_o_servico_externo_com_formato_estrito(monkeypatch):
    pedidos = simular(monkeypatch, resposta('{"citacoes": [{"trecho": 1, "texto": "x"}]}'))

    assert llm.perguntar("s", "u", Citacoes).citacoes[0].texto == "x"

    formato = pedidos[0]["response_format"]["json_schema"]
    citacao = formato["schema"]["$defs"]["Citacao"]
    assert formato["strict"] and "maxItems" not in json.dumps(formato)
    assert citacao["additionalProperties"] is False and citacao["required"] == ["trecho", "texto"]
    assert "reasoning_effort" not in pedidos[0]


def test_a_chave_vai_no_cabecalho(monkeypatch):
    monkeypatch.setattr(config, "llm_url", "https://llm.exemplo/v1")
    monkeypatch.setattr(config, "llm_chave", "segredo")

    with llm.abrir_externa() as cliente:
        assert cliente.headers["authorization"] == "Bearer segredo"
        assert str(cliente.base_url) == "https://llm.exemplo/v1/"


def cair(_):
    raise httpx.ConnectError("recusado")


@pytest.mark.parametrize(
    ("responder", "mensagem"),
    [
        (httpx.Response(429), "limite de uso"),
        (httpx.Response(401, text="chave segredo invalida"), "recusou o pedido$"),
        (resposta('{"citacoes": ['), "formato"),
        (resposta(None), "formato"),
        (cair, "fora do ar"),
    ],
)
def test_falhas_externas(monkeypatch, responder, mensagem):
    simular(monkeypatch, responder)

    with pytest.raises(ollama.ErroIA, match=mensagem):
        llm.perguntar("s", "u", Citacoes)
