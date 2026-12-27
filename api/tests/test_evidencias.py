from datetime import datetime

from app.servicos.evidencias import Citacao, conferir


def trecho(texto, hash_="a", origem="mensagem"):
    return {"hash": hash_, "data": datetime(2026, 1, 1), "titulo": "T", "origem": origem, "caminho": None, "texto": texto}


TRECHOS = [
    trecho("- Devolve a memória ao Windows\n  depois de cada leitura.", "a"),
    trecho("Arquivo: m.rs\n@@ -1 +1 @@\n-let x = antigo();\n+let x = novo_valor();\n+// evita travar\n", "b", "diff"),
]


def hashes(*citacoes):
    return [e["hash"] for e in conferir([Citacao(trecho=n, texto=t) for n, t in citacoes], TRECHOS)]


def test_aceita_citacao_real_com_espacos_e_pontuacao_diferentes():
    assert hashes((1, '"Devolve a memória ao Windows depois de cada leitura"')) == ["a"]


def test_aceita_codigo_sem_os_sinais_do_diff():
    assert hashes((2, "let x = novo_valor();\n// evita travar")) == ["b"]


def test_corrige_o_numero_do_trecho():
    assert hashes((2, "Devolve a memória ao Windows"), (99, "let x = novo_valor()")) == ["a", "b"]


def test_descarta_inventada_curta_e_repetida():
    assert hashes((1, "Economiza memória porque o PC travava")) == []
    assert hashes((1, "memória"), (1, "")) == []
    assert hashes((1, "Devolve a memória"), (1, "devolve a memória ")) == ["a"]
