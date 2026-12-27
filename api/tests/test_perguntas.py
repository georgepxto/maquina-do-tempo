"""O caminho completo de uma pergunta, com a LLM trocada por uma resposta pronta."""

import pytest

URL = {"url": "https://github.com/ana/projeto"}


@pytest.fixture
def llm(api, github, monkeypatch):
    """Importa um histórico e deixa o teste escolher o que a LLM responde."""
    from app.servicos import llm as modulo

    github.escrever("antigo.txt", "um\n" * 20)
    github.commit("Cria o leitor\n\n- Usa cache porque a leitura do disco era lenta.", "2026-01-01")
    github.git("mv", "antigo.txt", "leitor.txt")
    github.commit("Renomeia o leitor", "2026-02-01")
    github.escrever("outro.txt", "dois\n")
    github.commit("Remove o cache da leitura do disco", "2026-03-01")
    api.post("/repositorios", json=URL)

    chamadas = []
    entendidas = []

    def usar(
        resposta="Resposta.", frase=0, trechos=(1,), mudou="Usa cache.",
        tipo="motivo", completa="", buscas=(), commits=(), encontrou=False,
    ):  # fmt: skip
        def perguntar(sistema, usuario, formato):
            campos = formato.model_fields
            if "tipo" in campos:
                entendidas.append(usuario)
                return formato(pergunta=completa, tipo=tipo, buscas=list(buscas))
            chamadas.append(usuario)
            if "commits" in campos:
                return formato(commits=list(commits), encontrou=encontrou, resposta=resposta)
            return formato(frase=frase, trechos=list(trechos), o_que_mudou=mudou, resposta=resposta)

        monkeypatch.setattr(modulo, "perguntar", perguntar)
        return chamadas

    usar.entendidas = entendidas
    return usar


def perguntar(api, texto="usa cache porque a leitura do disco era lenta", **extra):
    return api.post("/repositorios/1/perguntas", json={"texto": texto, **extra})


def test_responde_com_a_frase_do_motivo(api, llm):
    chamadas = llm("Porque o disco era lento.", frase=1)

    resposta = perguntar(api)

    assert resposta.status_code == 200
    dados = resposta.json()
    assert (dados["situacao"], dados["resposta"]) == ("registrado", "Porque o disco era lento.")
    assert dados["evidencias"][0]["titulo"] == "Cria o leitor"
    assert dados["evidencias"][0]["citacao"] == "Usa cache porque a leitura do disco era lenta."
    assert "1. Usa cache porque a leitura do disco era lenta." in chamadas[0]


def test_sem_motivo_escrito_nao_ha_suposicao(api, llm):
    llm("Para agradar os usuários.", mudou="Usa cache, para melhorar a experiência. Lê o disco.")

    dados = perguntar(api).json()

    assert dados["situacao"] == "pista"
    assert dados["resposta"] == "Usa cache. Lê o disco. Não encontrei o motivo escrito no histórico."


@pytest.mark.parametrize("numero", [-1, 0, 99])
def test_numero_de_frase_que_nao_existe_nao_vira_motivo(api, llm, numero):
    llm("Invenção convincente.", frase=numero)

    dados = perguntar(api).json()

    assert dados["situacao"] == "pista" and "Invenção" not in dados["resposta"]


def test_assunto_de_fora_nem_chega_na_resposta(api, llm):
    chamadas = llm(tipo="fora")

    assert perguntar(api, "receita de bolo").json()["situacao"] == "nao_encontrado"
    assert chamadas == []


def test_data_limite_esconde_o_futuro(api, llm):
    chamadas = llm()

    perguntar(api)
    perguntar(api, ate="2026-02-15T00:00:00Z")

    antes, depois = chamadas
    assert "Remove o cache" in antes
    assert "Remove o cache" not in depois and "Cria o leitor" in depois


def test_filtro_de_arquivo_segue_o_nome_antigo(api, llm):
    chamadas = llm()

    perguntar(api, arquivo="leitor.txt")

    assert "Arquivo: antigo.txt" in chamadas[0] and "Cria o leitor" in chamadas[0]
    assert "outro.txt" not in chamadas[0] and "Remove o cache" not in chamadas[0]


def test_repositorio_que_nao_esta_pronto(api):
    from app.banco import pool

    with pool.connection() as conexao:
        conexao.execute("INSERT INTO repositorios (dono, nome, status) VALUES ('a', 'b', 'importando')")

    assert perguntar(api).status_code == 409
    assert api.post("/repositorios/9/perguntas", json={"texto": "alguma coisa"}).status_code == 404


def test_entrada_invalida(api, llm):
    llm()
    assert perguntar(api, "oi").status_code == 422
    assert perguntar(api, ate="2026-02-15T00:00:00").status_code == 422  # sem fuso horário


def test_pergunta_generica_funciona_com_filtro_de_arquivo(api, llm):
    chamadas = llm()

    assert perguntar(api, "xyz qualquer coisa", arquivo="leitor.txt").json()["situacao"] == "pista"
    assert "sobre o arquivo leitor.txt" in chamadas[0]


def codigos(api):
    return [c["hash"][:7] for c in api.get("/repositorios/1/commits").json()]


def test_quando_usa_a_linha_do_tempo(api, llm):
    primeiro, segundo, _ = codigos(api)
    chamadas = llm("Mudou em 01/02/2026.", tipo="historia", commits=[f"[{segundo}]", primeiro, "abcdef0"], encontrou=True)

    dados = perguntar(api, "quando o arquivo mudou de nome?").json()

    assert (dados["situacao"], dados["resposta"]) == ("respondido", "Mudou em 01/02/2026.")
    assert [e["titulo"] for e in dados["evidencias"]] == ["Cria o leitor", "Renomeia o leitor"]
    assert f"01/02/2026 [{segundo}] Renomeia o leitor" in chamadas[0]
    assert "Total de commits: 3, de 01/01/2026 a 01/03/2026" in chamadas[0]
    assert "Ana Júlia (3)" in chamadas[0]


def test_data_inventada_e_cortada(api, llm):
    llm("Mudou em 01/02/2026. Depois, em 15/08/2025, mudou de novo.", tipo="historia", encontrou=True)

    assert perguntar(api).json()["resposta"] == "Mudou em 01/02/2026."


def test_linha_do_tempo_respeita_a_data_limite(api, llm):
    chamadas = llm(tipo="historia")

    perguntar(api, ate="2026-02-15T00:00:00Z")

    assert "Total de commits: 2" in chamadas[0] and "Remove o cache" not in chamadas[0]


def test_por_que_sem_citacao_ainda_tenta_a_historia(api, llm):
    llm("O cache saiu em 01/03/2026.", trechos=(), commits=[codigos(api)[2]], encontrou=True)

    assert perguntar(api).json()["situacao"] == "respondido"


def test_conversa_completa_a_pergunta(api, llm):
    chamadas = llm(tipo="historia", completa="O que havia antes do cache?", buscas=["add cache"])

    perguntar(api, "e antes disso?", conversa=[{"pergunta": "Quando entrou o cache?", "resposta": "Em janeiro."}])

    assert "Quando entrou o cache?" in llm.entendidas[0] and "e antes disso?" in llm.entendidas[0]
    assert chamadas[0].endswith("Pergunta: O que havia antes do cache?")
    assert api.get("/repositorios/1/perguntas").json()[0]["texto"] == "e antes disso?"


def test_projeto_usa_o_readme_atual(api, llm, github):
    github.escrever("README.md", "# Leitor\nLê arquivos grandes.\n")
    github.commit("Escreve o README", "2026-04-01")
    api.post("/repositorios", json={"url": "https://github.com/ana/com-readme"})
    chamadas = llm("Lê arquivos.", tipo="projeto", encontrou=True)

    corpo = {"texto": "o que esse projeto faz?"}
    assert api.post("/repositorios/2/perguntas", json=corpo).json()["situacao"] == "respondido"
    api.post("/repositorios/2/perguntas", json=corpo | {"ate": "2026-01-15T00:00:00Z"})

    assert "README ATUAL" in chamadas[0] and "Lê arquivos grandes." in chamadas[0]
    assert "README ATUAL" not in chamadas[1]


def test_linha_do_tempo_longa_guarda_o_que_importa():
    from datetime import datetime, timedelta, timezone

    from app.servicos.panorama import Panorama

    inicio = datetime(2026, 1, 1, 12, tzinfo=timezone.utc)
    commits = [
        {"hash": f"{i:040x}", "data": inicio + timedelta(days=i), "titulo": f"ajuste numero {i}", "adicionadas": 1, "removidas": 0}
        for i in range(400)
    ]
    commits[137]["titulo"] = "troca o banco para Postgres"
    commits[251]["adicionadas"] = 9000

    linhas = Panorama(commits, "", "").linha_do_tempo("quando entrou o postgres?", {commits[300]["hash"]}, 4000)

    assert len(linhas) < 4100 and linhas.startswith("(lista parcial")
    for i in (0, 137, 251, 300, 399):
        assert commits[i]["titulo"] in linhas


def test_commit_apontado_pela_llm_precisa_de_outro_sinal(api, llm):
    primeiro, segundo, terceiro = codigos(api)
    llm(
        "O arquivo do leitor mudou de nome em 01/02/2026.",
        tipo="historia", completa="quando renomeia o leitor?", commits=[segundo, terceiro], encontrou=True,
    )  # fmt: skip

    titulos = [e["titulo"] for e in perguntar(api).json()["evidencias"]]

    assert "Renomeia o leitor" in titulos
