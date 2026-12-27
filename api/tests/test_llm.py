import json

import httpx
import pytest
from pydantic import BaseModel

from app.servicos import llm, ollama


class Formato(BaseModel):
    nome: str


def simular(monkeypatch, resposta):
    pedidos = []

    def responder(pedido):
        pedidos.append(json.loads(pedido.content))
        return resposta

    monkeypatch.setattr(
        ollama, "abrir", lambda: httpx.Client(base_url="http://ollama", transport=httpx.MockTransport(responder))
    )
    return pedidos


def test_pede_o_formato_e_devolve_o_modelo(monkeypatch):
    pedidos = simular(monkeypatch, httpx.Response(200, json={"message": {"content": '{"nome": "x"}'}}))

    assert llm.perguntar("s", "u", Formato) == Formato(nome="x")
    assert pedidos[0]["format"] == Formato.model_json_schema()
    assert pedidos[0]["options"]["num_ctx"] == llm.CONTEXTO


@pytest.mark.parametrize(
    ("resposta", "mensagem"),
    [
        (httpx.Response(200, json={"message": {"content": '{"nome": "pela me'}}), "formato"),
        (httpx.Response(404), "não foi baixado"),
        (httpx.Response(500), "erro 500"),
    ],
)
def test_falhas(monkeypatch, resposta, mensagem):
    simular(monkeypatch, resposta)

    with pytest.raises(ollama.ErroIA, match=mensagem):
        llm.perguntar("s", "u", Formato)
