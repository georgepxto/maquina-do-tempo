-- Quantas perguntas cada visitante fez por dia. O visitante '*' é a soma de todos.
-- O endereço IP não é gravado: "visitante" é um código que muda a cada dia.

CREATE TABLE uso (
    dia       date NOT NULL,
    visitante text NOT NULL,
    perguntas integer NOT NULL,
    PRIMARY KEY (dia, visitante)
);
