import pytest

from app.modelos import separar_endereco


@pytest.mark.parametrize(
    ("url", "esperado"),
    [
        ("https://github.com/dono/nome", ("dono", "nome")),
        ("https://github.com/dono/nome/", ("dono", "nome")),
        ("https://github.com/dono/nome.git", ("dono", "nome")),
        ("https://github.com/dono/site.js", ("dono", "site.js")),
    ],
)
def test_aceita_enderecos_do_github(url, esperado):
    assert separar_endereco(url) == esperado


@pytest.mark.parametrize(
    "url",
    [
        "https://gitlab.com/dono/nome",
        "http://github.com/dono/nome",
        "https://github.com.site.com/dono/nome",
        "https://usuario@github.com/dono/nome",
        "https://github.com/dono/..",
        "https://github.com/dono/nome;ls",
        "https://github.com/dono/nome\n",
        "--upload-pack=algo",
    ],
)
def test_recusa_outros_enderecos(url):
    with pytest.raises(ValueError):
        separar_endereco(url)
