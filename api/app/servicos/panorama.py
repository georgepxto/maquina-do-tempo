"""A visão do todo: linha do tempo, números e README do projeto.

Os trechos da busca são como páginas soltas de um livro. Para "quando mudou?" ou "resuma a
evolução", a LLM precisa do índice, e é isto que este arquivo monta.
"""

from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from psycopg import Connection

from app.config import config
from app.servicos.busca import NOMES_DO_ARQUIVO, extrair_termos

LIMITE_LINHA_DO_TEMPO = 7000  # caracteres
LIMITE_LEIA_ME = 2500


@dataclass
class Panorama:
    commits: list[dict[str, Any]]
    fatos: str
    leia_me: str

    def linha_do_tempo(self, pergunta: str, citados: set[str], limite: int) -> str:
        """Um commit por linha. Se não couberem todos, ficam os mais úteis para a pergunta."""
        linhas = {c["hash"]: f"{dia(c['data'])} [{c['hash'][:7]}] {c['titulo'][:110]}" for c in self.commits}
        if sum(len(linha) + 1 for linha in linhas.values()) <= limite:
            return "\n".join(linhas.values())

        termos = set(extrair_termos(pergunta))
        maiores = sorted(self.commits, key=tamanho, reverse=True)[:15]
        passo = max(1, len(self.commits) // 40)
        ordem = [
            self.commits[0],
            self.commits[-1],
            *(c for c in self.commits if c["hash"] in citados),
            *(c for c in self.commits if termos & set(extrair_termos(c["titulo"]))),
            *maiores,
            *self.commits[::passo],  # uma amostra ao longo do tempo todo
            *reversed(self.commits),
        ]
        escolhidos: set[str] = set()
        total = 0
        for commit in ordem:
            if commit["hash"] in escolhidos:
                continue
            total += len(linhas[commit["hash"]]) + 1
            if total > limite:
                break
            escolhidos.add(commit["hash"])
        visiveis = [linha for hash_, linha in linhas.items() if hash_ in escolhidos]
        return f"(lista parcial: {len(visiveis)} de {len(linhas)} commits)\n" + "\n".join(visiveis)


def dia(data: datetime) -> str:
    """O banco devolve em UTC. Um commit das 22h cairia no dia seguinte sem a conversão."""
    try:
        fuso = ZoneInfo(config.fuso)
    except ZoneInfoNotFoundError:
        fuso = None  # sem a lista de fusos (pacote tzdata), usa o relógio da máquina
    return f"{data.astimezone(fuso):%d/%m/%Y}"


def tamanho(commit: dict[str, Any]) -> int:
    return commit["adicionadas"] + commit["removidas"]


def montar(
    conexao: Connection, repositorio_id: int, arquivo: str | None, ate: datetime | None
) -> Panorama:
    repositorio = conexao.execute(
        "SELECT dono, nome, leia_me FROM repositorios WHERE id = %s", [repositorio_id]
    ).fetchone()
    commits = conexao.execute(
        NOMES_DO_ARQUIVO
        + """
        SELECT c.hash, c.data, c.titulo, c.corpo, c.autor, c.total_linhas,
               coalesce(sum(m.adicionadas), 0)::int AS adicionadas,
               coalesce(sum(m.removidas), 0)::int AS removidas
        FROM commits c LEFT JOIN mudancas m ON m.commit_id = c.id
        WHERE c.repositorio_id = %(id)s
          AND (%(ate)s::timestamptz IS NULL OR c.data <= %(ate)s)
        GROUP BY c.id
        HAVING %(arquivo)s::text IS NULL
            OR bool_or(m.caminho IN (SELECT caminho FROM nomes))
        ORDER BY c.ordem
        """,
        {"id": repositorio_id, "arquivo": arquivo, "ate": ate},
    ).fetchall()
    # O README guardado é o de hoje. Em uma pergunta sobre o passado, ele contaria o futuro.
    leia_me = "" if ate else ((repositorio or {}).get("leia_me") or "")
    return Panorama(commits, _fatos(repositorio, commits, arquivo), leia_me[:LIMITE_LEIA_ME])


def _fatos(
    repositorio: dict[str, Any] | None, commits: list[dict[str, Any]], arquivo: str | None
) -> str:
    if not repositorio or not commits:
        return ""
    autores = Counter(c["autor"] for c in commits).most_common(8)
    meses = Counter(dia(c["data"])[3:] for c in commits)
    maiores = sorted(commits, key=tamanho, reverse=True)[:6]
    fatos = [
        f"Projeto: {repositorio['dono']}/{repositorio['nome']}",
        *([f"Só os commits que mexeram em: {arquivo}"] if arquivo else []),
        f"Total de commits: {len(commits)}, de {dia(commits[0]['data'])} a {dia(commits[-1]['data'])}",
        f"Autores: {', '.join(f'{nome} ({n})' for nome, n in autores)}",
        f"Commits por mês: {', '.join(f'{mes}: {n}' for mes, n in list(meses.items())[-18:])}",
        f"Linhas de código no último commit: {commits[-1]['total_linhas']}",
        "Commits que mais mexeram no código: "
        + "; ".join(
            f"{dia(c['data'])} {c['titulo'][:80]} (+{c['adicionadas']} -{c['removidas']})"
            for c in maiores
        ),
    ]
    return "\n".join(fatos)
