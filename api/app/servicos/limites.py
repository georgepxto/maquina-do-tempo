"""Limite de perguntas por dia, para a LLM não ser usada sem controle."""

from app.banco import pool
from app.config import config


class LimiteAtingido(Exception):
    pass


def contar_pergunta(visitante: str) -> None:
    """Conta uma pergunta do visitante e uma do total, ou levanta LimiteAtingido."""
    with pool.connection() as conexao:
        conexao.execute("DELETE FROM uso WHERE dia < current_date - 7")
        for quem, limite, aviso in (
            (
                visitante,
                config.perguntas_por_visitante,
                f"Você chegou ao limite de {config.perguntas_por_visitante} perguntas por dia.",
            ),
            ("*", config.perguntas_por_dia, "O limite de perguntas de hoje foi atingido."),
        ):
            # Conferir e somar em um comando só: com dois, pedidos simultâneos passariam do
            # limite. Se o segundo falhar, o primeiro é desfeito com a transação.
            somou = conexao.execute(
                """
                INSERT INTO uso (dia, visitante, perguntas) VALUES (current_date, %s, 1)
                ON CONFLICT (dia, visitante) DO UPDATE SET perguntas = uso.perguntas + 1
                    WHERE uso.perguntas < %s
                RETURNING perguntas
                """,
                [quem, limite],
            ).fetchone()
            if somou is None:
                raise LimiteAtingido(f"{aviso} Volte amanhã.")
