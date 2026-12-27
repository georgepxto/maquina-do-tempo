"""Confere se as citações da LLM existem mesmo nos trechos enviados.

A LLM pode inventar uma citação convincente. Aqui o código garante que o texto
existe, mas não que ele explique o motivo: isso só a avaliação mede.
"""

import re
import unicodedata
from collections.abc import Sequence
from typing import Any

from pydantic import BaseModel

MINIMO = 10  # caracteres; menos que isso aparece em qualquer lugar


class Citacao(BaseModel):
    trecho: int
    texto: str


def conferir(citacoes: Sequence[Citacao], trechos: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """Devolve só as citações encontradas, cada uma com o seu commit de origem."""
    textos = [_simplificar(t["texto"]) for t in trechos]
    evidencias: list[dict[str, Any]] = []
    vistas: set[tuple[int, str]] = set()
    for citacao in citacoes:
        procurado = _simplificar(citacao.texto)
        if len(procurado) < MINIMO:
            continue
        # A LLM às vezes copia o texto certo e erra o número do trecho.
        indicado = citacao.trecho - 1
        ordem = sorted(range(len(textos)), key=lambda i: i != indicado)
        achado = next((i for i in ordem if procurado in textos[i]), None)
        if achado is None or (achado, procurado) in vistas:
            continue
        vistas.add((achado, procurado))
        origem = trechos[achado]
        evidencias.append(
            {campo: origem[campo] for campo in ("hash", "data", "titulo", "origem", "caminho")}
            | {"citacao": citacao.texto.strip(), "contexto": origem["texto"]}
        )
    return evidencias


def _simplificar(texto: str) -> str:
    """Só as palavras, em minúsculas e na ordem. A LLM copia as palavras certas, mas muda
    aspas, crases, quebras de linha e sinais de diff ou de comentário."""
    return " ".join(re.findall(r"\w+", texto.casefold()))


# Uma razão quase sempre vem com uma destas palavras. Exigir uma delas evita que a descrição
# de uma novidade ("permite escolher a cor") passe por motivo. Na dúvida, a resposta fica como
# "pista", que é o erro menos grave: esconder um motivo é melhor que inventar um.
MARCAS_DE_RAZAO = re.compile(
    r"\b(porque|pois|por isso|ja que|uma vez que|devido|para (?:nao|que|\w+[aeio]r)|senao|"
    r"evit\w*|imped\w*|exig\w*|dispens\w*|obrigatori\w*|because|since|so that|in order to|"
    r"avoid\w*|prevent\w*|otherwise|requir\w*|instead of|rather than|due to|costs?)\b"
)


def diz_a_razao(frase: str) -> bool:
    sem_acento = unicodedata.normalize("NFKD", frase.casefold()).encode("ascii", "ignore").decode()
    return MARCAS_DE_RAZAO.search(sem_acento) is not None
