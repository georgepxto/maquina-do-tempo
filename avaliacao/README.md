# Avaliação

Mede se o sistema acha o commit certo, traz o motivo certo e admite quando não o encontra. As perguntas são sobre três repositórios: [wireless-battery-rust](https://github.com/georgepxto/wireless-battery-rust), [Portfolio](https://github.com/georgepxto/Portfolio) e [zapflow](https://github.com/matheusmongarde/zapflow). O gabarito foi conferido nos commits e diffs de 27/12/2026. Contagens, como o total de commits, mudam se eles forem importados depois.

Para rodar, com a API ligada e o ambiente virtual ativo, dentro de `api/`:

```
python avaliar.py
python avaliar.py reservadas
python avaliar.py gerais
python avaliar.py gerais_reservadas
```

Uma resposta só é certa se citar o commit esperado, tiver a situação esperada **e** trouxer o motivo correto no texto.

## Resultados (27/12/2026, `qwen3:8b` e `bge-m3`)

### Por quê

| Versão | Certas (de 10) | Motivos inventados (de 3) |
|---|---|---|
| Só busca por sentido, uma chamada à LLM | 5 | 3 |
| Busca híbrida, duas chamadas | 5 | 1 |
| Trechos de 800 caracteres, comparação só de palavras | 6 | 1 |
| Segunda chamada lê o trecho inteiro, razão conferida no código | 8 | 0 |
| A LLM escolhe uma frase numerada, e a mensagem inteira do commit vai junto | **10** | **0** |

A pergunta 7 ficou mais rígida na última versão: antes, uma resposta sobre outro assunto passava por conter "API".

**Reservadas:** 3 de 6 na primeira vez e 5 de 6 na versão atual. Como já foram vistas, deixaram de medir pergunta nova.

### Gerais

Quando, quantos, quem, qual arquivo, período, versão, premissa falsa, "como funciona" e continuação de conversa.

| Grupo | Antes dos fatos calculados | Depois |
|---|---|---|
| Ajuste, 18 perguntas novas | 13 | **18** |
| Ajuste, 10 anteriores | 10 | **10** |
| Reservadas, primeira rodada | não medido | **10 de 12** |
| Reservadas, segunda rodada, com 8 inéditas | não medido | **7 de 8** |

As três falhas das reservadas foram corrigidas depois, então repetir esses grupos hoje dá um número maior do que o sistema teria com perguntas novas. O número honesto é o da tabela: 17 de 20.

O que mudou foi tirar da LLM o que o código calcula melhor: o período escrito na pergunta, a primeira e a última vez que um nome aparece, quando uma biblioteca virou ou deixou de ser dependência, os arquivos que mais mudam e os intervalos sem commit.

## Posição do trecho que contém a resposta

Menor é melhor. Trechos de 800 caracteres.

| Pergunta | Só sentido | Híbrida |
|---|---|---|
| 1 | 2 | 2 |
| 2 | 6 | 3 |
| 3 | 1 | 1 |
| 4 | 7 | 3 |
| 5 | 1 | 1 |
| 6 | fora das 20 | 12 |
| 7 | 1 | 2 |
| 8 | 1 | 1 |
| 9 | 2 | 4 |
| 10 | 2 | 2 |

## O que ainda falha

- **Cauteloso demais.** O código exige uma palavra como "porque", "para não" ou "no lugar de". Um motivo escrito de outro jeito é citado, mas a resposta diz que não achou o motivo.
- **Resposta parcial.** Na reservada "a", a frase escolhida é verdadeira, mas não é a razão principal.
- **Pergunta genérica sobre um arquivo.** Cita commits certos, com um resumo vago.
- **Commit de enfeite.** Em perguntas de contagem, às vezes cita um commit que não tem a ver com a conta.
- **Texto.** O `qwen3:8b` às vezes escreve um português estranho, como "redesignação".

São poucas perguntas, escritas por quem fez o sistema, sobre três repositórios. Os números servem para comparar versões, não para prometer uma taxa de acerto.
