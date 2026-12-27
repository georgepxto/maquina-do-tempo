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

    def usar(resposta="Resposta.", motivo="", citacoes=(), mudou="Usa cache."):
        def perguntar(sistema, usuario, formato):
            chamadas.append(usuario)
            if "citacoes" in formato.model_fields:
                return formato(citacoes=[{"trecho": n, "texto": t} for n, t in citacoes])
            return formato(frase_do_motivo=motivo, o_que_mudou=mudou, resposta=resposta)

        monkeypatch.setattr(modulo, "perguntar", perguntar)
        return chamadas

    return usar


def perguntar(api, texto="usa cache porque a leitura do disco era lenta", **extra):
    return api.post("/repositorios/1/perguntas", json={"texto": texto, **extra})


def test_responde_com_o_commit_citado(api, llm):
    llm("Porque o disco era lento.", "porque a leitura do disco era lenta", [(1, "a leitura do disco era lenta")])

    resposta = perguntar(api)

    assert resposta.status_code == 200
    dados = resposta.json()
    assert (dados["situacao"], dados["resposta"]) == ("registrado", "Porque o disco era lento.")
    assert [e["titulo"] for e in dados["evidencias"]] == ["Cria o leitor"]


def test_o_motivo_vira_a_primeira_citacao(api, llm):
    llm("Era lento.", "Usa cache porque a leitura do disco era lenta.", [(1, "Usa cache porque")])
    citacoes = [e["citacao"] for e in perguntar(api).json()["evidencias"]]
    assert citacoes == ["Usa cache porque a leitura do disco era lenta."]


def test_sem_motivo_escrito_nao_ha_suposicao(api, llm):
    llm("Para agradar os usuários.", "", [(1, "a leitura do disco era lenta")], "Usa cache, para melhorar a experiência. Lê o disco.")

    dados = perguntar(api).json()

    assert dados["situacao"] == "pista"
    assert dados["resposta"] == "Usa cache. Lê o disco. Não encontrei o motivo escrito no histórico."


def test_descricao_de_novidade_nao_e_motivo(api, llm):
    llm("Permite cache.", "Usa cache", [(1, "Usa cache porque a leitura")])

    assert perguntar(api).json()["situacao"] == "pista"


def test_citacao_inventada_derruba_a_resposta(api, llm):
    llm("Invenção convincente.", "o cliente pediu", [(1, "o cliente pediu essa mudança")])

    dados = perguntar(api).json()

    assert dados["situacao"] == "nao_encontrado"
    assert dados["evidencias"] == [] and "Invenção" not in dados["resposta"]


def test_pergunta_sem_relacao_nem_chega_na_llm(api, llm):
    chamadas = llm()

    assert perguntar(api, "receita de bolo").json()["situacao"] == "nao_encontrado"
    assert chamadas == []


def test_data_limite_esconde_o_futuro(api, llm):
    chamadas = llm(citacoes=[(1, "a leitura do disco era lenta")])

    perguntar(api)
    perguntar(api, ate="2026-02-15T00:00:00Z")

    antes, depois = chamadas[0], chamadas[2]
    assert "Remove o cache" in antes
    assert "Remove o cache" not in depois and "Cria o leitor" in depois


def test_filtro_de_arquivo_segue_o_nome_antigo(api, llm):
    chamadas = llm(citacoes=[(1, "a leitura do disco era lenta")])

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


def test_motivo_que_nao_esta_nas_citacoes_nao_conta(api, llm):
    llm("Porque sim.", "para melhorar a experiência", [(1, "a leitura do disco era lenta")])

    assert perguntar(api).json()["situacao"] == "pista"


def test_quem_responde_so_ve_os_trechos_citados(api, llm):
    chamadas = llm(citacoes=[(1, "a leitura do disco era lenta"), (1, "frase inventada pela LLM")])

    perguntar(api)

    assert "Usa cache porque a leitura do disco era lenta" in chamadas[1]
    assert "inventada" not in chamadas[1] and "Remove o cache" not in chamadas[1]


def test_pergunta_generica_funciona_com_filtro_de_arquivo(api, llm):
    chamadas = llm(citacoes=[(1, "a leitura do disco era lenta")])

    assert perguntar(api, "xyz qualquer coisa", arquivo="leitor.txt").json()["situacao"] == "pista"
    assert "sobre o arquivo leitor.txt" in chamadas[0]
