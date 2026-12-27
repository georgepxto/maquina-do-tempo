"""Quebra um commit em trechos menores, que viram embeddings.

Um embedding resume o texto inteiro em uma lista de números. Se o texto for um
diff enorme, o resumo mistura tudo e não se parece com pergunta nenhuma. Trechos
pequenos ficam com um assunto só.
"""

import re
from collections import Counter
from dataclasses import dataclass

from app.servicos.git import Commit, gerado_por_ferramenta

TAMANHO = 800  # caracteres
SOBREPOSICAO = 150  # o fim de um trecho se repete no começo do próximo

# Um commit que traz o projeto inteiro gera milhares de trechos, e calcular todos levava
# minutos. Os que passam do limite continuam no banco e são achados pela busca por palavra.
LIMITE_POR_COMMIT = 400  # trechos de código com embedding

DOCUMENTO = re.compile(r"\.(?:md|mdx|rst|txt)$", re.IGNORECASE)
COMENTARIO = re.compile(r"^[+ ]\s*(?://|#|--|/\*|\*|<!--)[/*!]*\s", re.MULTILINE)


@dataclass
class Trecho:
    texto: str
    mudanca: int | None = None  # posição em commit.mudancas; None na mensagem
    calcular: bool = True  # se vai ganhar um embedding


def quebrar(commit: Commit) -> list[Trecho]:
    trechos = [
        Trecho(parte)
        for assunto in [commit.titulo, *_assuntos(commit.corpo)]
        for parte in dividir(assunto)
    ]
    for posicao, mudanca in enumerate(commit.mudancas):
        if mudanca.diff is None or gerado_por_ferramenta(mudanca.caminho):
            continue
        # O caminho vai em cada trecho: sem ele, o pedaço do meio de um diff não
        # diz de que arquivo é.
        cabecalho = f"Arquivo: {mudanca.caminho}\n"
        for parte in dividir(_sem_cabecalho(mudanca.diff)):
            trechos.append(Trecho(cabecalho + parte, posicao))
    _escolher(trechos, commit)
    return trechos


def _escolher(trechos: list[Trecho], commit: Commit) -> None:
    """Em um commit gigante, deixa o embedding para os trechos que mais explicam.

    Primeiro o começo de cada arquivo, depois documentos e código comentado, depois o
    resto. Os arquivos se revezam, para um só não ocupar todas as vagas.
    """
    de_codigo = [t for t in trechos if t.mudanca is not None]
    if len(de_codigo) <= LIMITE_POR_COMMIT:
        return

    vistos: Counter[int] = Counter()
    ordem = []
    for trecho in de_codigo:
        no_arquivo = vistos[trecho.mudanca]
        vistos[trecho.mudanca] += 1
        explica = DOCUMENTO.search(commit.mudancas[trecho.mudanca].caminho) or COMENTARIO.search(
            trecho.texto
        )
        grupo = 0 if no_arquivo == 0 else 1 if explica else 2
        ordem.append((grupo, no_arquivo, trecho.mudanca, trecho))
    ordem.sort(key=lambda item: item[:3])
    for *_, trecho in ordem[LIMITE_POR_COMMIT:]:
        trecho.calcular = False


def _assuntos(corpo: str) -> list[str]:
    """Separa o corpo da mensagem em parágrafos e itens de lista.

    Um commit costuma listar mudanças sem relação entre si. Medindo com o bge-m3, a
    busca por "economizar memória" deu 0,51 para a mensagem inteira e 0,63 para o
    item que fala de memória: juntos, os outros itens o escondiam.
    """
    partes = re.split(r"\n\s*\n|\n(?=[ \t]*(?:[-*•]|\d+[.)])[ \t])", corpo)
    return [parte.strip() for parte in partes if parte.strip()]


def _sem_cabecalho(diff: str) -> str:
    """Tira as linhas do Git ("diff --git", "index"...), que não falam do código."""
    inicio = diff.find("\n@@ ")
    return "" if inicio < 0 else diff[inicio + 1 :]


def dividir(texto: str) -> list[str]:
    """Divide em partes de até TAMANHO caracteres, sem cortar linhas ao meio."""
    partes: list[str] = []
    atual: list[str] = []
    tamanho = 0
    novas = 0  # linhas que ainda não estão em nenhuma parte
    for linha in _linhas(texto):
        if novas and tamanho + len(linha) > TAMANHO:
            partes.append("".join(atual))
            atual = _final(atual, min(SOBREPOSICAO, TAMANHO - len(linha)))
            tamanho = sum(map(len, atual))
            novas = 0
        atual.append(linha)
        tamanho += len(linha)
        novas += 1
    if novas:
        partes.append("".join(atual))
    return [parte for parte in partes if parte.strip()]


def _linhas(texto: str) -> list[str]:
    """Linhas do texto. Uma linha maior que TAMANHO é cortada em pedaços."""
    pedacos: list[str] = []
    for linha in texto.splitlines(keepends=True):
        pedacos += [linha[i : i + TAMANHO] for i in range(0, len(linha), TAMANHO)]
    return pedacos


def _final(linhas: list[str], limite: int) -> list[str]:
    """As últimas linhas que cabem no limite."""
    escolhidas: list[str] = []
    for linha in reversed(linhas):
        limite -= len(linha)
        if limite < 0:
            break
        escolhidas.insert(0, linha)
    return escolhidas
