"""Calcula os embeddings em segundo plano, depois que o histórico já está na tela.

A fila é a própria tabela de trechos: o que está marcado para calcular e ainda não tem
embedding. Por isso nada se perde se a API reiniciar no meio. Ela continua de onde parou.

Roda em uma thread própria, e não nas BackgroundTasks do FastAPI, porque a API espera
essas tarefas terminarem antes de desligar.
"""

import logging
from threading import Event, Thread

from psycopg import Error as ErroBanco

from app.banco import pool
from app.config import config
from app.servicos import embeddings
from app.servicos.ollama import ErroIA

registro = logging.getLogger("uvicorn.error")

# No processador um lote demora mais, e uma pergunta que chega no meio espera por ele.
LOTE = 32 if config.placa_de_video else 8
ESPERA = 15  # segundos até tentar de novo quando a IA ou o banco falham
ESPERA_MAXIMA = 60  # a espera dobra a cada falha seguida, até aqui
TENTATIVAS = 3  # antes de desistir de um lote que o modelo não consegue processar

_acorde = Event()
_pare = Event()
_thread: Thread | None = None


def iniciar() -> None:
    global _thread
    _pare.clear()
    _acorde.set()  # pode haver trechos na fila desde antes de a API reiniciar
    _thread = Thread(target=_trabalhar, name="leitura", daemon=True)
    _thread.start()


def parar() -> None:
    _pare.set()
    _acorde.set()
    if _thread is not None:
        _thread.join(timeout=5)


def acordar() -> None:
    """Avisa que há trechos novos na fila."""
    _acorde.set()


def _trabalhar() -> None:
    espera = ESPERA
    while not _pare.is_set():
        _acorde.wait()
        _acorde.clear()
        try:
            calcular_pendentes()
            espera = ESPERA
            continue
        except (ErroIA, ErroBanco) as erro:
            registro.warning("Leitura parada: %s. Nova tentativa em %s s", erro, espera)
        except Exception:
            registro.exception("Falha inesperada na leitura")
        _pare.wait(espera)
        espera = min(espera * 2, ESPERA_MAXIMA)
        _acorde.set()


def calcular_pendentes() -> None:
    """Esvazia a fila, um lote por vez. Cada lote é salvo assim que fica pronto."""
    falhas = 0
    while not _pare.is_set():
        lote = _proximo_lote()
        if not lote:
            return
        embeddings.esperar_perguntas()
        try:
            vetores = embeddings.gerar([t["texto"] for t in lote])
        except embeddings.ModeloFalhou as erro:
            falhas += 1
            if falhas < TENTATIVAS:
                continue
            if not embeddings.funcionando():
                # O defeito é do modelo, por falta de memória, por exemplo. Tirar estes trechos
                # da fila deixaria a busca incompleta para sempre.
                motivo = "O modelo de embeddings está falhando"
                _anotar_erro(lote[0]["repositorio_id"], motivo)
                raise ErroIA(motivo) from erro
            registro.warning("%s trechos ficaram sem embedding: %s", len(lote), erro)
            vetores = [None] * len(lote)
        except ErroIA as erro:
            _anotar_erro(lote[0]["repositorio_id"], str(erro))
            raise
        falhas = 0
        _salvar(lote, vetores)


def _proximo_lote() -> list[dict]:
    # As mensagens vão primeiro: é nelas que costuma estar o motivo, e são poucas.
    with pool.connection() as conexao:
        return conexao.execute(
            """
            SELECT t.id, t.texto, c.repositorio_id
            FROM trechos t JOIN commits c ON c.id = t.commit_id
            WHERE t.calcular AND t.embedding IS NULL
            ORDER BY t.origem = 'diff', t.id LIMIT %s
            """,
            [LOTE],
        ).fetchall()


def _salvar(lote: list[dict], vetores: list[list[float] | None]) -> None:
    with pool.connection() as conexao:
        with conexao.cursor() as cursor:
            # Um trecho que falhou sai da fila. A busca por palavra ainda o encontra.
            cursor.executemany(
                "UPDATE trechos SET embedding = %s::vector, calcular = %s WHERE id = %s",
                [(v, v is not None, t["id"]) for t, v in zip(lote, vetores, strict=True)],
            )
        conexao.execute(
            "UPDATE repositorios SET erro = NULL WHERE id = ANY(%s) AND erro IS NOT NULL",
            [list({t["repositorio_id"] for t in lote})],
        )


def _anotar_erro(repositorio_id: int, motivo: str) -> None:
    with pool.connection() as conexao:
        conexao.execute(
            "UPDATE repositorios SET erro = %s WHERE id = %s AND status = 'pronto'",
            [motivo, repositorio_id],
        )
