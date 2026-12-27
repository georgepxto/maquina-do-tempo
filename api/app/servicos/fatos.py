"""Fatos calculados pelo código a partir da pergunta.

"Quando entrou o Docker?", "o que mudou em maio?" e "já usou WordPress?" têm resposta exata no
banco. A LLM erra essas contas com facilidade, então ela recebe o resultado pronto e só redige.

- Período: as datas escritas na pergunta viram um filtro nos commits.
- Nomes: para cada nome citado, a primeira vez em que aparece, a última mudança e se ainda
  existe. É a mesma ideia do "git log -S", feita com os diffs que já estão no banco.
"""

import calendar
import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from psycopg import Connection

from app.servicos.git import gerado_por_ferramenta

MAXIMO_NOMES = 3
MANIFESTOS = {
    "package.json", "cargo.toml", "requirements.txt", "pyproject.toml", "go.mod", "gemfile",
    "composer.json", "pom.xml", "build.gradle", "build.gradle.kts", "pubspec.yaml",
}  # fmt: skip

MESES = [
    "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
]  # fmt: skip
_MES = "|".join(MESES)
_ANO = r"(?:\s+de\s+|\s+|/)?(20\d{2})?"
DIA_E_MES = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(20\d{2}|\d{2}))?\b")
DIAS_DO_MES = re.compile(rf"\b(\d{{1,2}})o?(?:\s*(?:e|a|ate|ao)\s+(?:o\s+)?(?:dia\s+)?(\d{{1,2}}))?\s+de\s+({_MES})\b{_ANO}")
MES = re.compile(rf"\b(?:em|de|desde|ate|apos|no mes de|antes de|depois de|entre|e|a)\s+({_MES})\b{_ANO}")
ANO = re.compile(r"\b(?:em|de|desde|ate|ano de|antes de|depois de|durante)\s+(20\d{2})\b")


@dataclass
class Periodo:
    inicio: date
    fim: date

    def contem(self, dia: date) -> bool:
        return self.inicio <= dia <= self.fim

    def __str__(self) -> str:
        if self.inicio == self.fim:
            return f"{self.inicio:%d/%m/%Y}"
        return f"{self.inicio:%d/%m/%Y} a {self.fim:%d/%m/%Y}"


def ler_periodo(pergunta: str, dias: list[date]) -> Periodo | None:
    """O período escrito na pergunta. "dias" são as datas dos commits: sem o ano na pergunta,
    vale o mais recente em que houve algum commit naquele período."""
    texto = unicodedata.normalize("NFKD", pergunta.lower()).encode("ascii", "ignore").decode()
    achados: list[Periodo] = []

    def juntar(monta: Any, ano: str | None) -> None:
        anos = [int(ano) + (2000 if len(ano) == 2 else 0)] if ano else sorted({d.year for d in dias}, reverse=True)
        opcoes = []
        for candidato in anos:
            try:
                opcoes.append(monta(candidato))
            except ValueError:  # 31 de fevereiro, mês 13
                continue
        if opcoes:
            achados.append(next((p for p in opcoes if any(map(p.contem, dias))), opcoes[0]))

    for d, m, ano in DIA_E_MES.findall(texto):
        juntar(lambda a, d=d, m=m: Periodo(date(a, int(m), int(d)), date(a, int(m), int(d))), ano)
    for d1, d2, mes, ano in DIAS_DO_MES.findall(texto):
        m = MESES.index(mes) + 1
        juntar(lambda a, d1=d1, d2=d2, m=m: Periodo(date(a, m, int(d1)), date(a, m, int(d2 or d1))), ano)
    if not achados:
        for mes, ano in MES.findall(texto):
            m = MESES.index(mes) + 1
            juntar(lambda a, m=m: Periodo(date(a, m, 1), date(a, m, calendar.monthrange(a, m)[1])), ano)
    if not achados:
        for ano in ANO.findall(texto):
            juntar(lambda a: Periodo(date(a, 1, 1), date(a, 12, 31)), ano)
    if not achados:
        return None

    periodo = Periodo(min(p.inicio for p in achados), max(p.fim for p in achados))
    if re.search(r"\b(?:desde|a partir de|depois d[eo]|apos)\b", texto):
        periodo.fim = max(dias)
    elif re.search(r"\b(?:antes d[eo]|ate)\b", texto) and len(achados) == 1 and not re.search(r"\d\s+ate", texto):
        periodo.inicio = min(dias)
    return periodo if periodo.inicio <= periodo.fim else None


@dataclass
class Nome:
    nome: str
    texto: str  # o fato, pronto para a LLM
    existe: bool
    commits: set[str] = field(default_factory=set)  # os que sustentam o fato
    dependencia: bool = False  # já esteve em um package.json, Cargo.toml ou parecido


def nomes_da_pergunta(sugeridos: Iterable[str], pergunta: str) -> list[str]:
    """Só vale o que está escrito na pergunta: a LLM às vezes sugere um nome parecido."""
    base = pergunta.lower()
    limpos = (nome.strip(" \"'`?.,") for nome in sugeridos)
    return list(dict.fromkeys(n for n in limpos if len(n) >= 2 and n.lower() in base))[:MAXIMO_NOMES]


def procurar_nome(
    conexao: Connection, repositorio_id: int, nome: str, ate: datetime | None, dia: Any
) -> Nome:
    linhas = conexao.execute(
        """
        SELECT c.hash, c.data, c.ordem, c.titulo, c.corpo, m.caminho, m.tipo, m.diff
        FROM commits c
        -- LATERAL: procura commit por commit, pelo índice. Com um JOIN comum, o Postgres chegou
        -- a reler todos os diffs para cada commit.
        LEFT JOIN LATERAL (
            SELECT id, caminho, tipo, diff FROM mudancas
            WHERE commit_id = c.id AND (diff ILIKE %(parte)s OR caminho ILIKE %(parte)s)
        ) m ON true
        WHERE c.repositorio_id = %(id)s AND (%(ate)s::timestamptz IS NULL OR c.data <= %(ate)s)
          AND (m.id IS NOT NULL OR c.titulo ILIKE %(parte)s OR c.corpo ILIKE %(parte)s)
        ORDER BY c.ordem
        """,
        {"id": repositorio_id, "ate": ate, "parte": f"%{_escapar(_raiz(nome))}%"},
    ).fetchall()

    padrao = _padrao(nome)
    commits: dict[str, dict[str, Any]] = {}
    for linha in linhas:
        commit = commits.setdefault(
            linha["hash"], {**linha, "entrou": 0, "saiu": 0, "dependencia": 0, "arquivos_novos": [], "arquivos_tirados": []}
        )
        manifesto = (linha["caminho"] or "").rsplit("/", 1)[-1].lower() in MANIFESTOS
        if linha["caminho"] and not gerado_por_ferramenta(linha["caminho"]):
            for texto in (linha["diff"] or "").split("\n@@", 1)[-1].split("\n"):
                if texto[:1] in "+-" and padrao.search(texto):
                    commit["entrou" if texto[0] == "+" else "saiu"] += 1
                    if manifesto and _parece_dependencia(nome, texto):
                        commit["dependencia"] += 1 if texto[0] == "+" else -1
            if padrao.search(linha["caminho"]):
                chave = {"adicionado": "arquivos_novos", "removido": "arquivos_tirados"}.get(linha["tipo"])
                if chave:
                    commit[chave].append(linha["caminho"])
    com_nome = [
        c for c in commits.values()
        if c["entrou"] or c["saiu"] or c["arquivos_novos"] or c["arquivos_tirados"]
        or padrao.search(c["titulo"]) or padrao.search(c["corpo"])
    ]  # fmt: skip
    if not com_nome:
        return Nome(nome, f'- "{nome}": não aparece em nenhum commit, nem nas mensagens, nem no código.', False)

    def cita(c: dict[str, Any]) -> str:
        return f'{dia(c["data"])} [{c["hash"][:7]}] "{c["titulo"][:90]}"'

    fatos: list[str] = []
    citados: list[dict[str, Any]] = []
    no_codigo = [c for c in com_nome if c["entrou"] or c["arquivos_novos"]]
    if no_codigo:
        # "Sem Docker obrigatório" é uma menção, não a entrada do Docker. Vale o primeiro commit
        # com uma parte relevante das linhas, ou com um arquivo desse nome.
        minimo = max(c["entrou"] for c in no_codigo) * 0.3
        entrada = next(c for c in no_codigo if c["arquivos_novos"] or c["entrou"] >= minimo)
        arquivo = f', com o arquivo {entrada["arquivos_novos"][0]}' if entrada["arquivos_novos"] else ""
        fatos.append(f"entrou no código em {cita(entrada)}{arquivo}")
        citados.append(entrada)
        if entrada is not no_codigo[0]:
            fatos.append(f'antes, só uma menção solta em {dia(no_codigo[0]["data"])}')

    saldo = sum(c["entrou"] - c["saiu"] for c in com_nome)
    dependencias = [c for c in com_nome if c["dependencia"]]
    if dependencias:
        fatos.append(f"virou dependência em {cita(dependencias[0])}")
        citados.append(dependencias[0])
        if sum(c["dependencia"] for c in dependencias) <= 0:
            fatos.append(f"deixou de ser dependência em {cita(dependencias[-1])} e não é mais usado hoje")
            citados.append(dependencias[-1])
        else:
            fatos.append("continua como dependência hoje")
    elif saldo <= 0:
        saidas = [c for c in com_nome if c["saiu"] > c["entrou"] or c["arquivos_tirados"]]
        if saidas:
            maior = max(saidas, key=lambda c: c["saiu"] - c["entrou"])
            fatos.append(
                f'maior retirada em {cita(maior)} (saíram {maior["saiu"]} linhas, entraram {maior["entrou"]})'
            )
            citados.append(maior)

    no_titulo = [c for c in com_nome if padrao.search(c["titulo"]) and c not in citados][:4]
    if no_titulo:
        fatos.append("também citado no título de " + "; ".join(cita(c) for c in no_titulo))
        citados += no_titulo
    if not fatos:
        fatos.append(f"só aparece na mensagem de {cita(com_nome[0])}")
        citados.append(com_nome[0])
    if no_codigo and not dependencias:
        fatos.append(f"cerca de {saldo} linhas com esse nome hoje" if saldo > 0 else "não está mais no código hoje")
    return Nome(nome, f'- "{nome}": ' + "; ".join(fatos) + ".", True, {c["hash"] for c in citados}, bool(dependencias))


def _parece_dependencia(nome: str, linha: str) -> bool:
    """O nome é a chave da linha: "react": "^19", hidapi = "2.6", httpx==0.28."""
    chave = re.match(r"""[+-]\s*["']?(?:require\s+)?([@\w./-]+)""", linha)
    return bool(chave) and chave[1].lower().rsplit("/", 1)[-1] in {nome.lower(), _raiz(nome).lower()}


def _raiz(nome: str) -> str:
    """ "three.js" costuma ser importado como "three"."""
    return re.sub(r"\.(?:js|io|py|rs)$", "", nome, flags=re.IGNORECASE)


def _padrao(nome: str) -> re.Pattern[str]:
    raiz = _raiz(nome)
    partes = rf"(?<![a-z0-9]){re.escape(nome)}(?![a-z0-9])|(?<![a-z0-9]){re.escape(nome)}(?:file|ignore)\b"
    if raiz != nome:
        partes += rf"|[\"']{re.escape(raiz)}[\"'/]"
    return re.compile(partes, re.IGNORECASE)


def _escapar(texto: str) -> str:
    return re.sub(r"([\\%_])", r"\\\1", texto)
