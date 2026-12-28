"""Grava o que o site de portfólio mostra: o histórico e as respostas da IA.

O site publicado não tem API, banco nem IA. Ele só lê os arquivos que este programa escreve em
vitrine/dados, com os mesmos endereços da API. As perguntas estão em vitrine/perguntas.json.

Precisa da API ligada. Importa os repositórios que faltarem e espera a leitura terminar.

Uso:  python gravar.py                   grava tudo
      python gravar.py --so-historico    não chama a IA e mantém as respostas já gravadas
"""

import json
import shutil
import sys
import time
from datetime import date
from pathlib import Path
from typing import Any

import httpx

from app.config import config

VITRINE = Path(__file__).resolve().parents[1] / "vitrine"
ESPERA_MAXIMA = 3600  # segundos para importar e ler um repositório


class Falha(Exception):
    pass


def main() -> int:
    so_historico = "--so-historico" in sys.argv[1:]
    lista = json.loads((VITRINE / "perguntas.json").read_text(encoding="utf-8"))
    destino = VITRINE / "dados"
    # Grava ao lado e troca no fim: se algo falhar no meio, o que já estava pronto continua lá.
    novo = VITRINE / "dados-novo"
    shutil.rmtree(novo, ignore_errors=True)
    try:
        with httpx.Client(
            base_url="http://127.0.0.1:8000",
            headers={"X-API-Key": config.chave_api},
            timeout=600,
            trust_env=False,
        ) as api:
            gravar(api, lista, novo, destino if so_historico else None)
    except httpx.TransportError:
        print("A API não respondeu. Abra o iniciar.bat primeiro.")
        return 1
    except (Falha, httpx.HTTPStatusError) as erro:
        print(f"Parou: {erro}\nNada foi alterado.")
        return 1
    finally:
        if sys.exc_info()[0]:
            shutil.rmtree(novo, ignore_errors=True)
    shutil.rmtree(destino, ignore_errors=True)
    novo.rename(destino)
    print(f"\nPronto: {destino}")
    return 0


def gravar(api: httpx.Client, lista: list[dict], destino: Path, anteriores: Path | None) -> None:
    """Se "anteriores" vier, copia as respostas de lá em vez de perguntar à IA."""
    repositorios = []
    for numero, item in enumerate(lista, 1):
        nome = item["repositorio"]
        print(f"\n{nome}")
        repositorio = preparar(api, nome, esperar_leitura=anteriores is None)
        origem = f"/repositorios/{repositorio['id']}"
        pasta = destino / "repositorios" / str(numero)

        commits = pedir(api, f"{origem}/commits")
        escrever(pasta / "commits.json", commits)
        escrever(pasta / "arquivos.json", pedir(api, f"{origem}/arquivos"))
        for commit in commits:
            escrever(
                pasta / "commits" / f"{commit['hash']}.json",
                pedir(api, f"{origem}/commits/{commit['hash']}"),
            )
        print(f"  {len(commits)} commits")

        if anteriores is None:
            respostas = [
                perguntar(api, origem, texto, posicao)
                for posicao, texto in enumerate(item["perguntas"], 1)
            ]
            gravadas = {"gravado_em": date.today().isoformat(), "respostas": respostas}
        else:
            antigas = anteriores / "repositorios" / str(numero) / "perguntas.json"
            gravadas = (
                json.loads(antigas.read_text(encoding="utf-8"))
                if antigas.exists()
                else {"gravado_em": None, "respostas": []}
            )
        escrever(pasta / "perguntas.json", gravadas)

        # O número do repositório no site não depende do que há no banco de quem gravou.
        resumo = repositorio | {"id": numero, "erro": None}
        resumo["trechos_lidos"] = resumo["trechos_total"]
        repositorios.append(resumo)
    escrever(destino / "repositorios.json", repositorios)


def preparar(api: httpx.Client, nome: str, esperar_leitura: bool) -> dict[str, Any]:
    """Importa se faltar e espera ficar pronto."""
    achado = next(
        (r for r in pedir(api, "/repositorios") if f"{r['dono']}/{r['nome']}".lower() == nome.lower()),
        None,
    )
    if achado is None or achado["status"] == "erro":
        print("  importando")
        resposta = api.post("/repositorios", json={"url": f"https://github.com/{nome}"})
        achado = resposta.raise_for_status().json()

    fim = time.monotonic() + ESPERA_MAXIMA
    avisou = False
    while True:
        atual = pedir(api, f"/repositorios/{achado['id']}")
        if atual["status"] == "erro":
            raise Falha(f"a importação de {nome} falhou: {atual['erro']}")
        lido = atual["trechos_lidos"] >= atual["trechos_total"]
        if atual["status"] == "pronto" and (lido or not esperar_leitura):
            return atual
        if time.monotonic() > fim:
            raise Falha(f"{nome} demorou demais para ficar pronto")
        if atual["status"] == "pronto" and not avisou:
            print("  a IA está lendo o código, espere")
            avisou = True
        time.sleep(2)


def perguntar(api: httpx.Client, origem: str, texto: str, numero: int) -> dict[str, Any]:
    resposta = api.post(f"{origem}/perguntas", json={"texto": texto})
    if resposta.is_error:
        raise Falha(f'"{texto}" não foi respondida: {resposta.json().get("detail")}')
    dados = resposta.json()
    print(f"  {dados['situacao']:<15} {texto}\n{'':<18}{dados['resposta']}")
    return dados | {"id": numero}


def pedir(api: httpx.Client, caminho: str) -> Any:
    return api.get(caminho).raise_for_status().json()


def escrever(arquivo: Path, dados: Any) -> None:
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    texto = json.dumps(dados, ensure_ascii=False, separators=(",", ":"))
    arquivo.write_text(texto + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    sys.exit(main())
