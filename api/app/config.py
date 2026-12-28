"""Lê a configuração do arquivo .env, na raiz do projeto."""

from pathlib import Path

from psycopg.conninfo import make_conninfo
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

RAIZ = Path(__file__).resolve().parents[2]


class Config(BaseSettings):
    # Variáveis do sistema têm prioridade sobre o .env.
    model_config = SettingsConfigDict(env_file=RAIZ / ".env", env_file_encoding="utf-8", extra="ignore")

    postgres_user: str
    postgres_password: str
    postgres_db: str
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5433

    ollama_host: str = "127.0.0.1"
    ollama_port: int = 11435
    # Na VPS não há placa: os embeddings ficam sempre no processador.
    placa_de_video: bool = True
    modelo_embeddings: str = "bge-m3"
    modelo_llm: str = "qwen3:8b"

    # Vazio: a LLM é o modelo local do Ollama. Preenchido: um serviço no formato da OpenAI.
    llm_url: str = ""
    llm_chave: str = ""
    llm_raciocinio: str = ""

    # Para mostrar as datas dos commits no dia certo.
    fuso: str = "America/Sao_Paulo"

    chave_api: str = ""
    perguntas_por_visitante: int = Field(default=15, ge=1)
    perguntas_por_dia: int = Field(default=200, ge=1)

    @property
    def ollama_url(self) -> str:
        return f"http://{self.ollama_host}:{self.ollama_port}"

    @property
    def conexao(self) -> str:
        return make_conninfo(
            user=self.postgres_user,
            password=self.postgres_password,
            dbname=self.postgres_db,
            host=self.postgres_host,
            port=self.postgres_port,
            connect_timeout=5,
        )


config = Config()
