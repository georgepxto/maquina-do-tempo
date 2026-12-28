"""Os embeddings calculados depois que o histórico já está na tela."""

import time
from threading import Event, Thread

import pytest

URL = {"url": "https://github.com/ana/projeto"}


@pytest.fixture
def fila(github, monkeypatch):
    """Um repositório importado com a leitura ainda por fazer."""
    from app.servicos import leitura

    monkeypatch.setattr(leitura, "acordar", lambda: None)
    github.escrever("cache.py", "cache = {}\n")
    github.commit("Usa cache\n\nPara responder mais rápido.")
    return leitura


def progresso(api):
    repositorio = api.get("/repositorios/1").json()
    return repositorio["status"], repositorio["trechos_lidos"], repositorio["trechos_total"]


def test_o_historico_aparece_antes_da_leitura(api, fila):
    api.post("/repositorios", json=URL)

    assert progresso(api) == ("pronto", 0, 3)
    assert len(api.get("/repositorios/1/commits").json()) == 1
    fila.calcular_pendentes()
    assert progresso(api) == ("pronto", 3, 3)


def test_busca_por_palavra_funciona_antes_da_leitura(api, fila):
    api.post("/repositorios", json=URL)

    achados = api.get("/repositorios/1/busca", params={"texto": "cache"}).json()
    assert {a["origem"] for a in achados} == {"mensagem", "diff"}


def test_mensagens_vem_primeiro(api, fila, monkeypatch):
    monkeypatch.setattr(fila, "LOTE", 1)
    api.post("/repositorios", json=URL)

    vistos = []
    from app.servicos import embeddings

    gerar = embeddings.gerar
    monkeypatch.setattr(embeddings, "gerar", lambda textos: vistos.extend(textos) or gerar(textos))
    fila.calcular_pendentes()

    assert [t.split("\n")[0] for t in vistos] == [
        "Usa cache", "Para responder mais rápido.", "Arquivo: cache.py",
    ]  # fmt: skip


def test_ia_desligada_avisa_e_continua_depois(api, fila, monkeypatch):
    from app.servicos import embeddings

    api.post("/repositorios", json=URL)

    def cair(_):
        raise embeddings.ErroIA("O Ollama está fora do ar")

    with monkeypatch.context() as troca:
        troca.setattr(embeddings, "gerar", cair)
        with pytest.raises(embeddings.ErroIA):
            fila.calcular_pendentes()
    assert api.get("/repositorios/1").json()["erro"] == "O Ollama está fora do ar"
    assert progresso(api) == ("pronto", 0, 3)

    fila.calcular_pendentes()
    assert api.get("/repositorios/1").json()["erro"] is None
    assert progresso(api) == ("pronto", 3, 3)


def test_lote_impossivel_nao_trava_a_fila(api, fila, monkeypatch):
    from app.servicos import embeddings

    api.post("/repositorios", json=URL)

    gerar = embeddings.gerar

    def falhar(textos):
        if textos == ["teste"]:
            return gerar(textos)
        raise embeddings.ModeloFalhou("não conseguiu")

    monkeypatch.setattr(embeddings, "gerar", falhar)
    fila.calcular_pendentes()

    assert progresso(api) == ("pronto", 0, 0)


def test_modelo_com_defeito_nao_descarta_a_fila(api, fila, monkeypatch):
    from app.servicos import embeddings

    api.post("/repositorios", json=URL)

    def falhar(_):
        raise embeddings.ModeloFalhou("sem memória")

    with monkeypatch.context() as troca:
        troca.setattr(embeddings, "gerar", falhar)
        with pytest.raises(embeddings.ErroIA):
            fila.calcular_pendentes()
    assert progresso(api) == ("pronto", 0, 3)
    assert api.get("/repositorios/1").json()["erro"] == "O modelo de embeddings está falhando"

    fila.calcular_pendentes()
    assert progresso(api) == ("pronto", 3, 3)


def test_espera_mais_a_cada_falha(fila, monkeypatch):
    esperas = []

    class Parada:
        def is_set(self):
            return len(esperas) == 4

        def wait(self, segundos):
            esperas.append(segundos)

    def cair():
        raise fila.ErroIA("O Ollama está fora do ar")

    acorde = Event()
    acorde.set()
    monkeypatch.setattr(fila, "_pare", Parada())
    monkeypatch.setattr(fila, "_acorde", acorde)
    monkeypatch.setattr(fila, "calcular_pendentes", cair)
    fila._trabalhar()

    assert esperas == [15, 30, 60, 60]


def test_leitura_espera_a_pergunta(api, fila):
    from app.servicos import embeddings

    api.post("/repositorios", json=URL)
    with embeddings.respondendo():
        leitor = Thread(target=fila.calcular_pendentes)
        leitor.start()
        leitor.join(timeout=0.3)
        assert progresso(api) == ("pronto", 0, 3)
    leitor.join(timeout=5)
    assert progresso(api) == ("pronto", 3, 3)


def test_retoma_sozinha_quando_a_api_reinicia(api, fila):
    api.post("/repositorios", json=URL)

    fila.parar()
    fila.iniciar()
    limite = time.monotonic() + 5
    while progresso(api)[1] < 3 and time.monotonic() < limite:
        time.sleep(0.05)

    assert progresso(api) == ("pronto", 3, 3)
