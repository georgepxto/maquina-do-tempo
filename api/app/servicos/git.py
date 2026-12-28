"""Lê o histórico de um repositório usando o próprio Git.

Nada aqui conhece a API nem o banco: entra um endereço, saem objetos Commit.
Isso permite testar tudo com um repositório pequeno criado no próprio teste.
"""

import os
import re
import shutil
import subprocess
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory, gettempdir

PREFIXO = "maquina-"  # das pastas temporárias
LEITURAS_AO_MESMO_TEMPO = min(8, os.cpu_count() or 1)
LIMITE_COMMITS = 500
LIMITE_BYTES = 200 * 1024 * 1024
MUITO_GRANDE = f"Repositório acima de {LIMITE_BYTES // 1024**2} MB"
DEMOROU_NO_CLONE = "O download demorou demais. O repositório pode ser grande demais"
INTERVALO_DA_VIGIA = 0.5  # segundos entre as conferências do tamanho durante o clone
LIMITE_DIFF = 100_000  # caracteres por arquivo em cada commit
LIMITE_LEIA_ME = 20_000
TEMPO_CLONE = 120  # segundos
TEMPO_LEITURA = 60

TIPOS = {
    "A": "adicionado",
    "M": "modificado",
    "T": "modificado",  # mudou de tipo, como arquivo que virou link
    "D": "removido",
    "R": "renomeado",
}

ARQUIVOS_DE_LOCK = {
    "cargo.lock", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock",
    "poetry.lock", "uv.lock", "composer.lock", "gemfile.lock", "go.sum",
}  # fmt: skip


class ErroGit(Exception):
    """Falha esperada, com uma mensagem que pode ser mostrada ao usuário."""


@dataclass
class Mudanca:
    caminho: str
    tipo: str
    adicionadas: int
    removidas: int
    caminho_antigo: str | None = None
    diff: str | None = None  # None quando o arquivo é binário


@dataclass
class Commit:
    hash: str
    autor: str
    data: datetime
    titulo: str
    corpo: str
    merge: bool
    mudancas: list[Mudanca] = field(default_factory=list)
    total_linhas: int = 0


def gerado_por_ferramenta(caminho: str) -> bool:
    """Arquivos de lock e minificados: ninguém os escreve, então não explicam nada."""
    nome = PurePosixPath(caminho).name.lower()
    return nome in ARQUIVOS_DE_LOCK or nome.endswith((".min.js", ".min.css", ".map"))


def apagar_sobras() -> None:
    """Pastas de clones que ficaram para trás porque a API foi morta no meio."""
    antigas = time.time() - 3600  # as recentes podem ser de outra cópia da API
    for pasta in Path(gettempdir()).glob(f"{PREFIXO}*"):
        try:
            if pasta.is_dir() and pasta.stat().st_mtime < antigas:
                shutil.rmtree(pasta, ignore_errors=True)
        except OSError:
            continue


def _tamanho(pasta: Path) -> int:
    total = 0
    for arquivo in pasta.rglob("*"):
        try:
            total += arquivo.stat().st_size
        except OSError:  # o Git apaga arquivos temporários enquanto baixa
            continue
    return total


def _git(*argumentos: str, tempo: int, isolar: bool = True, vigiada: Path | None = None) -> str:
    """Roda o Git. Se a pasta vigiada passar do limite de tamanho, para na hora."""
    # Os argumentos vão em lista, sem passar por um shell: um endereço com ";" ou
    # "&&" seria só um texto estranho, nunca um segundo comando.
    ambiente = os.environ | {
        "GIT_TERMINAL_PROMPT": "0",  # nunca parar para pedir senha
        "GCM_INTERACTIVE": "never",
        "LC_ALL": "C",
    }
    if isolar:
        # A leitura não pode mudar conforme a configuração de Git de cada pessoa.
        ambiente |= {"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1"}
    try:
        processo = subprocess.Popen(
            ["git", *argumentos],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=ambiente,
        )
    except FileNotFoundError:
        raise ErroGit("O Git não está instalado") from None
    fim = time.monotonic() + tempo
    with processo:
        try:
            while True:
                resta = fim - time.monotonic()
                try:
                    espera = min(resta, INTERVALO_DA_VIGIA) if vigiada else resta
                    saida, erros = processo.communicate(timeout=max(espera, 0))
                    break
                except subprocess.TimeoutExpired:
                    if time.monotonic() >= fim:
                        raise ErroGit(DEMOROU_NO_CLONE if vigiada else "O Git demorou demais") from None
                    if vigiada and _tamanho(vigiada) > LIMITE_BYTES:
                        raise ErroGit(MUITO_GRANDE) from None
        except BaseException:
            # terminate, e não kill: assim o Git encerra também os processos que ele abriu.
            processo.terminate()
            try:
                processo.wait(5)
            except subprocess.TimeoutExpired:
                processo.kill()
            raise
    if processo.returncode != 0:
        detalhe = erros.decode("utf-8", "replace").strip()
        raise ErroGit(detalhe.splitlines()[-1] if detalhe else "O Git falhou")
    return saida.decode("utf-8", "replace")


@contextmanager
def clonar(dono: str, nome: str) -> Iterator[Path]:
    """Clona do GitHub em uma pasta temporária, apagada ao sair do bloco with."""
    with _clonar_endereco(f"https://github.com/{dono}/{nome}.git") as pasta:
        yield pasta


@contextmanager
def _clonar_endereco(endereco: str) -> Iterator[Path]:
    with TemporaryDirectory(prefix=PREFIXO, ignore_cleanup_errors=True) as temporaria:
        pasta = Path(temporaria) / "repo.git"
        try:
            _git(
                # Sem credenciais: um repositório privado seu não entra por engano.
                "-c", "credential.helper=",
                # --bare traz só o histórico, sem escrever os arquivos do projeto.
                "clone", "--quiet", "--bare", "--single-branch", "--no-tags",
                # Um a mais que o limite basta para saber que passou, sem baixar o resto.
                f"--depth={LIMITE_COMMITS + 1}",
                "--", endereco, str(pasta),
                tempo=TEMPO_CLONE,
                vigiada=pasta,
                isolar=False,  # o acesso à rede pode depender da configuração da máquina
            )  # fmt: skip
        except ErroGit as erro:
            texto = str(erro).lower()
            if "not found" in texto or "could not read username" in texto:
                raise ErroGit("Repositório não encontrado ou privado") from None
            raise
        if _tamanho(pasta) > LIMITE_BYTES:
            raise ErroGit(MUITO_GRANDE)
        yield pasta


def ler_branch(pasta: Path) -> str:
    return _git("-C", str(pasta), "symbolic-ref", "--short", "HEAD", tempo=TEMPO_LEITURA).strip()


def ler_leia_me(pasta: Path) -> str | None:
    """O README da raiz, no estado atual."""
    nomes = _git("-C", str(pasta), "ls-tree", "--name-only", "-z", "HEAD", tempo=TEMPO_LEITURA)
    nome = next((n for n in nomes.split("\0") if n.lower() in ("readme.md", "readme", "readme.txt")), None)
    if nome is None:
        return None
    texto = _git("-C", str(pasta), "show", f"HEAD:{nome}", tempo=TEMPO_LEITURA)
    return texto.replace("\0", "")[:LIMITE_LEIA_ME]


def ler_commits(pasta: Path) -> list[Commit]:
    """Devolve os commits do branch principal, do mais antigo para o mais novo."""
    repo = ("-C", str(pasta))
    try:
        quantidade = int(_git(*repo, "rev-list", "--count", "HEAD", "--", tempo=TEMPO_LEITURA))
    except ErroGit:
        raise ErroGit("O repositório não tem commits") from None
    if quantidade > LIMITE_COMMITS:
        raise ErroGit(f"O repositório passa do limite de {LIMITE_COMMITS} commits")

    # O caractere nulo separa os campos porque não pode aparecer em uma mensagem.
    saida = _git(
        *repo, "log", "-z", "--topo-order", "--reverse", "--encoding=UTF-8",
        "--format=%H%x00%an%x00%aI%x00%P%x00%s%x00%b", "HEAD", "--",
        tempo=TEMPO_LEITURA,
    )  # fmt: skip
    campos = saida.removesuffix("\0").split("\0")

    commits: list[Commit] = []
    for i in range(0, quantidade * 6, 6):
        hash_, autor, data, pais, titulo, corpo = campos[i : i + 6]
        commit = Commit(
            hash=hash_,
            autor=autor,
            data=datetime.fromisoformat(data.replace("Z", "+00:00")),
            titulo=titulo,
            corpo=corpo.strip(),
            merge=len(pais.split()) > 1,
        )
        commits.append(commit)

    # Cada commit precisa de duas chamadas ao Git, e quase todo o tempo é espera por elas.
    # O diff de um merge repetiria os commits que ele junta.
    comuns = [c for c in commits if not c.merge]
    with ThreadPoolExecutor(LEITURAS_AO_MESMO_TEMPO) as leitores:
        lidas = leitores.map(lambda c: _ler_mudancas(pasta, c.hash), comuns)
        for commit, mudancas in zip(comuns, lidas, strict=True):
            commit.mudancas = mudancas

    linhas = 0
    for commit in commits:
        # Soma do que entrou menos o que saiu. É aproximado se um merge teve
        # conflitos resolvidos à mão.
        linhas += sum(
            m.adicionadas - m.removidas for m in commit.mudancas if not _fora_da_contagem(m)
        )
        commit.total_linhas = max(linhas, 0)
    return commits


def _fora_da_contagem(mudanca: Mudanca) -> bool:
    return gerado_por_ferramenta(mudanca.caminho)


def _ler_mudancas(pasta: Path, hash_: str) -> list[Mudanca]:
    comando = (
        "-C", str(pasta), "diff-tree", "--root", "--no-commit-id", "-r",
        "--find-renames", "--no-ext-diff", "--no-textconv", "--no-color",
    )  # fmt: skip
    resumo = _git(*comando, "-z", "--raw", "--numstat", hash_, tempo=TEMPO_LEITURA)
    if not resumo:
        return []
    mudancas = _interpretar_resumo(resumo)
    texto = _git(*comando, "--patch", hash_, tempo=TEMPO_LEITURA)
    _anexar_diffs(mudancas, texto)
    return mudancas


def _interpretar_resumo(resumo: str) -> list[Mudanca]:
    """Interpreta a saída de --raw (o tipo) seguida da de --numstat (as linhas)."""
    itens = iter(resumo.split("\0"))
    mudancas: list[Mudanca] = []
    numeros: list[tuple[int, int]] = []
    for item in itens:
        if item.startswith(":"):  # ":modo modo hash hash R100", e depois os caminhos
            letra = item.split()[-1][0]
            antigo = next(itens) if letra == "R" else None
            mudancas.append(Mudanca(next(itens), TIPOS.get(letra, "modificado"), 0, 0, antigo))
        elif item:  # "12\t3\tcaminho"; em renomeados, os caminhos vêm depois
            adicionadas, removidas, caminho = item.split("\t", 2)
            if not caminho:
                next(itens), next(itens)
            binario = adicionadas == "-"
            numeros.append((0, 0) if binario else (int(adicionadas), int(removidas)))
    for mudanca, (adicionadas, removidas) in zip(mudancas, numeros, strict=True):
        mudanca.adicionadas, mudanca.removidas = adicionadas, removidas
    return mudancas


def _anexar_diffs(mudancas: list[Mudanca], texto: str) -> None:
    """Divide o diff por arquivo. O Git usa a mesma ordem do resumo."""
    # Dentro de um diff, toda linha de código começa com " ", "+" ou "-". Então
    # "diff --git" no começo da linha é sempre o cabeçalho de um arquivo.
    partes = re.split(r"^(?=diff --git )", texto, flags=re.MULTILINE)[1:]
    if len(partes) != len(mudancas):
        # Acontece quando um arquivo muda de tipo: o Git mostra dois diffs para ele.
        return
    for mudanca, parte in zip(mudancas, partes, strict=True):
        if re.search(r"^Binary files .* differ$", parte.split("\n@@", 1)[0], re.MULTILINE):
            continue
        if len(parte) > LIMITE_DIFF:
            parte = parte[:LIMITE_DIFF] + "\n[diff cortado por ser grande demais]\n"
        # O Postgres não aceita o caractere nulo em colunas de texto.
        mudanca.diff = parte.replace("\0", "\ufffd")
