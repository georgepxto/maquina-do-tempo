-- O histórico aparece na tela antes de os embeddings ficarem prontos. "calcular" marca os
-- trechos que devem ter embedding: enquanto ele for nulo, o trecho está na fila.
ALTER TABLE trechos ADD COLUMN calcular boolean NOT NULL DEFAULT false;
UPDATE trechos SET calcular = true WHERE embedding IS NOT NULL;

CREATE INDEX trechos_na_fila ON trechos (id) WHERE calcular AND embedding IS NULL;
