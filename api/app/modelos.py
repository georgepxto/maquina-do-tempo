"""Formato dos dados que entram e saem da API."""

import re
from datetime import datetime
from enum import Enum

from pydantic import AwareDatetime, BaseModel, Field, field_validator

# Só aceita https://github.com/dono/nome, com ".git" ou "/" opcionais no final.
# No Dia 3 este endereço vai para o comando "git clone", por isso a regra é rígida.
ENDERECO_GITHUB = re.compile(
    r"https://github\.com/"
    r"(?P<dono>[A-Za-z0-9][A-Za-z0-9-]{0,38})/"
    r"(?P<nome>[A-Za-z0-9._-]{1,100}?)"
    r"(?:\.git)?/?"
)


def separar_endereco(url: str) -> tuple[str, str]:
    """Devolve (dono, nome) ou levanta ValueError se o endereço não servir."""
    achado = ENDERECO_GITHUB.fullmatch(url)
    if achado is None or achado["nome"] in {".", "..", ".git"}:
        raise ValueError("Use um endereço no formato https://github.com/dono/nome")
    return achado["dono"], achado["nome"]


class Status(str, Enum):
    na_fila = "na_fila"
    importando = "importando"
    pronto = "pronto"
    erro = "erro"


class RepositorioEntrada(BaseModel):
    """O que o cliente envia."""

    url: str = Field(
        max_length=200,
        examples=["https://github.com/georgepxto/wireless-battery-rust"],
    )

    @field_validator("url")
    @classmethod
    def validar_url(cls, valor: str) -> str:
        valor = valor.strip()
        separar_endereco(valor)
        return valor


class RepositorioSaida(BaseModel):
    """O que a API devolve."""

    id: int
    dono: str
    nome: str
    status: Status
    erro: str | None = Field(description="Motivo da falha na importação ou na leitura")
    branch: str | None
    total_commits: int
    primeiro_commit: datetime | None
    ultimo_commit: datetime | None
    trechos_total: int = Field(description="Trechos que devem ganhar embedding")
    trechos_lidos: int = Field(description="Quantos já ganharam; a leitura segue depois do pronto")
    criado_em: datetime


class CommitResumo(BaseModel):
    """Um ponto da linha do tempo."""

    ordem: int
    hash: str
    autor: str
    data: datetime
    titulo: str
    total_linhas: int = Field(description="Linhas do projeto depois deste commit")
    arquivos: int
    adicionadas: int
    removidas: int


class MudancaSaida(BaseModel):
    caminho: str
    caminho_antigo: str | None
    tipo: str
    adicionadas: int
    removidas: int
    diff: str | None = Field(description="Vazio quando o arquivo é binário")


class CommitDetalhe(CommitResumo):
    corpo: str
    mudancas: list[MudancaSaida]


class ArquivoSaida(BaseModel):
    caminho: str
    commits: int
    existe: bool = Field(description="Falso se o arquivo já foi removido")
    gerado: bool = Field(description="Arquivo de lock ou minificado, que ninguém escreve")
    ordens: list[int] = Field(description="Ordem de cada commit que mexeu no arquivo")


class TrechoEncontrado(BaseModel):
    hash: str
    data: datetime
    titulo: str
    origem: str = Field(description="mensagem ou diff")
    caminho: str | None
    texto: str
    semelhanca: float = Field(description="Quanto mais perto de 1, mais parecido")


class Situacao(str, Enum):
    registrado = "registrado"  # o motivo está escrito no histórico
    pista = "pista"  # há mudanças relacionadas, mas ninguém escreveu o motivo
    respondido = "respondido"  # pergunta que não é de motivo, respondida com o histórico
    nao_encontrado = "nao_encontrado"


class Conversa(BaseModel):
    pergunta: str = Field(max_length=500)
    resposta: str = Field(max_length=3000)


class PerguntaEntrada(BaseModel):
    texto: str = Field(
        min_length=5, max_length=500, examples=["Por que o hidapi foi removido?"]
    )
    arquivo: str | None = Field(
        default=None, max_length=1000, description="Só o histórico deste arquivo", examples=[None]
    )
    ate: AwareDatetime | None = Field(
        default=None, description="Só o que existia até esta data", examples=[None]
    )
    conversa: list[Conversa] = Field(
        default=[],
        max_length=3,
        description="As últimas perguntas e respostas, para entender 'e antes disso?'",
        examples=[[]],
    )


class Evidencia(BaseModel):
    hash: str
    data: datetime
    titulo: str
    origem: str
    caminho: str | None
    citacao: str = Field(description="Texto encontrado no commit")


class PerguntaSaida(BaseModel):
    id: int
    texto: str
    resposta: str
    situacao: Situacao
    evidencias: list[Evidencia]
    criada_em: datetime
