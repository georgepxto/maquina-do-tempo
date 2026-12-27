"""Busca nos trechos, juntando duas formas de procurar.

- Por sentido: compara embeddings. Acha "menos consumo" quando se pergunta por "economizar".
- Por palavra: acha nomes exatos, como "hidapi" ou "resources.o", que os embeddings
  confundem com outros parecidos.
"""

import re
import unicodedata
from datetime import datetime
from enum import Enum
from typing import Any

from psycopg import Connection

# Junta os nomes antigos de um arquivo: começa pelo nome pedido e segue cada renomeação
# para trás. Usa os parâmetros %(id)s e %(arquivo)s.
NOMES_DO_ARQUIVO = """
    WITH RECURSIVE nomes (caminho) AS (
        SELECT %(arquivo)s::text
        UNION
        SELECT m.caminho_antigo
        FROM nomes n
        JOIN mudancas m ON m.caminho = n.caminho AND m.caminho_antigo IS NOT NULL
        JOIN commits c ON c.id = m.commit_id AND c.repositorio_id = %(id)s
    )
"""

CANDIDATOS = 30  # quantos trechos cada forma de busca indica

# Palavras que aparecem em qualquer pergunta e não ajudam a achar nada.
COMUNS = set(
    """
    a ao aos as ate com como da das de deixou do dos e ela elas ele eles em era essa esse esta
    este eu foi foram ha isso isto ja mais mas mudou na nas nem no nos num numa o onde os ou
    para passou pela pelas pelo pelos por porque qual quais quando que quem sao se sem ser seu
    seus so sua suas tem um uma virou
    """.split()
)


class Modo(str, Enum):
    hibrida = "hibrida"
    sentido = "sentido"
    palavra = "palavra"


def extrair_termos(pergunta: str) -> list[str]:
    """As palavras da pergunta, sem acento, no mesmo formato da coluna "palavras"."""
    sem_acento = unicodedata.normalize("NFKD", pergunta.lower()).encode("ascii", "ignore").decode()
    palavras = re.findall(r"[a-z0-9]+", sem_acento)
    return [p for p in dict.fromkeys(palavras) if p not in COMUNS]


def buscar(
    conexao: Connection,
    repositorio_id: int,
    pergunta: str,
    vetor: list[float],
    limite: int,
    arquivo: str | None = None,
    ate: datetime | None = None,
    modo: Modo = Modo.hibrida,
) -> list[dict[str, Any]]:
    # "<=>" é a distância de cosseno do pgvector: 0 quando os vetores apontam para o
    # mesmo lado. Sem índice próprio, o Postgres compara com todos os trechos do
    # repositório. Com poucos milhares, isso é rápido e não erra nenhum.
    #
    # Na busca por palavra, um termo raro vale mais que um comum: ln(1 + total / vezes).
    #
    # As duas notas não são comparáveis, então o que se soma é a posição de cada trecho em
    # cada lista: 1 / (60 + posição). Quem vai bem nas duas sobe. A técnica se chama
    # Reciprocal Rank Fusion, e 60 é o valor usual.
    #
    # Com o filtro de arquivo, entram os diffs dele e as mensagens dos commits que
    # mexeram nele, porque o motivo costuma estar na mensagem.
    return conexao.execute(
        NOMES_DO_ARQUIVO
        + """
        , visiveis AS (
            SELECT t.id, t.commit_id, t.mudanca_id, t.origem, t.texto, t.palavras,
                   t.embedding <=> %(vetor)s::vector AS distancia
            FROM trechos t
            JOIN commits c ON c.id = t.commit_id
            LEFT JOIN mudancas m ON m.id = t.mudanca_id
            WHERE c.repositorio_id = %(id)s
              AND (%(ate)s::timestamptz IS NULL OR c.data <= %(ate)s)
              AND (
                  %(arquivo)s::text IS NULL
                  OR m.caminho IN (SELECT caminho FROM nomes)
                  OR (t.origem = 'mensagem' AND EXISTS (
                      SELECT 1 FROM mudancas x
                      WHERE x.commit_id = c.id AND x.caminho IN (SELECT caminho FROM nomes)
                  ))
              )
        ), por_sentido AS (
            SELECT id, row_number() OVER (ORDER BY distancia, id) AS posicao
            FROM visiveis
            WHERE distancia IS NOT NULL AND %(modo)s <> 'palavra'
            ORDER BY distancia, id LIMIT %(candidatos)s
        ), acertos AS (
            SELECT v.id, v.distancia, termo, count(*) OVER (PARTITION BY termo) AS vezes
            FROM visiveis v
            JOIN unnest(%(termos)s::text[]) AS termo
              ON v.palavras @@ to_tsquery('simple', termo)
            WHERE %(modo)s <> 'sentido'
        ), notas AS (
            SELECT id, min(distancia) AS distancia,
                   sum(ln(1 + (SELECT count(*) FROM visiveis)::float / vezes)) AS nota
            FROM acertos GROUP BY id
        ), por_palavra AS (
            SELECT id, row_number() OVER (ORDER BY nota DESC, distancia, id) AS posicao
            FROM notas
            ORDER BY nota DESC, distancia, id LIMIT %(candidatos)s
        )
        SELECT v.id, c.hash, c.data, c.titulo, v.origem, m.caminho, v.texto,
               coalesce(1 - v.distancia, 0) AS semelhanca
        FROM por_sentido s
        FULL JOIN por_palavra p USING (id)
        JOIN visiveis v USING (id)
        JOIN commits c ON c.id = v.commit_id
        LEFT JOIN mudancas m ON m.id = v.mudanca_id
        ORDER BY coalesce(1.0 / (60 + s.posicao), 0) + coalesce(1.0 / (60 + p.posicao), 0) DESC,
                 v.distancia, v.id
        LIMIT %(limite)s
        """,
        {
            "id": repositorio_id, "vetor": vetor, "termos": extrair_termos(pergunta),
            "limite": limite, "candidatos": max(CANDIDATOS, limite), "modo": modo.value,
            "arquivo": arquivo, "ate": ate,
        },
    ).fetchall()  # fmt: skip
