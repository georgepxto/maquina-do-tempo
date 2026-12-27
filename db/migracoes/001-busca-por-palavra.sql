-- A coluna antiga tratava "res/resources.o" como uma palavra só, e quem procurava
-- "resources.o" não achava. Agora tudo que não é letra ou número separa palavras, e os
-- acentos saem, porque os comentários do código costumam vir sem eles.

ALTER TABLE trechos DROP COLUMN IF EXISTS busca;

ALTER TABLE trechos ADD COLUMN palavras tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', regexp_replace(
        translate(lower(texto), 'áàâãäéèêíìîóòôõöúùûüç', 'aaaaaeeeiiiooooouuuuc'),
        '[^a-z0-9]+', ' ', 'g'
    ))
) STORED;

CREATE INDEX trechos_por_palavra ON trechos USING gin (palavras);
