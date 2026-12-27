from datetime import datetime

from app.servicos.git import Commit, Mudanca
from app.servicos.trechos import TAMANHO, dividir, quebrar


def commit(*mudancas, corpo=""):
    return Commit("a" * 40, "Ana", datetime(2026, 1, 1), "Título", corpo, False, list(mudancas))


def test_texto_curto_vira_um_trecho():
    assert dividir("uma linha\noutra") == ["uma linha\noutra"]
    assert dividir("") == []


def test_texto_longo_nao_perde_nada_e_se_sobrepoe():
    linhas = [f"linha {i} do arquivo\n" for i in range(500)]
    partes = dividir("".join(linhas))

    assert len(partes) > 1
    assert all(len(parte) <= TAMANHO for parte in partes)
    assert all(any(linha in parte for parte in partes) for linha in linhas)
    for anterior, seguinte in zip(partes, partes[1:]):
        assert seguinte.splitlines()[0] in anterior.splitlines()


def test_linha_gigante_e_cortada():
    partes = dividir("curta\n" + "x" * (TAMANHO * 3) + "\nfim")

    assert all(len(parte) <= TAMANHO for parte in partes)
    assert sum(parte.count("x") for parte in partes) == TAMANHO * 3
    assert "curta" in partes[0] and "fim" in partes[-1]


def test_mensagem_e_diffs_viram_trechos_separados():
    diff = "diff --git a/m.py b/m.py\nindex 1..2\n--- a/m.py\n+++ b/m.py\n@@ -1 +1 @@\n-a\n+b\n"
    trechos = quebrar(commit(Mudanca("img.png", "adicionado", 0, 0), Mudanca("m.py", "modificado", 1, 1, diff=diff), corpo="Motivo."))

    assert [(t.texto, t.mudanca) for t in trechos] == [
        ("Título", None),
        ("Motivo.", None),
        ("Arquivo: m.py\n@@ -1 +1 @@\n-a\n+b\n", 1),
    ]


def test_cada_item_da_mensagem_vira_um_trecho():
    corpo = "Resumo em\nduas linhas.\n\n- Um item que\n  continua aqui.\n- Outro - com traço.\n* Terceiro\n1. Quarto\n\nFim em 2026."

    assert [t.texto for t in quebrar(commit(corpo=corpo))] == [
        "Título",
        "Resumo em\nduas linhas.",
        "- Um item que\n  continua aqui.",
        "- Outro - com traço.",
        "* Terceiro",
        "1. Quarto",
        "Fim em 2026.",
    ]


def test_ignora_lock_e_renomeacao_sem_mudanca():
    lock = Mudanca("Cargo.lock", "modificado", 1, 0, diff="diff --git\n@@ -1 +1 @@\n+x\n")
    renomeado = Mudanca("b.py", "renomeado", 0, 0, "a.py", "diff --git a/a.py b/b.py\nrename from a.py\n")

    assert len(quebrar(commit(lock, renomeado))) == 1


def test_commit_gigante_calcula_so_o_que_mais_explica(monkeypatch):
    from app.servicos import trechos

    monkeypatch.setattr(trechos, "LIMITE_POR_COMMIT", 4)

    def arquivo(nome, linha):
        return Mudanca(nome, "adicionado", 60, 0, diff="diff\n@@ -0,0 +1 @@\n" + f"+{linha}\n" * 60)

    todos = quebrar(commit(arquivo("a.py", "x = 1" + "0" * 40), arquivo("b.py", "# explica" + "o" * 40), arquivo("c.md", "Texto" + "o" * 40)))
    calculados = [t for t in todos if t.calcular]

    assert sum(t.mudanca is not None for t in calculados) == 4
    assert {t.mudanca for t in calculados} == {None, 0, 1, 2}  # todo arquivo tem ao menos um
    assert sum(t.mudanca == 0 for t in calculados) == 1  # código sem comentário fica por último
    assert len(todos) > len(calculados)
