URL = {"url": "https://github.com/ana/projeto"}


def test_traz_primeiro_o_trecho_mais_parecido(api, github):
    github.escrever("a.txt", "gato\n")
    github.commit("Cor do botão")
    github.escrever("b.txt", "cachorro\n")
    github.commit("Economiza memória na leitura")
    api.post("/repositorios", json=URL)

    achados = api.get("/repositorios/1/busca", params={"texto": "economiza memória", "limite": 3}).json()

    assert len(achados) == 3
    assert (achados[0]["titulo"], achados[0]["origem"]) == ("Economiza memória na leitura", "mensagem")
    assert achados[0]["semelhanca"] > achados[1]["semelhanca"]

    diff = api.get("/repositorios/1/busca", params={"texto": "cachorro"}).json()[0]
    assert (diff["origem"], diff["caminho"]) == ("diff", "b.txt")


def test_nao_mistura_repositorios(api, github):
    github.commit("Um")
    api.post("/repositorios", json=URL)
    api.post("/repositorios", json={"url": "https://github.com/ana/outro"})

    assert len(api.get("/repositorios/1/busca", params={"texto": "um"}).json()) == 1


def test_ia_fora_do_ar(api, github, monkeypatch):
    from app.servicos import embeddings

    def falhar(*_, **__):
        raise embeddings.ErroIA("O Ollama está fora do ar")

    github.commit("Um")
    api.post("/repositorios", json=URL)
    monkeypatch.setattr(embeddings, "gerar", falhar)

    assert api.get("/repositorios/1/busca", params={"texto": "um"}).status_code == 503
    api.post("/repositorios", json={"url": "https://github.com/ana/outro"})
    assert api.get("/repositorios/2").json()["erro"] == "O Ollama está fora do ar"


def test_repositorio_inexistente(api):
    assert api.get("/repositorios/9/busca", params={"texto": "um"}).status_code == 404
