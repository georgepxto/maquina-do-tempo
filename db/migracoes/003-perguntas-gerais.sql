-- Respostas a perguntas que não são "por quê" (quando, quem, o que é) não têm motivo a
-- registrar. Elas ganham uma situação própria.
ALTER TABLE perguntas DROP CONSTRAINT perguntas_situacao_check;
ALTER TABLE perguntas ADD CONSTRAINT perguntas_situacao_check
    CHECK (situacao IN ('registrado', 'pista', 'respondido', 'nao_encontrado'));

-- O README atual, para explicar o que o projeto é. Entra na importação.
ALTER TABLE repositorios ADD COLUMN leia_me text;
