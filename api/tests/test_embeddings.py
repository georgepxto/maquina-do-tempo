"""O cliente do Ollama, com as respostas do servidor simuladas."""

import json

import httpx
import pytest


@pytest.fixture
def servidor(monkeypatch):
    from app.servicos import embeddings, ollama

    def usar(responder):
        def abrir():
            return httpx.Client(base_url="http://ollama", transport=httpx.MockTransport(responder))

        monkeypatch.setattr(ollama, "abrir", abrir)
        return embeddings

    return usar


def entradas(pedido):
    return json.loads(pedido.content)["input"]


def vetor(numero):
    return [float(numero)] * 1024


def test_divide_em_lotes_e_mantem_a_ordem(servidor):
    tamanhos = []

    def responder(pedido):
        textos = entradas(pedido)
        tamanhos.append(len(textos))
        return httpx.Response(200, json={"embeddings": [vetor(t) for t in textos]})

    vetores = servidor(responder).gerar([str(i) for i in range(70)])

    assert tamanhos == [32, 32, 6]
    assert [v[0] for v in vetores] == list(range(70))


def test_um_texto_com_problema_nao_derruba_os_outros(servidor):
    def responder(pedido):
        textos = entradas(pedido)
        if "ruim" in textos:
            return httpx.Response(500, json={"error": "NaN"})
        return httpx.Response(200, json={"embeddings": [vetor(1) for _ in textos]})

    embeddings = servidor(responder)

    assert [v is None for v in embeddings.gerar(["a", "ruim", "b"])] == [False, True, False]
    with pytest.raises(embeddings.ErroIA):
        embeddings.gerar(["ruim"])


def cair(_):
    raise httpx.ConnectError("recusado")


@pytest.mark.parametrize(
    ("responder", "mensagem"),
    [
        (cair, "fora do ar"),
        (lambda _: httpx.Response(404), "não foi baixado"),
        (lambda _: httpx.Response(503), "erro 503"),
        (lambda _: httpx.Response(200, json={"embeddings": [[1.0] * 768]}), "1024"),
    ],
)
def test_falhas_viram_mensagens_claras(servidor, responder, mensagem):
    embeddings = servidor(responder)

    with pytest.raises(embeddings.ErroIA, match=mensagem):
        embeddings.gerar(["a"])


def test_so_a_pergunta_usa_o_processador(servidor):
    opcoes = []

    def responder(pedido):
        corpo = json.loads(pedido.content)
        opcoes.append(corpo.get("options"))
        return httpx.Response(200, json={"embeddings": [vetor(1) for _ in corpo["input"]]})

    embeddings = servidor(responder)
    embeddings.gerar(["trecho"])
    embeddings.gerar_um("pergunta")

    assert opcoes == [{"num_gpu": 99}, {"num_gpu": 0}]


def test_sem_placa_tudo_fica_no_processador(servidor, monkeypatch):
    opcoes = []

    def responder(pedido):
        corpo = json.loads(pedido.content)
        opcoes.append(corpo["options"])
        return httpx.Response(200, json={"embeddings": [vetor(1) for _ in corpo["input"]]})

    embeddings = servidor(responder)
    monkeypatch.setattr(embeddings.config, "placa_de_video", False)
    embeddings.gerar(["trecho"])
    embeddings.gerar_um("pergunta")

    assert opcoes == [{"num_gpu": 0}, {"num_gpu": 0}]
