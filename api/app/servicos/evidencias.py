"""Separa as frases dos trechos e acha as que parecem dar uma razão.

A LLM não copia citações: ela escolhe o número de uma frase que o código separou. Assim, uma
citação inventada é impossível. Antes ela copiava, e errava de dois jeitos: mudava o texto ou
deixava em branco um motivo que estava na frente dela.
"""

import re
import unicodedata
from dataclasses import dataclass
from typing import Any

from app.servicos.busca import extrair_termos

# Uma razão quase sempre vem com uma destas palavras. Exigir uma delas evita que a descrição
# de uma novidade ("permite escolher a cor") passe por motivo. Na dúvida, a resposta fica como
# "pista", que é o erro menos grave: esconder um motivo é melhor que inventar um.
MARCAS_DE_RAZAO = re.compile(
    r"\b(porque|pois|por isso|ja que|uma vez que|devido|para (?:nao|que)|senao|entao|"
    r"no lugar d[aeo]s?|em vez d[aeo]s?|evit\w*|imped\w*|exig\w*|dispens\w*|obrigatori\w*|because|since|so that|in order to|"
    r"caus\w*|forc(?:a|am|ou|ava|ando|ing|ed|es)|avoid\w*|prevent\w*|otherwise|requir\w*|instead of|rather than|due to|costs?)\b"
)
# "Para" com um verbo tanto dá a razão ("para economizar memória") quanto descreve uma função
# ("menu para mostrar os aparelhos"). Só vale se a frase tratar do que foi perguntado.
MARCA_FRACA = re.compile(r"\bpara \w+[aeio]r\b")
COMENTARIO = re.compile(r"(?://[/!]?|#+|--|/\*+|\*+/?|<!--)\s*")
TAMANHO_MAXIMO = 400


@dataclass
class Frase:
    texto: str
    trecho: dict[str, Any]
    removida: bool  # estava em uma linha que o commit apagou

    def como_evidencia(self) -> dict[str, Any]:
        campos = ("hash", "data", "titulo", "origem", "caminho")
        return {campo: self.trecho[campo] for campo in campos} | {"citacao": self.texto}


def diz_a_razao(frase: str) -> bool:
    texto = _sem_acento(frase)
    return bool(MARCAS_DE_RAZAO.search(texto) or MARCA_FRACA.search(texto))


def separar_frases(trecho: dict[str, Any]) -> list[Frase]:
    """As frases do trecho, juntando as que continuam na linha seguinte."""
    e_diff = trecho["origem"] == "diff"
    e_prosa = not e_diff or (trecho["caminho"] or "").lower().endswith((".md", ".txt", ".rst"))
    frases: list[Frase] = []
    paragrafo: list[str] = []
    sinal_atual = ""

    def fechar() -> None:
        texto = re.sub(r"\s+", " ", " ".join(paragrafo)).strip()
        paragrafo.clear()
        for frase in re.split(r"(?<=[.;!?])\s+(?=[A-ZÀ-Ú`\"(])", texto):
            if len(re.findall(r"\w+", frase)) >= 3:
                frases.append(Frase(frase[:TAMANHO_MAXIMO], trecho, sinal_atual == "-"))

    linhas = trecho["texto"].split("\n")
    for linha in linhas[1:] if e_diff else linhas:  # a primeira de um diff é "Arquivo: ..."
        sinal, conteudo = (linha[:1], linha[1:]) if e_diff else ("", linha)
        if linha.startswith("@@") or not conteudo.strip():
            fechar()
            continue
        conteudo = conteudo.strip()
        if not e_prosa:
            comentario = COMENTARIO.match(conteudo)
            if comentario is None:
                # Código: só interessa o comentário no fim da linha, se houver.
                fechar()
                sinal_atual = sinal
                _, _, final = conteudo.partition(" // ")
                paragrafo.append(final or conteudo)
                fechar()
                continue
            conteudo = conteudo[comentario.end() :]
        novo_item = re.match(r"(?:[-*•|]|\d+[.)])\s", conteudo) or conteudo.startswith("#")
        if novo_item or sinal != sinal_atual:
            fechar()
        sinal_atual = sinal
        paragrafo.append(re.sub(r"^[-*•]\s+", "", conteudo))
    fechar()
    return frases


def possiveis_razoes(trechos: list[dict[str, Any]], pergunta: str, maximo: int) -> list[Frase]:
    """As frases que podem dizer um motivo, começando pelas mais ligadas à pergunta.

    Uma palavra em comum vale quatro posições na busca. Assim, a razão que está no melhor trecho
    não some da lista só por usar outras palavras.
    """
    termos = set(extrair_termos(pergunta))
    unicas: dict[str, tuple[int, Frase]] = {}
    for posicao, trecho in enumerate(trechos):
        for frase in separar_frases(trecho):
            if not diz_a_razao(frase.texto):
                continue
            comuns = len(termos & set(extrair_termos(frase.texto)))
            if not comuns and not MARCAS_DE_RAZAO.search(_sem_acento(frase.texto)):
                continue
            nota = posicao - 4 * comuns
            chave = " ".join(re.findall(r"\w+", frase.texto.casefold()))
            # A mesma frase pode aparecer em vários commits. Vale quem a escreveu primeiro, e
            # não quem a apagou.
            anterior = unicas.get(chave)
            if anterior is None:
                unicas[chave] = (nota, frase)
            elif _origem(frase) < _origem(anterior[1]):
                unicas[chave] = (min(nota, anterior[0]), frase)
    ordenadas = sorted(unicas.values(), key=lambda item: item[0])
    return [frase for _, frase in ordenadas[:maximo]]


def melhor_frase(trecho: dict[str, Any], pergunta: str) -> Frase | None:
    """A frase que melhor representa o trecho, para mostrar como citação."""
    termos = set(extrair_termos(pergunta))
    frases = separar_frases(trecho)
    return max(frases, key=lambda f: len(termos & set(extrair_termos(f.texto))), default=None)


def _origem(frase: Frase) -> tuple[bool, Any]:
    return frase.removida, frase.trecho["data"]


def _sem_acento(texto: str) -> str:
    return unicodedata.normalize("NFKD", texto.casefold()).encode("ascii", "ignore").decode()
