# Avaliação

Mede se o sistema acha o commit certo, traz o motivo certo e admite quando não o encontra. As perguntas são sobre o [wireless-battery-rust](https://github.com/georgepxto/wireless-battery-rust), e o gabarito foi conferido nos commits e diffs.

Para rodar, com a API ligada e o ambiente virtual ativo, dentro de `api/`:

```
python avaliar.py
python avaliar.py reservadas
```

Uma resposta só é certa se citar o commit esperado, tiver a situação esperada **e** trouxer o motivo correto no texto.

## Resultados (27/12/2026, `qwen3:8b` e `bge-m3`)

Estes números são de antes das perguntas gerais (commit `51158a7`). A versão atual ainda não foi medida com este conjunto.

| Versão | Certas (de 10) | Motivos inventados (de 3) |
|---|---|---|
| Só busca por sentido, uma chamada à LLM | 5 | 3 |
| Busca híbrida, duas chamadas | 5 | 1 |
| Trechos de 800 caracteres, comparação só de palavras | 6 | 1 |
| Segunda chamada lê o trecho inteiro, razão conferida no código | **8** | **0** |

**Perguntas reservadas**, usadas uma vez só, depois dos ajustes: **3 de 6**, sem motivo inventado. O commit certo foi citado nas 5 que tinham um. A diferença para as 8 de 10 mostra que parte da melhora veio de ajustar o sistema às perguntas conhecidas.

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

- **Cauteloso demais.** O código exige uma palavra como "porque" ou "para não". Um motivo escrito de outro jeito, como "acorda o rádio do aparelho: só é lido a cada 3 min", é citado, mas a resposta diz que não achou o motivo.
- **Perguntas que não são "por quê".** "Quando o app passou a ler o DualSense?" cita o commit certo e não diz a data.
- **Pergunta genérica sobre um arquivo.** Cita commits certos, com um resumo vago.
- **Enfeite.** Com o motivo certo em mãos, a LLM às vezes acrescenta uma consequência que não está no histórico.

São poucas perguntas, escritas por quem fez o sistema, sobre um repositório só. Os números servem para comparar versões, não para prometer uma taxa de acerto.
