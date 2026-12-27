"""A visão do todo: linha do tempo, números e README do projeto.

Os trechos da busca são como páginas soltas de um livro. Para "quando mudou?" ou "resuma a
evolução", a LLM precisa do índice, e é isto que este arquivo monta.
"""

from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from itertools import pairwise
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from psycopg import Connection

from app.config import config
from app.servicos.busca import NOMES_DO_ARQUIVO, extrair_termos
from app.servicos.fatos import Periodo
from app.servicos.git import gerado_por_ferramenta

LIMITE_LINHA_DO_TEMPO = 7000  # caracteres
PAUSA_MINIMA = 14  # dias sem commit para contar como pausa


@dataclass
class Panorama:
    commits: list[dict[str, Any]]
    fatos: str
    leia_me: str

    def do_periodo(self, periodo: Periodo) -> list[dict[str, Any]]:
        return [c for c in self.commits if periodo.contem(local(c["data"]).date())]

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
    return f"{local(data):%d/%m/%Y}"


def local(data: datetime) -> datetime:
    """O banco devolve em UTC. Um commit das 22h cairia no dia seguinte sem a conversão."""
    try:
        fuso = ZoneInfo(config.fuso)
    except ZoneInfoNotFoundError:
        fuso = None  # sem a lista de fusos (pacote tzdata), usa o relógio da máquina
    return data.astimezone(fuso)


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
    arquivos = conexao.execute(
        """
        SELECT m.caminho, count(DISTINCT c.id) AS vezes
        FROM mudancas m JOIN commits c ON c.id = m.commit_id
        WHERE c.repositorio_id = %(id)s AND (%(ate)s::timestamptz IS NULL OR c.data <= %(ate)s)
        GROUP BY m.caminho ORDER BY vezes DESC, m.caminho LIMIT 20
        """,
        {"id": repositorio_id, "ate": ate},
    ).fetchall()
    # O README guardado é o de hoje. Em uma pergunta sobre o passado, ele contaria o futuro.
    leia_me = "" if ate else ((repositorio or {}).get("leia_me") or "")
    return Panorama(commits, _fatos(repositorio, commits, arquivos, arquivo), leia_me)


def _fatos(
    repositorio: dict[str, Any] | None,
    commits: list[dict[str, Any]],
    arquivos: list[dict[str, Any]],
    arquivo: str | None,
) -> str:
    if not repositorio or not commits:
        return ""
    autores = Counter(c["autor"] for c in commits).most_common(8)
    meses = Counter(dia(c["data"])[3:] for c in commits)
    maiores = sorted(commits, key=tamanho, reverse=True)[:6]
    mexidos = [a for a in arquivos if not gerado_por_ferramenta(a["caminho"])][:5]
    em_ordem = pairwise(sorted(commits, key=lambda c: c["data"]))
    pausas = [((b["data"] - a["data"]).days, a, b) for a, b in em_ordem]
    pausas = sorted((p for p in pausas if p[0] >= PAUSA_MINIMA), key=lambda p: p[0])
    fatos = [
        f"Projeto: {repositorio['dono']}/{repositorio['nome']}",
        *([f"Só os commits que mexeram em: {arquivo}"] if arquivo else []),
        f"Total de commits: {len(commits)}, de {dia(commits[0]['data'])} a {dia(commits[-1]['data'])}",
        f"Autores: {', '.join(f'{nome} ({n})' for nome, n in autores)}",
        f"Commits por mês: {', '.join(f'{mes}: {n}' for mes, n in list(meses.items())[-18:])}",
        f"Primeiro commit: {dia(commits[0]['data'])} {commits[0]['titulo'][:80]}",
        f"Último commit: {dia(commits[-1]['data'])} {commits[-1]['titulo'][:80]}",
        "Períodos sem nenhum commit: "
        + ("; ".join(
            f"de {dia(a['data'])} a {dia(b['data'])} ({n} dias)" for n, a, b in reversed(pausas[-3:])
        ) or f"nenhum de {PAUSA_MINIMA} dias ou mais"),
        *(
            ["Arquivos que mudaram em mais commits: "
             + "; ".join(f"{a['caminho']} ({a['vezes']} commits)" for a in mexidos)]
            if mexidos and not arquivo else []
        ),
        f"Linhas de código no último commit: {commits[-1]['total_linhas']}",
        "Commits que mais mexeram no código, do maior para o menor: "
        + "; ".join(
            f"{dia(c['data'])} {c['titulo'][:80]} (+{c['adicionadas']} -{c['removidas']})"
            for c in maiores
        ),
    ]
    return "\n".join(fatos)
