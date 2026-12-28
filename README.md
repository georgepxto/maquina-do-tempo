# Máquina do Tempo do Código

[![CI](https://github.com/georgepxto/maquina-do-tempo/actions/workflows/ci.yml/badge.svg)](https://github.com/georgepxto/maquina-do-tempo/actions/workflows/ci.yml)

Importa o histórico de um repositório público do GitHub e responde, em português, **quando, como e por que o código mudou**. Cada resposta mostra os commits que a sustentam. Quando o motivo não está escrito em lugar nenhum, ela diz isso em vez de inventar.

![Navegação pelo histórico do repositório: a lista de projetos, o tronco com um anel por commit e um commit aberto](docs/imagens/navegacao.gif)

Cada repositório é um tronco de árvore, e cada commit é um anel: o centro é o primeiro, e a borda é o mais recente. Anel grosso é commit grande, e faixa escura é tempo parado.

## O problema

O código mostra como algo funciona hoje, mas raramente explica por que ficou assim. Essa resposta costuma estar no Git, espalhada em centenas de mensagens e diffs.

Uma IA lê tudo isso rápido, mas tem um defeito sério: quando não acha o motivo, ela inventa um que parece verdade. Na primeira avaliação deste projeto isso aconteceu nas três perguntas cujo motivo não estava no histórico. Boa parte do trabalho foi resolver esse ponto.

## O que dá para fazer

- **Perguntar em português** e continuar a conversa, com filtro por arquivo ou até uma data.
- **Conferir a prova:** cada citação leva ao commit, com o trecho marcado na mensagem ou no diff.
- **Percorrer os commits** pelo tronco ou por uma lista com busca.
- **Ver onde cada arquivo mudou**, mesmo que ele tenha sido renomeado.
- **Comparar duas datas** e ver o que entrou, o que saiu e os arquivos que mais mudaram.

| Um commit | Arquivos | Duas datas |
|---|---|---|
| ![Um commit aberto, com a mensagem e o diff](docs/imagens/commit.webp) | ![Uma faixa por arquivo, marcando os commits em que ele mudou](docs/imagens/arquivos.webp) | ![O mesmo projeto em duas datas, lado a lado](docs/imagens/comparar.webp) |

A tela funciona no celular, pelo teclado e sem animações para quem pede menos movimento no sistema.

## Como funciona

```mermaid
flowchart LR
    U[Navegador] --> W[React]
    W --> A[FastAPI]
    A --> G[Git: clone do repositório]
    A --> D[(Postgres + pgvector)]
    A --> E[Ollama: embeddings]
    A --> L[LLM: Ollama ou serviço externo]
```

**Importar.** A API clona o repositório, lê os commits e os diffs e grava tudo no Postgres. A tela já abre nesse momento. Depois, em segundo plano, cada mensagem e cada diff é dividido em trechos, e cada trecho vira um embedding: uma lista de números que representa o sentido do texto.

**Responder.** O caminho de uma pergunta de "por quê":

```mermaid
flowchart TD
    P[Pergunta] --> T[A LLM entende o tipo e escreve as buscas]
    T --> B[O banco busca por sentido e por palavra exata]
    B --> F[O código separa e numera as frases que parecem dar um motivo]
    F --> E[A LLM escolhe o número de uma frase]
    E -->|Escolheu| R[Motivo registrado, com a frase como prova]
    E -->|Nenhuma serve| S[Só conta o que mudou e diz que não achou o motivo]
```

A LLM não escreve a citação, só aponta para uma frase que já existe. Por isso, uma citação inventada é impossível. O que ainda pode acontecer é ela escolher uma frase verdadeira que não é o motivo principal, e é isso que a avaliação mede.

Datas, contagens, períodos e a primeira vez que um nome aparece são calculados pelo código, porque a LLM erra conta.

## Resultados

Avaliação com `qwen3:8b` e `bge-m3`, sobre três repositórios. Uma resposta só conta como certa se citar o commit esperado, tiver a situação esperada **e** trouxer o motivo correto.

| Versão, nas perguntas de "por quê" | Certas (de 10) | Motivos inventados (de 3) |
|---|---|---|
| Só busca por sentido, uma chamada à LLM | 5 | 3 |
| Busca híbrida, duas chamadas | 5 | 1 |
| Trechos menores, comparação só de palavras | 6 | 1 |
| A LLM lê o trecho inteiro, e o código confere a razão | 8 | 0 |
| A LLM escolhe uma frase numerada | **10** | **0** |

Essas 10 perguntas guiaram os ajustes, então o número delas é otimista. Nas que ficaram separadas, contando só a primeira tentativa:

- **Outros tipos de pergunta** (quando, quantos, quem, como funciona): 17 de 20.
- **"Por quê":** 3 de 6. Foi numa versão anterior, e o grupo não foi refeito com perguntas novas desde então.

São poucas perguntas, escritas por quem fez o sistema. Servem para comparar versões, não para prometer uma taxa de acerto. O detalhe, com o que ainda falha, está em [avaliacao/README.md](avaliacao/README.md).

## Decisões técnicas

| Decisão | Motivo |
|---|---|
| Ler com o próprio Git, e não pela API do GitHub | Sem limite de requisições e com o diff completo |
| Busca híbrida, somando a posição nas duas listas (RRF) | O sentido acha "menos consumo" quando se pergunta por "economizar"; a palavra acha nomes exatos, como `hidapi` |
| RAG sem LangChain | Cada etapa fica visível e pode ser medida e trocada |
| SQL direto, sem ORM | A busca é uma consulta só, e escrita em SQL ela fica clara |
| pgvector sem índice vetorial | Com poucos milhares de trechos, comparar com todos é rápido e não perde resultado |
| Embedding da pergunta no processador | Os dois modelos não cabem juntos em 8 GB de placa de vídeo, e recarregar a LLM levava de 5 a 9 segundos por pergunta |
| Fila de leitura na própria tabela | Se a API reiniciar ou a IA cair, a leitura continua de onde parou |
| Um canvas só, com os troncos guardados como imagem | As animações só movem imagens prontas, sem redesenhar os anéis a cada quadro |

## Tecnologias

- **API:** Python, FastAPI, Pydantic e psycopg
- **Banco:** PostgreSQL com pgvector
- **IA:** Ollama com `bge-m3` (embeddings) e `qwen3:8b` (LLM), ou qualquer LLM no formato da OpenAI
- **Tela:** React, TypeScript, Vite, React Query e Canvas 2D
- **Infraestrutura:** Docker Compose, Caddy e GitHub Actions

## Rodar no Windows

É preciso ter:

- [Docker Desktop](https://www.docker.com/products/docker-desktop/), aberto, com Docker 25 ou mais novo
- [Git](https://git-scm.com/downloads)
- [Python](https://www.python.org/downloads/) 3.10 ou mais novo
- [Node.js](https://nodejs.org) 22 ou mais novo
- Placa de vídeo NVIDIA. O projeto foi feito em uma RTX 4060 de 8 GB
- Cerca de 20 GB livres no disco

```powershell
git clone https://github.com/georgepxto/maquina-do-tempo.git
cd maquina-do-tempo
.\iniciar.bat
```

O `iniciar.bat` cria o `.env`, sobe o banco e a IA, instala as dependências e abre a tela em `http://127.0.0.1:5173`. A primeira vez demora, porque os dois modelos somam mais de 6 GB. Depois, cole o endereço de um repositório público no campo **Importar**.

O limite é de 500 commits e 200 MB por repositório.

**Sem placa de vídeo,** use uma LLM externa. O [guia de publicação](docs/publicar.md) mostra a configuração, feita para uma VPS com Linux.

## Testes

| O que testa | Como rodar |
|---|---|
| API | `testar.bat`, depois de abrir o `iniciar.bat` uma vez |
| Tela | `npm test`, dentro de `web` |
| Respostas da IA | `python avaliar.py`, dentro de `api`. Veja o [passo a passo](avaliacao/README.md) |

São mais de 150 testes, com um banco separado e a IA simulada. A qualidade das respostas é medida à parte, com a IA de verdade, porque ela varia. A cada push, o GitHub Actions roda os testes em duas versões do Python, constrói a tela e sobe os containers.

## Segurança

- Importar, apagar e buscar exigem uma chave, que nunca vai para o navegador.
- Perguntar é livre, com limite por visitante e por dia. O IP não é gravado.
- Só são aceitos endereços `https://github.com/dono/nome`, e o clone tem limite de tempo e de tamanho.
- O histórico importado é tratado como dado: a LLM não executa nada nem tem acesso a ferramentas.

## Situação

O projeto completo, com a IA, roda no computador. A configuração para um servidor está pronta, e os containers são testados no GitHub Actions.

Para o portfólio há uma [versão separada](docs/portfolio.md), sem IA: três repositórios e respostas que a IA deu antes, gravadas.

Fora desta versão: repositórios privados, issues, pull requests e repositórios com mais de 500 commits.

## Pastas

```text
api/          API, serviços e testes
web/          tela
db/           tabelas e migrações
avaliacao/    perguntas com resposta conhecida e resultados
vitrine/      dados do site de portfólio, com respostas gravadas
docs/         planejamento e guias de publicação
```
