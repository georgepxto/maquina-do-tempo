"""Busca por sentido: acha os trechos cujo embedding é mais próximo do da pergunta."""

from datetime import datetime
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


def por_sentido(
    conexao: Connection,
    repositorio_id: int,
    vetor: list[float],
    limite: int,
    arquivo: str | None = None,
    ate: datetime | None = None,
) -> list[dict[str, Any]]:
    # "<=>" é a distância de cosseno do pgvector: 0 quando os vetores apontam para o
    # mesmo lado. Sem índice próprio, o Postgres compara com todos os trechos do
    # repositório. Com poucos milhares, isso é rápido e não erra nenhum.
    #
    # Com o filtro de arquivo, entram os diffs dele e as mensagens dos commits que
    # mexeram nele, porque o motivo costuma estar na mensagem.
    return conexao.execute(
        NOMES_DO_ARQUIVO
        + """
        SELECT c.hash, c.data, c.titulo, t.origem, m.caminho, t.texto,
               1 - (t.embedding <=> %(vetor)s::vector) AS semelhanca
        FROM trechos t
        JOIN commits c ON c.id = t.commit_id
        LEFT JOIN mudancas m ON m.id = t.mudanca_id
        WHERE c.repositorio_id = %(id)s
          AND t.embedding IS NOT NULL
          AND (%(ate)s::timestamptz IS NULL OR c.data <= %(ate)s)
          AND (
              %(arquivo)s::text IS NULL
              OR m.caminho IN (SELECT caminho FROM nomes)
              OR (t.origem = 'mensagem' AND EXISTS (
                  SELECT 1 FROM mudancas x
                  WHERE x.commit_id = c.id AND x.caminho IN (SELECT caminho FROM nomes)
              ))
          )
        ORDER BY t.embedding <=> %(vetor)s::vector, t.id
        LIMIT %(limite)s
        """,
        {
            "id": repositorio_id, "vetor": vetor, "limite": limite,
            "arquivo": arquivo, "ate": ate,
        },
    ).fetchall()  # fmt: skip
