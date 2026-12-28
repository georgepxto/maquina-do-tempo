"""Cada teste cria um repositório pequeno e lê de volta. Nada usa a internet."""

import os
import time

import pytest

from app.servicos import git
from app.servicos.git import ErroGit, _clonar_endereco, gerado_por_ferramenta, ler_branch, ler_commits


def test_le_dados_e_ordem_dos_commits(repo):
    repo.escrever("a.txt", "um\ndois\n")
    repo.commit("Primeiro commit\n\nMotivo: começar o projeto.\n\nSegundo parágrafo.")
    repo.escrever("a.txt", "um\ntrês\nquatro\n")
    repo.commit("Segundo commit")

    primeiro, segundo = ler_commits(repo.pasta)

    assert ler_branch(repo.pasta) == "main"
    assert primeiro.titulo == "Primeiro commit"
    assert primeiro.corpo == "Motivo: começar o projeto.\n\nSegundo parágrafo."
    assert primeiro.autor == "Ana Júlia"
    assert primeiro.data.isoformat() == "2026-01-02T03:04:05-03:00"
    assert segundo.titulo == "Segundo commit"
    assert segundo.corpo == ""

    mudanca = segundo.mudancas[0]
    assert (mudanca.tipo, mudanca.adicionadas, mudanca.removidas) == ("modificado", 2, 1)
    assert "-dois" in mudanca.diff and "+três" in mudanca.diff
    assert [primeiro.total_linhas, segundo.total_linhas] == [2, 3]


def test_arquivo_renomeado_guarda_o_caminho_antigo(repo):
    repo.escrever("antigo.txt", "linha\n" * 20)
    repo.escrever("outro.txt", "x\n")
    repo.commit("Cria")
    repo.git("mv", "antigo.txt", "novo.txt")
    repo.escrever("outro.txt", "y\n")
    repo.commit("Renomeia")

    novo, outro = ler_commits(repo.pasta)[1].mudancas

    assert (novo.caminho, novo.caminho_antigo, novo.tipo) == ("novo.txt", "antigo.txt", "renomeado")
    assert (outro.caminho, outro.adicionadas, outro.removidas) == ("outro.txt", 1, 1)
    assert "+y" in outro.diff


def test_arquivo_removido(repo):
    repo.escrever("a.txt", "um\n")
    repo.commit("Cria")
    (repo.pasta / "a.txt").unlink()
    repo.commit("Remove")

    commit = ler_commits(repo.pasta)[1]

    assert (commit.mudancas[0].tipo, commit.mudancas[0].removidas) == ("removido", 1)
    assert commit.total_linhas == 0


def test_binario_fica_sem_diff_e_nao_desalinha_os_outros(repo):
    repo.escrever("a.bin", b"\x00\x01\x02")
    repo.escrever("b.txt", "texto\n")
    repo.commit("Arquivos")

    binario, texto = ler_commits(repo.pasta)[0].mudancas

    assert (binario.caminho, binario.diff, binario.adicionadas) == ("a.bin", None, 0)
    assert texto.caminho == "b.txt" and "+texto" in texto.diff


def test_nomes_com_espaco_e_acento(repo):
    repo.escrever("pasta com espaço/ação.txt", "x\n")
    repo.commit("Nomes")

    assert ler_commits(repo.pasta)[0].mudancas[0].caminho == "pasta com espaço/ação.txt"


def test_conteudo_parecido_com_cabecalho_de_diff(repo):
    repo.escrever("a.txt", "diff --git a/x b/x\nBinary files a and b differ\n")
    repo.escrever("b.txt", "fim\n")
    repo.commit("Pegadinha")

    a, b = ler_commits(repo.pasta)[0].mudancas

    assert "+diff --git a/x b/x" in a.diff and "+fim" not in a.diff
    assert "+fim" in b.diff


def test_merge_entra_so_com_a_mensagem(repo):
    repo.escrever("a.txt", "a\n")
    repo.commit("Base")
    repo.git("checkout", "-q", "-b", "outro")
    repo.escrever("b.txt", "b\n")
    repo.commit("No outro branch")
    repo.git("checkout", "-q", "main")
    repo.escrever("c.txt", "c\n")
    repo.commit("No main")
    repo.git("merge", "-q", "--no-ff", "-m", "Junta os dois", "outro")

    commits = ler_commits(repo.pasta)

    assert len(commits) == 4
    assert commits[-1].merge and commits[-1].mudancas == []
    assert commits[-1].total_linhas == 3


def test_commit_vazio(repo):
    repo.commit("Sem arquivos")

    assert ler_commits(repo.pasta)[0].mudancas == []


def test_lock_nao_entra_no_total_de_linhas(repo):
    repo.escrever("Cargo.lock", "x\n" * 100)
    repo.escrever("main.rs", "fn main() {}\n")
    repo.commit("Projeto")

    assert ler_commits(repo.pasta)[0].total_linhas == 1
    assert gerado_por_ferramenta("web/package-lock.json")
    assert gerado_por_ferramenta("dist/app.min.js")
    assert not gerado_por_ferramenta("src/block.rs")


def test_diff_grande_e_cortado(repo, monkeypatch):
    monkeypatch.setattr(git, "LIMITE_DIFF", 50)
    repo.escrever("a.txt", "linha\n" * 100)
    repo.commit("Grande")

    assert ler_commits(repo.pasta)[0].mudancas[0].diff.endswith("[diff cortado por ser grande demais]\n")


def test_repositorio_sem_commits(repo):
    with pytest.raises(ErroGit, match="não tem commits"):
        ler_commits(repo.pasta)


def test_limite_de_commits(repo, monkeypatch):
    monkeypatch.setattr(git, "LIMITE_COMMITS", 1)
    repo.commit("Um")
    repo.commit("Dois")

    with pytest.raises(ErroGit, match="limite de 1 commits"):
        ler_commits(repo.pasta)


def test_clona_e_apaga_a_pasta_temporaria(repo):
    repo.commit("Um")

    with _clonar_endereco(repo.pasta.as_uri()) as pasta:
        assert len(ler_commits(pasta)) == 1
    assert not pasta.exists()


def test_clone_para_logo_depois_do_limite(repo, monkeypatch):
    monkeypatch.setattr(git, "LIMITE_COMMITS", 2)
    for numero in range(6):
        repo.commit(str(numero))

    with _clonar_endereco(repo.pasta.as_uri()) as pasta:
        assert git._git("-C", str(pasta), "rev-list", "--count", "HEAD", tempo=5).strip() == "3"
        with pytest.raises(ErroGit, match="limite de 2 commits"):
            ler_commits(pasta)


def test_historico_no_limite_vem_inteiro(repo, monkeypatch):
    monkeypatch.setattr(git, "LIMITE_COMMITS", 3)
    for numero in range(3):
        repo.escrever(f"{numero}.txt", "a\n")
        repo.commit(str(numero))

    with _clonar_endereco(repo.pasta.as_uri()) as pasta:
        commits = ler_commits(pasta)
    assert [c.titulo for c in commits] == ["0", "1", "2"]
    assert [m.caminho for m in commits[0].mudancas] == ["0.txt"]


def test_download_grande_demais_para_no_meio(tmp_path, monkeypatch):
    monkeypatch.setattr(git, "LIMITE_BYTES", 10)
    monkeypatch.setattr(git, "INTERVALO_DA_VIGIA", 0.05)
    (tmp_path / "baixado").write_bytes(b"x" * 100)

    inicio = time.monotonic()
    with pytest.raises(ErroGit, match="acima de"):
        # Um comando que não termina sozinho faz o papel de um clone demorado.
        git._git("-c", "alias.dormir=!sleep 10", "dormir", tempo=20, vigiada=tmp_path)
    assert time.monotonic() - inicio < 8


def test_apaga_so_as_sobras_antigas(tmp_path, monkeypatch):
    monkeypatch.setattr(git, "gettempdir", lambda: str(tmp_path))
    for nome in ("maquina-velha", "maquina-nova", "outra-velha"):
        (tmp_path / nome).mkdir()
    for nome in ("maquina-velha", "outra-velha"):
        os.utime(tmp_path / nome, (0, 0))

    git.apagar_sobras()

    assert sorted(p.name for p in tmp_path.iterdir()) == ["maquina-nova", "outra-velha"]


def test_clone_que_falha_vira_erro_git(tmp_path):
    with pytest.raises(ErroGit):
        with _clonar_endereco((tmp_path / "nao-existe").as_uri()):
            pass
