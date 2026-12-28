"""O gravador do site de portfólio, com uma API de mentira."""

import json

import httpx
import pytest

import gravar

LISTA = [{"repositorio": "Dono/Projeto", "perguntas": ["Por que mudou?", "Quando entrou?"]}]
REPOSITORIO = {
    "id": 7, "dono": "dono", "nome": "projeto", "status": "pronto", "erro": "Ollama fora do ar",
    "trechos_total": 5, "trechos_lidos": 5,
}  # fmt: skip


def api_de_mentira(falhar_na: str = "", pedidos: list | None = None) -> httpx.Client:
    def responder(pedido: httpx.Request) -> httpx.Response:
        caminho = pedido.url.path
        if pedidos is not None:
            pedidos.append((pedido.method, caminho))
        if pedido.method == "POST":
            texto = json.loads(pedido.content)["texto"]
            if texto == falhar_na:
                return httpx.Response(503, json={"detail": "A IA está fora do ar"})
            return httpx.Response(
                200, json={"id": 90, "texto": texto, "resposta": "ok", "situacao": "pista"}
            )
        dados = {
            "/repositorios": [REPOSITORIO],
            "/repositorios/7": REPOSITORIO,
            "/repositorios/7/commits": [{"hash": "abc"}],
            "/repositorios/7/arquivos": [],
            "/repositorios/7/commits/abc": {"hash": "abc", "corpo": "ação"},
        }
        return httpx.Response(200, json=dados[caminho])

    return httpx.Client(base_url="http://api", transport=httpx.MockTransport(responder))


def ler(arquivo):
    return json.loads(arquivo.read_text(encoding="utf-8"))


def test_grava_com_os_enderecos_da_api_e_numeros_fixos(tmp_path):
    gravar.gravar(api_de_mentira(), LISTA, tmp_path, None)

    [repositorio] = ler(tmp_path / "repositorios.json")
    assert (repositorio["id"], repositorio["erro"]) == (1, None)
    assert ler(tmp_path / "repositorios/1/commits/abc.json")["corpo"] == "ação"
    gravadas = ler(tmp_path / "repositorios/1/perguntas.json")
    assert [(r["id"], r["texto"]) for r in gravadas["respostas"]] == [
        (1, "Por que mudou?"),
        (2, "Quando entrou?"),
    ]
    assert gravadas["gravado_em"]


def test_so_o_historico_mantem_as_respostas_e_nao_chama_a_ia(tmp_path):
    gravar.gravar(api_de_mentira(), LISTA, tmp_path / "antes", None)
    pedidos = []
    gravar.gravar(api_de_mentira(pedidos=pedidos), LISTA, tmp_path / "depois", tmp_path / "antes")

    assert all(metodo == "GET" for metodo, _ in pedidos)
    arquivo = "repositorios/1/perguntas.json"
    assert ler(tmp_path / "depois" / arquivo) == ler(tmp_path / "antes" / arquivo)


def test_pergunta_sem_resposta_interrompe(tmp_path):
    with pytest.raises(gravar.Falha, match="fora do ar"):
        gravar.gravar(api_de_mentira(falhar_na="Quando entrou?"), LISTA, tmp_path, None)
