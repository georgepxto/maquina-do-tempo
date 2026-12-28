-- A busca compara as palavras só dos trechos do repositório aberto, já separados, e por isso
-- nunca usou este índice. Ele ocupava espaço e atrasava a gravação de cada embedding.
DROP INDEX IF EXISTS trechos_por_palavra;
