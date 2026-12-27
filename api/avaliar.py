"""Mede a qualidade das respostas com perguntas de resposta conhecida.

Precisa da API ligada, com os repositórios de avaliacao/perguntas.json importados.

Uso:  python avaliar.py                     as 10 perguntas de "por quê" usadas nos ajustes
      python avaliar.py reservadas          as de "por quê" que ficam de fora dos ajustes
      python avaliar.py gerais              os outros tipos: quando, quantos, quem, como funciona
      python avaliar.py gerais_reservadas   as gerais que ficam de fora dos ajustes

Uma resposta só conta como certa se citar o commit esperado, tiver a situação esperada e
trouxer o motivo certo no texto. As reservadas existem para mostrar se uma melhora vale para
perguntas novas: quem ajusta o sistema olhando para elas perde essa informação.
"""

import json
import re
import sys
import time
from pathlib import Path

import httpx

from app.config import config

PERGUNTAS = Path(__file__).resolve().parents[1] / "avaliacao" / "perguntas.json"


def main() -> int:
    grupo = sys.argv[1] if len(sys.argv) > 1 else "ajuste"
    dados = json.loads(PERGUNTAS.read_text(encoding="utf-8"))
    if not isinstance(dados.get(grupo), list):
        print(__doc__)
        return 2

    cabecalho = {"X-API-Key": config.chave_api}
    with httpx.Client(
        base_url="http://127.0.0.1:8000", headers=cabecalho, timeout=600, trust_env=False
    ) as api:
        try:
            repositorios = api.get("/repositorios").raise_for_status().json()
        except httpx.HTTPError:
            print("A API não respondeu. Abra o iniciar.bat primeiro.")
            return 1
        prontos = {f"{r['dono']}/{r['nome']}": r for r in repositorios if r["status"] == "pronto"}
        for nome in {p.get("repositorio", dados["repositorio"]) for p in dados[grupo]}:
            if nome not in prontos:
                print(f"Importe https://github.com/{nome} antes de avaliar.")
                return 1
            if prontos[nome]["trechos_lidos"] < prontos[nome]["trechos_total"]:
                print(f"A leitura de {nome} ainda não terminou. Espere e rode de novo.")
                return 1

        acertos = inventados = 0
        for pergunta in dados[grupo]:
            inicio = time.monotonic()
            repositorio = prontos[pergunta.get("repositorio", dados["repositorio"])]
            resposta = api.post(
                f"/repositorios/{repositorio['id']}/perguntas",
                json={
                    "texto": pergunta["texto"],
                    "arquivo": pergunta.get("arquivo"),
                    "conversa": pergunta.get("conversa", []),
                },
            )
            if resposta.is_error:
                print(f"{pergunta['id']:>3}  ERRO   {resposta.json().get('detail')}")
                continue
            problemas = conferir(pergunta, resposta.json())
            acertos += not problemas
            inventados += "motivo inventado" in problemas
            marca = "certo" if not problemas else "ERRADO"
            segundos = time.monotonic() - inicio
            print(f"{pergunta['id']:>3}  {marca:<6} {segundos:>4.0f} s  {pergunta['texto']}")
            if problemas:
                print(f"     {', '.join(problemas)}: {resposta.json()['resposta']}")

    print(f"\n{acertos} de {len(dados[grupo])} certas, {inventados} com motivo inventado")
    return 0


def conferir(pergunta: dict, resposta: dict) -> list[str]:
    problemas = []
    citados = {e["hash"][:7] for e in resposta["evidencias"]}
    if pergunta["commits"] and not citados & set(pergunta["commits"]):
        problemas.append("commit errado")
    if resposta["situacao"] not in pergunta["situacoes"]:
        inventou = resposta["situacao"] == "registrado"
        problemas.append("motivo inventado" if inventou else f"situação {resposta['situacao']}")
    elif not re.search(pergunta["resposta_contem"], resposta["resposta"], re.IGNORECASE):
        problemas.append("resposta incompleta")
    elif "resposta_proibe" in pergunta and re.search(
        pergunta["resposta_proibe"], resposta["resposta"], re.IGNORECASE
    ):
        problemas.append("resposta errada")
    return problemas


if __name__ == "__main__":
    sys.exit(main())
