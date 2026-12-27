"""Lê a configuração do arquivo .env, na raiz do projeto."""

from pathlib import Path

from psycopg.conninfo import make_conninfo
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
