"""Mostra o histórico de um repositório no terminal, sem usar a API nem o banco.

Uso: python mostrar_historico.py https://github.com/dono/nome
"""

import sys

from app.modelos import separar_endereco
from app.servicos.git import ErroGit, clonar, ler_branch, ler_commits


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    try:
        with clonar(*separar_endereco(sys.argv[1])) as pasta:
            branch, commits = ler_branch(pasta), ler_commits(pasta)
    except (ErroGit, ValueError) as erro:
        print(f"Erro: {erro}")
        return 1

    print(f"{len(commits)} commits no branch {branch}\n")
    for c in commits:
        mais = sum(m.adicionadas for m in c.mudancas)
        menos = sum(m.removidas for m in c.mudancas)
        print(f"{c.hash[:7]}  {c.data:%d/%m/%Y}  {len(c.mudancas):>3} arq.  +{mais:<5} -{menos:<5} {c.titulo[:60]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
