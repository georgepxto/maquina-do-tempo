from datetime import datetime

from app.servicos.evidencias import diz_a_razao, melhor_frase, possiveis_razoes, separar_frases


def trecho(texto, caminho=None, hash_="a", dia=1):
    return {
        "hash": hash_, "data": datetime(2026, 1, dia), "titulo": "T", "caminho": caminho,
        "origem": "diff" if caminho else "mensagem", "texto": f"Arquivo: {caminho}\n{texto}" if caminho else texto,
    }  # fmt: skip


def textos(t):
    return [f.texto for f in separar_frases(t)]


def test_comentario_em_varias_linhas_vira_uma_frase():
    codigo = "@@ -1 +1 @@\n+//! ja vem compilado, porque o toolchain\n+//! nao inclui o windres. Outra frase sem relacao.\n+let a = um_valor(1); // evita travar no inicio\n+}\n"

    assert textos(trecho(codigo, "build.rs")) == [
        "ja vem compilado, porque o toolchain nao inclui o windres.",
        "Outra frase sem relacao.",
        "evita travar no inicio",
    ]


def test_itens_e_paragrafos_nao_se_misturam():
    assert textos(trecho("Resumo da mudança em\nduas linhas.\n\n- Um item que\n  continua aqui\n- Outro item bem curto")) == [
        "Resumo da mudança em duas linhas.",
        "Um item que continua aqui",
        "Outro item bem curto",
    ]


def test_linha_apagada_nao_se_junta_com_a_nova():
    frases = separar_frases(trecho("@@ -1 +1 @@\n-# usa a versao antiga\n+# usa a versao nova\n", "a.py"))

    assert [(f.texto, f.removida) for f in frases] == [("usa a versao antiga", True), ("usa a versao nova", False)]


def test_a_razao_vale_para_quem_escreveu_primeiro_e_nao_para_quem_apagou():
    frase = "fixado na 2.6.4 porque a seguinte exige dlltool"
    apagou = trecho(f"@@ -1 +0 @@\n-# {frase}\n", "Cargo.toml", "apagou", 1)
    repetiu = trecho(f"@@ -0 +1 @@\n+# {frase}\n", "Cargo.toml", "repetiu", 3)
    criou = trecho(f"@@ -0 +1 @@\n+# {frase}\n", "Cargo.toml", "criou", 2)

    razoes = possiveis_razoes([apagou, repetiu, criou], "por que 2.6.4?", 5)

    assert [r.trecho["hash"] for r in razoes] == ["criou"]


def test_razoes_ligadas_a_pergunta_vem_primeiro():
    a = trecho("- Fecha o arquivo para não vazar\n- Usa cache porque o disco era lento\n- Muda a cor do botão")

    assert [r.texto for r in possiveis_razoes([a], "por que o cache do disco?", 5)] == [
        "Usa cache porque o disco era lento",
        "Fecha o arquivo para não vazar",
    ]
    assert melhor_frase(a, "a cor do botão").texto == "Muda a cor do botão"


def test_reconhece_uma_razao():
    assert diz_a_razao("porque abre um processo")
    assert diz_a_razao("para não manter o teclado acordado")
    assert diz_a_razao("loads the search stack, which costs more memory")
    assert not diz_a_razao("Permite mostrar todos os dispositivos ou somente um")
    assert not diz_a_razao("um ícone para cada aparelho, só um por vez, attached to the taskbar")
    assert not diz_a_razao("")


def test_instrucao_de_uso_nao_e_razao():
    a = trecho("- Passe o mouse para ver todos os aparelhos\n- Lê menos vezes para economizar bateria")
    codigo = trecho("@@ -1 +1 @@\n+let mut force_bt = false;\n", "a.rs")

    razoes = possiveis_razoes([a, codigo], "por que a bateria é lida menos vezes?", 5)

    assert [r.texto for r in razoes] == ["Lê menos vezes para economizar bateria"]
