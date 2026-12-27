from datetime import datetime

from app.servicos.evidencias import Citacao, conferir, diz_a_razao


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


def test_ignora_sinais_de_comentario_no_meio_da_frase():
    codigo = "+//! ja vem compilado, porque o toolchain\n+//! nao inclui o windres.\n # outra\n # linha\n"
    citacoes = [
        Citacao(trecho=1, texto="porque o toolchain nao inclui o windres"),
        Citacao(trecho=1, texto="# outra linha"),
    ]

    assert len(conferir(citacoes, [trecho(codigo)])) == 2


def test_ignora_marcacao_do_markdown():
    texto = "- `hidapi` is pinned to **2.6.4**, the last one\n  that doesn't require `dlltool`."

    assert len(conferir([Citacao(trecho=1, texto="hidapi is pinned to 2.6.4, the last one that doesn't require dlltool")], [trecho(texto)])) == 1


def test_reconhece_uma_razao():
    assert diz_a_razao("porque abre um processo")
    assert diz_a_razao("para não manter o teclado acordado")
    assert diz_a_razao("loads the search stack, which costs more memory")
    assert not diz_a_razao("Permite mostrar todos os dispositivos ou somente um")
    assert not diz_a_razao("um ícone para cada aparelho, só um por vez, attached to the taskbar")
    assert not diz_a_razao("")
