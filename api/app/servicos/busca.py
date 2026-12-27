"""Busca por sentido: acha os trechos cujo embedding é mais próximo do da pergunta."""

from typing import Any

from psycopg import Connection


def por_sentido(
    conexao: Connection, repositorio_id: int, vetor: list[float], limite: int
) -> list[dict[str, Any]]:
    # "<=>" é a distância de cosseno do pgvector: 0 quando os vetores apontam para o
    # mesmo lado. Sem índice próprio, o Postgres compara com todos os trechos do
    # repositório. Com poucos milhares, isso é rápido e não erra nenhum.
    return conexao.execute(
        """
        SELECT c.hash, c.data, c.titulo, t.origem, m.caminho, t.texto,
               1 - (t.embedding <=> %(vetor)s::vector) AS semelhanca
        FROM trechos t
        JOIN commits c ON c.id = t.commit_id
        LEFT JOIN mudancas m ON m.id = t.mudanca_id
        WHERE c.repositorio_id = %(id)s AND t.embedding IS NOT NULL
        ORDER BY t.embedding <=> %(vetor)s::vector, t.id
        LIMIT %(limite)s
        """,
        {"id": repositorio_id, "vetor": vetor, "limite": limite},
    ).fetchall()
