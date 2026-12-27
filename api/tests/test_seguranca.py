import pytest

URL = {"url": "https://github.com/ana/projeto"}
SEM_CHAVE = {"X-API-Key": ""}


@pytest.fixture
def pronto(api, github, monkeypatch):
    """Um repositório importado e uma resposta pronta, sem passar pela LLM."""
    from app.rotas import perguntas
    from app.servicos.perguntas import Resultado

    github.commit("Um")
    api.post("/repositorios", json=URL)
    monkeypatch.setattr(perguntas, "responder", lambda *_: Resultado("ok", "pista", []))
    return api


def perguntar(api, cabecalho=SEM_CHAVE):
    return api.post("/repositorios/1/perguntas", json={"texto": "por que mudou?"}, headers=cabecalho)


@pytest.mark.parametrize("chave", ["", "errada", "chave-de-teste-e-mais", "ção"])
def test_sem_a_chave_certa_nao_altera_nada(pronto, chave):
    cabecalho = {"X-API-Key": chave.encode()}

    assert pronto.post("/repositorios", json=URL, headers=cabecalho).status_code == 401
    assert pronto.delete("/repositorios/1", headers=cabecalho).status_code == 401
    assert pronto.get("/repositorios/1/busca", params={"texto": "um"}, headers=cabecalho).status_code == 401
    assert pronto.get("/repositorios/1").status_code == 200


def test_sem_chave_configurada_a_rota_fica_fechada(pronto, monkeypatch):
    from app.config import config

    monkeypatch.setattr(config, "chave_api", "")

    assert pronto.delete("/repositorios/1", headers=SEM_CHAVE).status_code == 503


def test_visitante_consulta_sem_chave(pronto):
    for rota in ("/repositorios", "/repositorios/1", "/repositorios/1/commits", "/repositorios/1/arquivos"):
        assert pronto.get(rota, headers=SEM_CHAVE).status_code == 200


def test_visitante_tem_limite_e_quem_tem_a_chave_nao(pronto, monkeypatch):
    from app.config import config

    monkeypatch.setattr(config, "perguntas_por_visitante", 2)

    assert [perguntar(pronto).status_code for _ in range(3)] == [200, 200, 429]
    assert "limite de 2 perguntas" in perguntar(pronto).json()["detail"]
    assert perguntar(pronto, {}).status_code == 200


def test_limite_do_dia_vale_para_todos_e_nao_cobra_a_recusa(pronto, monkeypatch):
    from app.banco import pool
    from app.config import config

    monkeypatch.setattr(config, "perguntas_por_dia", 1)

    assert [perguntar(pronto).status_code for _ in range(3)] == [200, 429, 429]
    with pool.connection() as conexao:
        linhas = conexao.execute("SELECT visitante, perguntas FROM uso").fetchall()
    assert [linha["perguntas"] for linha in linhas] == [1, 1]
    assert not any("testclient" in linha["visitante"] for linha in linhas)


def test_pergunta_invalida_nao_gasta_o_limite(pronto):
    from app.banco import pool

    pronto.post("/repositorios/1/perguntas", json={"texto": "oi"}, headers=SEM_CHAVE)
    pronto.post("/repositorios/9/perguntas", json={"texto": "por que mudou?"}, headers=SEM_CHAVE)

    with pool.connection() as conexao:
        assert conexao.execute("SELECT count(*) AS n FROM uso").fetchone()["n"] == 0


def test_ipv6_conta_pela_rede():
    from app.seguranca import _rede

    assert _rede("2001:db8:1:2:aaaa::1") == _rede("2001:db8:1:2:bbbb::9")
    assert _rede("2001:db8:1:2::1") != _rede("2001:db8:1:3::1")
    assert _rede("203.0.113.7") == "203.0.113.7"


def test_so_quem_tem_a_chave_le_as_perguntas_feitas(pronto):
    perguntar(pronto)

    assert pronto.get("/repositorios/1/perguntas", headers=SEM_CHAVE).status_code == 401
    assert [p["texto"] for p in pronto.get("/repositorios/1/perguntas").json()] == ["por que mudou?"]
