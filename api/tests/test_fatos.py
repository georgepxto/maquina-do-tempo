from datetime import date

import pytest

from app.servicos.fatos import ler_periodo, nomes_da_pergunta

DIAS = [date(2025, 10, 10), date(2026, 3, 5), date(2026, 11, 19), date(2026, 12, 3), date(2026, 12, 24)]


@pytest.mark.parametrize(
    ("pergunta", "esperado"),
    [
        ("qual versão saiu em 19/11?", "19/11/2026"),
        ("o que mudou nos dias 3 e 4 de dezembro?", "03/12/2026 a 04/12/2026"),
        ("quantos commits em 24 de dezembro de 2026?", "24/12/2026"),
        ("o que foi feito em outubro?", "01/10/2025 a 31/10/2025"),
        ("o que mudou em março?", "01/03/2026 a 31/03/2026"),
        ("e entre março e novembro de 2026?", "01/03/2026 a 30/11/2026"),
        ("o que mudou de 01/03/26 a 19/11/26?", "01/03/2026 a 19/11/2026"),
        ("o que mudou desde novembro?", "01/11/2026 a 24/12/2026"),
        ("como era antes de março de 2026?", "10/10/2025 a 31/03/2026"),
        ("resuma 2025", None),
        ("o que aconteceu em 2025?", "01/01/2025 a 31/12/2025"),
        ("quando entrou o marco do projeto?", None),
        ("o que houve em 31/02?", None),
        ("por que a página travava?", None),
    ],
)
def test_periodo(pergunta, esperado):
    periodo = ler_periodo(pergunta, DIAS)
    assert (str(periodo) if periodo else None) == esperado


def test_so_aceita_nomes_escritos_na_pergunta():
    assert nomes_da_pergunta(["Docker", "Kubernetes", "docker?"], "quando entrou o Docker?") == ["Docker", "docker"]


def fato(api, nome):
    from app.banco import pool
    from app.servicos.fatos import procurar_nome
    from app.servicos.panorama import dia

    with pool.connection() as conexao:
        return procurar_nome(conexao, 1, nome, None, dia)


def test_entrada_saida_e_mencao_solta(api, github):
    github.escrever("notas.md", "sem redis por enquanto\n" + "x\n" * 5)
    github.commit("Começa", "2026-01-01")
    github.escrever("fila.py", "import redis\n" + "redis.get()\n" * 30)
    github.commit("Cria a fila", "2026-02-01")
    (github.pasta / "fila.py").unlink()
    github.escrever("notas.md", "x\n" * 5)
    github.commit("Simplifica", "2026-03-01")
    api.post("/repositorios", json={"url": "https://github.com/ana/projeto"})

    redis = fato(api, "Redis")

    assert redis.existe and len(redis.commits) == 2
    assert "entrou no código em 01/02/2026" in redis.texto
    assert "só uma menção solta em 01/01/2026" in redis.texto
    assert "maior retirada em 01/03/2026" in redis.texto and "não está mais no código" in redis.texto
    assert not fato(api, "redi").existe  # só a palavra inteira conta


def test_dependencia_que_entrou_e_saiu(api, github):
    github.escrever("package.json", '{\n  "dependencies": {\n    "three": "^0.1",\n    "react-dom": "^19"\n  }\n}\n')
    github.commit("Começa", "2026-01-01")
    github.escrever("package.json", '{\n  "dependencies": {\n    "react-dom": "^19"\n  }\n}\n')
    github.escrever("notas.md", 'antes usava "three" aqui\n')
    github.commit("Tira a cena", "2026-02-01")
    api.post("/repositorios", json={"url": "https://github.com/ana/projeto"})

    assert "deixou de ser dependência em 01/02/2026" in fato(api, "three.js").texto
    assert "continua como dependência hoje" in fato(api, "react-dom").texto
