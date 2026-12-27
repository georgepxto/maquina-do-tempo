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


def test_palavra_exata_acha_o_que_o_sentido_perde(api, github, monkeypatch):
    from app.servicos import embeddings

    github.escrever("build.txt", "usa res/resources.o porque o compilador não vem junto\n")
    github.commit("Primeiro")
    for i in range(5):
        github.escrever("outro.txt", f"texto comum {i}\n")
        github.commit(f"Texto comum {i}")
    # Todos os embeddings iguais: a busca por sentido fica sem opinião.
    monkeypatch.setattr(embeddings, "gerar", lambda textos, na_placa=True: [[1.0] * 1024 for _ in textos])
    api.post("/repositorios", json=URL)

    def primeiro(texto, modo):
        rota = "/repositorios/1/busca"
        return api.get(rota, params={"texto": texto, "modo": modo}).json()[0]["caminho"]

    assert primeiro("por que o resources.o?", "palavra") == "build.txt"
    assert primeiro("por que o resources.o?", "hibrida") == "build.txt"
    assert primeiro("por que o resources.o?", "sentido") != "build.txt"


def test_termos_sem_acento_e_sem_palavras_comuns():
    from app.servicos.busca import extrair_termos

    assert extrair_termos("Por que o ícone da bandeja virou um Ícone?") == ["icone", "bandeja"]
    assert extrair_termos("hidapi 2.6.4'; DROP") == ["hidapi", "2", "6", "4", "drop"]
    assert extrair_termos("por que?") == []


def test_migracoes_rodam_uma_vez_so(api):
    from app.banco import aplicar_migracoes, pool
    from app.config import RAIZ

    aplicar_migracoes()
    with pool.connection() as conexao:
        assert conexao.execute("SELECT count(*) AS n FROM migracoes").fetchone()["n"] == len(list((RAIZ / "db" / "migracoes").glob("*.sql")))
