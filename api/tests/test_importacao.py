"""A importação de ponta a ponta, com um repositório local no lugar do GitHub.

O TestClient só devolve a resposta depois que a tarefa em segundo plano termina,
então o resultado já pode ser conferido na linha seguinte.
"""

import pytest

URL = {"url": "https://github.com/ana/projeto"}


def historico(repo):
    repo.escrever("antigo.txt", "linha\n" * 20)
    repo.escrever("some.txt", "x\n")
    repo.commit("Cria\n\nMotivo da criação.")
    repo.git("mv", "antigo.txt", "novo.txt")
    repo.commit("Renomeia")
    (repo.pasta / "some.txt").unlink()
    repo.escrever("novo.txt", "linha\n" * 21)
    repo.commit("Ajusta")


def test_importa_e_acompanha(api, github):
    historico(github)

    resposta = api.post("/repositorios", json=URL)
    assert resposta.status_code == 202
    assert resposta.json()["status"] == "na_fila"

    pronto = api.get("/repositorios/1").json()
    assert (pronto["status"], pronto["branch"], pronto["total_commits"]) == ("pronto", "main", 3)
    assert api.get("/repositorios").json() == [pronto]


def test_linha_do_tempo_e_commit(api, github):
    historico(github)
    api.post("/repositorios", json=URL)

    commits = api.get("/repositorios/1/commits").json()
    assert [c["titulo"] for c in commits] == ["Cria", "Renomeia", "Ajusta"]
    assert [c["total_linhas"] for c in commits] == [21, 21, 21]
    assert (commits[0]["arquivos"], commits[0]["adicionadas"]) == (2, 21)

    detalhe = api.get(f"/repositorios/1/commits/{commits[0]['hash']}").json()
    assert detalhe["corpo"] == "Motivo da criação."
    assert "+x" in detalhe["mudancas"][1]["diff"]


def test_filtro_por_arquivo_segue_o_nome_antigo(api, github):
    historico(github)
    api.post("/repositorios", json=URL)

    commits = api.get("/repositorios/1/commits", params={"arquivo": "novo.txt"}).json()
    assert [(c["titulo"], c["adicionadas"]) for c in commits] == [("Cria", 20), ("Renomeia", 0), ("Ajusta", 1)]
    assert api.get("/repositorios/1/commits", params={"arquivo": "nada"}).json() == []


def test_arquivos(api, github):
    historico(github)
    api.post("/repositorios", json=URL)

    assert api.get("/repositorios/1/arquivos").json() == [
        # Conta desde quando se chamava antigo.txt.
        {"caminho": "novo.txt", "commits": 3, "existe": True, "gerado": False, "ordens": [1, 2, 3]},
        {"caminho": "some.txt", "commits": 2, "existe": False, "gerado": False, "ordens": [1, 3]},
    ]


def test_arquivo_de_lock_vem_marcado(api, github):
    github.escrever("package-lock.json", "{}\n")
    github.commit("Instala")
    api.post("/repositorios", json=URL)

    assert api.get("/repositorios/1/arquivos").json()[0]["gerado"] is True


def test_falha_guarda_o_motivo_e_permite_tentar_de_novo(api, github):
    api.post("/repositorios", json=URL)  # ainda sem commits
    falhou = api.get("/repositorios/1").json()
    assert (falhou["status"], falhou["erro"]) == ("erro", "O repositório não tem commits")

    github.commit("Agora sim")
    assert api.post("/repositorios", json=URL).status_code == 202
    assert api.get("/repositorios/1").json()["status"] == "pronto"
    assert api.post("/repositorios", json=URL).status_code == 409


def test_erro_inesperado_nao_deixa_o_repositorio_preso(api, github, monkeypatch):
    from app.servicos import importacao

    def quebrar(_):
        raise RuntimeError("detalhe interno")

    monkeypatch.setattr(importacao, "ler_commits", quebrar)
    github.commit("Um")
    api.post("/repositorios", json=URL)

    assert api.get("/repositorios/1").json()["erro"] == "Falha inesperada na importação"


def test_importacao_interrompida_vira_erro(api):
    from app.banco import pool
    from app.servicos.importacao import marcar_interrompidas

    with pool.connection() as conexao:
        conexao.execute("INSERT INTO repositorios (dono, nome, status) VALUES ('a', 'b', 'importando')")
    marcar_interrompidas()

    assert api.get("/repositorios/1").json()["status"] == "erro"


def test_apagar_leva_o_historico_junto(api, github):
    from app.banco import pool

    historico(github)
    api.post("/repositorios", json=URL)

    assert api.delete("/repositorios/1").status_code == 204
    with pool.connection() as conexao:
        assert conexao.execute("SELECT count(*) AS n FROM mudancas").fetchone()["n"] == 0


@pytest.mark.parametrize(
    ("rota", "codigo"),
    [
        ("/repositorios/9", 404),
        ("/repositorios/9/commits", 404),
        ("/repositorios/9/arquivos", 404),
        ("/repositorios/9/commits/" + "a" * 40, 404),
        ("/repositorios/9/commits/abc", 422),
        ("/repositorios/0", 422),
    ],
)
def test_nao_encontrado_e_invalido(api, rota, codigo):
    assert api.get(rota).status_code == codigo


def test_recusa_endereco_de_fora_do_github(api):
    assert api.post("/repositorios", json={"url": "https://gitlab.com/a/b"}).status_code == 422
