-- Tabelas do projeto. O Docker executa este arquivo na criação do banco.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE repositorios (
    id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dono          text NOT NULL,
    nome          text NOT NULL,
    branch        text,
    ultimo_hash   text,
    status        text NOT NULL DEFAULT 'na_fila'
                  CHECK (status IN ('na_fila', 'importando', 'pronto', 'erro')),
    erro          text,
    criado_em     timestamptz NOT NULL DEFAULT now(),
    atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- O GitHub não diferencia maiúsculas, então a comparação é feita em minúsculas.
CREATE UNIQUE INDEX repositorios_endereco_unico ON repositorios (lower(dono), lower(nome));

CREATE TABLE commits (
    id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    repositorio_id integer NOT NULL REFERENCES repositorios ON DELETE CASCADE,
    hash           text NOT NULL,
    autor          text NOT NULL,
    data           timestamptz NOT NULL,
    ordem          integer NOT NULL,
    titulo         text NOT NULL,
    corpo          text NOT NULL DEFAULT '',
    total_linhas   integer NOT NULL DEFAULT 0,
    UNIQUE (repositorio_id, hash)
);

CREATE TABLE mudancas (
    id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    commit_id      integer NOT NULL REFERENCES commits ON DELETE CASCADE,
    caminho        text NOT NULL,
    caminho_antigo text,
    tipo           text NOT NULL
                   CHECK (tipo IN ('adicionado', 'modificado', 'removido', 'renomeado')),
    adicionadas    integer NOT NULL DEFAULT 0,
    removidas      integer NOT NULL DEFAULT 0,
    diff           text
);

CREATE INDEX mudancas_por_commit ON mudancas (commit_id);
CREATE INDEX mudancas_por_caminho ON mudancas (caminho);

CREATE TABLE trechos (
    id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    commit_id  integer NOT NULL REFERENCES commits ON DELETE CASCADE,
    mudanca_id integer REFERENCES mudancas ON DELETE CASCADE,
    origem     text NOT NULL CHECK (origem IN ('mensagem', 'diff')),
    texto      text NOT NULL,
    embedding  vector(1024),  -- tamanho gerado pelo modelo bge-m3 (Dia 5)
    busca      tsvector GENERATED ALWAYS AS (to_tsvector('simple', texto)) STORED,
    CHECK ((origem = 'diff') = (mudanca_id IS NOT NULL))
);

CREATE INDEX trechos_por_commit ON trechos (commit_id);
CREATE INDEX trechos_por_mudanca ON trechos (mudanca_id);
CREATE INDEX trechos_por_palavra ON trechos USING gin (busca);

CREATE TABLE perguntas (
    id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    repositorio_id integer NOT NULL REFERENCES repositorios ON DELETE CASCADE,
    texto          text NOT NULL,
    resposta       text NOT NULL,
    situacao       text NOT NULL
                   CHECK (situacao IN ('registrado', 'pista', 'nao_encontrado')),
    evidencias     jsonb NOT NULL DEFAULT '[]',
    criada_em      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX perguntas_por_repositorio ON perguntas (repositorio_id);
