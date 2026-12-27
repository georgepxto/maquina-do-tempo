"""Quebra um commit em trechos menores, que viram embeddings.

Um embedding resume o texto inteiro em uma lista de números. Se o texto for um
diff enorme, o resumo mistura tudo e não se parece com pergunta nenhuma. Trechos
pequenos ficam com um assunto só.
"""

from dataclasses import dataclass

from app.servicos.git import Commit, gerado_por_ferramenta

TAMANHO = 1500  # caracteres
SOBREPOSICAO = 200  # o fim de um trecho se repete no começo do próximo


@dataclass
class Trecho:
    texto: str
    mudanca: int | None = None  # posição em commit.mudancas; None na mensagem


def quebrar(commit: Commit) -> list[Trecho]:
    mensagem = f"{commit.titulo}\n\n{commit.corpo}".strip()
    trechos = [Trecho(parte) for parte in dividir(mensagem)]
    for posicao, mudanca in enumerate(commit.mudancas):
        if mudanca.diff is None or gerado_por_ferramenta(mudanca.caminho):
            continue
        # O caminho vai em cada trecho: sem ele, o pedaço do meio de um diff não
        # diz de que arquivo é.
        cabecalho = f"Arquivo: {mudanca.caminho}\n"
        for parte in dividir(_sem_cabecalho(mudanca.diff)):
            trechos.append(Trecho(cabecalho + parte, posicao))
    return trechos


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
