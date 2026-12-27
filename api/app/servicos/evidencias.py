"""Confere se as citações da LLM existem mesmo nos trechos enviados.

A LLM pode inventar uma citação convincente. Aqui o código garante que o texto
existe, mas não que ele explique o motivo: isso só a avaliação mede.
"""

import re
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
            | {"citacao": citacao.texto.strip()}
        )
    return evidencias


def _simplificar(texto: str) -> str:
    """Ignora o que muda sem alterar o conteúdo: espaços, maiúsculas e os sinais do diff."""
    texto = re.sub(r"^[ \t]*[-+*•]", " ", texto, flags=re.MULTILINE)
    return re.sub(r"\s+", " ", texto).strip(" \"'“”`.;…").casefold()
