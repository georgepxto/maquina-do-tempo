# Planejamento: Máquina do Tempo do Código

Projeto de estudo e portfólio, em 15 dias, para aprender FastAPI, RAG, Docker, AWS e n8n com um front-end em React.

## 1. O que o sistema faz

1. Importa o histórico de um repositório público do GitHub.
2. Mostra a evolução em uma linha do tempo interativa.
3. Responde perguntas como "por que o hidapi foi removido?", citando os commits.
4. Diz se o motivo **está registrado**, se há **só uma pista** ou se **não foi encontrado**.
5. Envia um resumo semanal das mudanças pelo Telegram.

O item 4 é o diferencial: o sistema não apresenta suposição como fato.

**Fora da primeira versão:** repositórios privados, issues e pull requests, login de usuários, repositórios com mais de 500 commits.

## 2. Arquitetura

```mermaid
flowchart LR
    U[Navegador] --> F[React]
    F --> API[FastAPI]
    N[n8n] --> API
    N --> T[Telegram]
    API --> G[Git: clone do repositório]
    API --> DB[(Postgres + pgvector)]
    API --> E[Ollama: embeddings]
    API --> L[LLM: Ollama ou API externa]
    API --> A[Importações: pasta local ou S3]
```

| | No seu PC | Na AWS |
|---|---|---|
| Front-end | Vite | Arquivos prontos, servidos pelo Caddy na EC2 |
| API e banco | Containers | Containers na EC2 |
| Embeddings | Ollama com `bge-m3` | Ollama com `bge-m3`, sem placa de vídeo |
| LLM | Ollama com `qwen3:8b` | API externa |
| Dados brutos da importação | Pasta `dados/` | S3 |
| n8n | Container | Continua no PC |

O código é o mesmo nos dois ambientes. O que muda fica no `.env`.

## 3. Fluxos

### Importar um repositório

```mermaid
flowchart TD
    A[POST /repositorios] --> B[Validar o endereço e responder 202]
    B --> C[Em segundo plano: clonar]
    C --> D[Ler commits, arquivos e diffs]
    D --> E[Guardar os dados brutos]
    E --> F[Quebrar em trechos e gerar embeddings]
    F --> G[Marcar como pronto]
    C -->|Falhou| X[Marcar como erro, com o motivo]
```

A importação leva tempo, então a API responde na hora e o front-end consulta o andamento.

- Merges entram só com a mensagem, porque o diff repetiria os commits que eles juntam.
- Ficam de fora dos embeddings: arquivos binários, minificados e de lock (`Cargo.lock`, `package-lock.json`).
- Arquivo renomeado guarda o caminho antigo, para o histórico não se perder.

### Responder uma pergunta

```mermaid
flowchart TD
    P[Pergunta, arquivo e data limite] --> V[Gerar embedding]
    V --> S[Buscar os 8 melhores trechos dentro dos filtros]
    S --> L[LLM responde em JSON, com commits e citações]
    L --> C{O código confere as citações}
    C -->|Existem| R[Mostrar resposta e evidências]
    C -->|Alguma não existe| D[Descartar a citação e rebaixar a situação]
    D --> R
```

**Regras de situação, aplicadas pelo código depois da LLM:**

| Situação | Condição |
|---|---|
| `registrado` | A LLM indicou que o motivo está escrito e pelo menos uma citação foi encontrada, palavra por palavra, no trecho enviado |
| `pista` | Há commits relacionados, mas nenhum texto explica o motivo |
| `nao_encontrado` | Nenhum trecho é parecido o bastante ou nenhuma evidência passou na conferência |

O código garante que a citação existe. Ele **não** garante que ela realmente explica o motivo. Quem mede isso é a avaliação com perguntas conhecidas.

### Busca em duas formas

- **Por sentido (embeddings):** acha "menos consumo" quando a pergunta fala em "economizar memória".
- **Por palavra (busca textual do Postgres):** acha nomes exatos, como `hidapi` ou `render.rs`, que os embeddings podem deixar passar.

Primeiro o projeto usa só embeddings. A busca por palavra entra no Dia 7, e a avaliação mostra se o resultado melhorou. Esse antes e depois vai para o README.

## 4. Banco de dados

```mermaid
erDiagram
    REPOSITORIOS ||--o{ COMMITS : tem
    COMMITS ||--o{ MUDANCAS : altera
    COMMITS ||--o{ TRECHOS : gera
    MUDANCAS ||--o{ TRECHOS : gera
    REPOSITORIOS ||--o{ PERGUNTAS : recebe
    REPOSITORIOS {
        int id PK
        text dono
        text nome
        text branch
        text ultimo_hash
        text status
        text erro
        timestamptz atualizado_em
    }
    COMMITS {
        int id PK
        int repositorio_id FK
        text hash
        text autor
        timestamptz data
        int ordem
        text titulo
        text corpo
        int total_linhas
    }
    MUDANCAS {
        int id PK
        int commit_id FK
        text caminho
        text caminho_antigo
        text tipo
        int adicionadas
        int removidas
        text diff
    }
    TRECHOS {
        int id PK
        int commit_id FK
        int mudanca_id FK
        text origem
        text texto
        vector embedding
        tsvector busca
    }
    PERGUNTAS {
        int id PK
        int repositorio_id FK
        text texto
        text resposta
        text situacao
        jsonb evidencias
        timestamptz criada_em
    }
```

- `embedding` é `vector(1024)`, o tamanho do `bge-m3`. Trocar de modelo exige gerar tudo de novo.
- `trechos.origem` é `mensagem` ou `diff`. Quando é `mensagem`, `mudanca_id` fica vazio.
- `UNIQUE (dono, nome)` e `UNIQUE (repositorio_id, hash)` impedem dados duplicados.
- O e-mail dos autores não é salvo.
- Apagar um repositório apaga tudo o que depende dele.

## 5. Rotas

| Método | Rota | Função | Acesso | Dia |
|---|---|---|---|---|
| GET | `/saude` | Confirma que a API está no ar | Público | 1 |
| POST | `/repositorios` | Começa a importação (202) | Chave | 1 simulada; 4 real |
| GET | `/repositorios` | Lista os repositórios | Público | 1 |
| GET | `/repositorios/{id}` | Dados e andamento | Público | 1 |
| DELETE | `/repositorios/{id}` | Apaga | Chave | 2 |
| POST | `/repositorios/{id}/atualizar` | Busca só os commits novos | Chave | 14 |
| GET | `/repositorios/{id}/commits` | Linha do tempo; aceita `?arquivo=` | Público | 4 |
| GET | `/repositorios/{id}/commits/{hash}` | Um commit com os diffs | Público | 4 |
| GET | `/repositorios/{id}/arquivos` | Arquivos para o filtro | Público | 4 |
| GET | `/repositorios/{id}/busca?texto=` | Trechos mais parecidos, sem a LLM | Público, com limite | 5 |
| POST | `/repositorios/{id}/perguntas` | Pergunta; aceita `arquivo` e `ate` | Público, com limite | 6 |
| GET | `/repositorios/{id}/resumo?desde=` | Resumo do período | Chave | 14 |

**Chave** é o cabeçalho `X-API-Key`. Ela nunca vai para o front-end, porque tudo o que está no navegador é visível. O visitante só pergunta sobre os repositórios que você importou. No seu PC, a tela de importar funciona porque o Vite acrescenta a chave ao repassar a chamada.

**Erros:** 401 sem chave, 404 não encontrado, 409 já importado ou importação em andamento, 413 repositório acima do limite, 422 endereço inválido, 429 perguntas demais, 503 IA fora do ar.

## 6. Telas

| Tela | O que tem |
|---|---|
| **Início** | Repositórios importados, com número de commits e período. No PC, também o campo de importar e o andamento |
| **Linha do tempo** | Gráfico de commits, controle de tempo, filtro de arquivo, perguntas e resposta com a situação |
| **Commit** | Mensagem completa, arquivos alterados e diff colorido |

- Clicar em um commit citado leva o controle de tempo até ele.
- Perguntar com o tempo no passado busca só até aquela data.
- Estados que toda tela precisa ter: carregando, vazio, erro e IA fora do ar.
- Precisa funcionar no celular e pelo teclado.
- As cores e a tipografia seguem as do seu portfólio.

## 7. Pastas

```text
maquina-do-tempo/
├── api/
│   ├── app/
│   │   ├── main.py          # cria a API e registra as rotas
│   │   ├── config.py        # lê o .env
│   │   ├── banco.py         # conexão com o Postgres
│   │   ├── modelos.py       # modelos Pydantic
│   │   ├── rotas/           # repositorios, commits, perguntas
│   │   └── servicos/        # git, importacao, trechos, embeddings, busca, llm, evidencias
│   ├── tests/
│   ├── Dockerfile
│   └── requirements.txt
├── web/                     # React, TypeScript e Vite
├── db/schema.sql
├── avaliacao/               # perguntas com resposta conhecida
├── n8n/                     # fluxo exportado, sem credenciais
├── docs/planejamento.md
├── dados/                   # fora do Git
├── docker-compose.yml
├── .env.example
└── .gitignore
```

## 8. Decisões

| Decisão | Motivo |
|---|---|
| Ler com o próprio Git, e não pela API do GitHub | Sem limite de requisições e com o diff completo |
| SQL direto com `psycopg`, sem ORM | Deixa visível como a busca funciona |
| Sem LangChain | Fazer o RAG à mão é o que permite explicá-lo numa entrevista |
| `BackgroundTasks` do FastAPI, sem fila | Suficiente para uma importação por vez. Ao reiniciar, importações interrompidas viram erro |
| `qwen3:8b` como LLM local | Tem 5,2 GB e cabe nos 8 GB da RTX 4060 |
| Resposta mostrada só no final, sem aparecer aos poucos | As citações precisam ser conferidas antes |
| Nos testes automáticos, a IA é simulada | O GitHub Actions não tem placa de vídeo, e resposta de LLM varia |

## 9. Cronograma

O dia só termina quando o critério "Pronto quando" for cumprido.

### Etapa 1: a base (Dias 1 a 4)

**Dia 1. FastAPI**
- [ ] Repositório, ambiente virtual e quadro Kanban no GitHub Projects
- [ ] Rotas de repositórios com dados em memória
- [ ] Validação do endereço com Pydantic
- **Pronto quando:** as rotas funcionam no `/docs` e um endereço que não é do GitHub é recusado.

**Dia 2. Postgres**
- [ ] Docker Compose com Postgres e pgvector
- [ ] `schema.sql` e conexão com `psycopg`
- [ ] Rotas usando o banco
- **Pronto quando:** os dados continuam lá depois de reiniciar a API.

**Dia 3. Ler o Git com Python**
- [ ] Clonar e ler commits, arquivos alterados e diffs
- [ ] Tratar merges, binários e arquivos renomeados
- [ ] Primeiros testes com pytest, usando um repositório pequeno criado no próprio teste
- **Pronto quando:** o script lê os 24 commits do `wireless-battery-rust` e os números batem com o `git log`.

**Dia 4. Importação**
- [ ] Importação em segundo plano, com andamento e erros
- [ ] Rotas de commits e arquivos
- **Pronto quando:** você envia um endereço e acompanha até ficar `pronto`.

### Etapa 2: a IA (Dias 5 a 7)

**Dia 5. Embeddings**
- [ ] Ollama no Compose, usando a placa de vídeo
- [ ] Quebrar mensagens e diffs em trechos, gerar e salvar os embeddings
- **Pronto quando:** buscar "economizar memória" traz o commit `f56eb98` entre os primeiros.

**Dia 6. RAG**
- [ ] Busca com filtros de repositório, arquivo e data
- [ ] Prompt, resposta em JSON e validação com Pydantic
- **Pronto quando:** uma pergunta volta com resposta e commits citados.

**Dia 7. Confiança e avaliação**
- [ ] Conferência das citações e regra de situação
- [ ] 10 perguntas com resposta conhecida, 3 delas sem motivo registrado
- [ ] Busca por palavra e comparação do antes e depois
- **Pronto quando:** pelo menos 8 das 10 acertam o commit e a situação, e nenhuma das 3 sem motivo aparece como `registrado`.

### Etapa 3: o front-end (Dias 8 a 10)

**Dia 8. Estrutura e início**
- [ ] Vite, rotas, cliente da API e tela inicial
- **Pronto quando:** você importa um repositório pela tela.

**Dia 9. Linha do tempo**
- [ ] Gráfico, controle de tempo e filtro de arquivo
- **Pronto quando:** a tela funciona com mouse, teclado e no celular.

**Dia 10. Perguntas e diff**
- [ ] Perguntas, situação, evidências clicáveis e tela do commit
- [ ] Estados de carregando, vazio e erro
- **Pronto quando:** dá para ir da pergunta até a linha alterada só clicando.

### Etapa 4: publicar (Dias 11 a 15)

**Dia 11. Docker e testes**
- [ ] Dockerfile da API e Compose completo
- [ ] Testes das rotas, dos trechos e das citações; GitHub Actions
- [ ] Chave da API e limite de perguntas
- **Pronto quando:** `docker compose up` sobe tudo e os testes passam no GitHub.

**Dia 12. AWS: preparação**
- [ ] Alerta de gastos antes de qualquer outra coisa
- [ ] Usuário e função no IAM, bucket privado no S3
- **Pronto quando:** a API, no seu PC, grava e lê uma importação no S3.

**Dia 13. AWS: no ar**
- [ ] EC2, containers, LLM externa e HTTPS com o Caddy
- **Pronto quando:** uma pergunta funciona pelo celular, fora da sua rede.

**Dia 14. n8n**
- [ ] Rotas de atualizar e de resumo
- [ ] Fluxo semanal: atualizar, resumir e enviar no Telegram
- **Pronto quando:** o resumo chega no seu Telegram.

**Dia 15. Fechamento**
- [ ] Modo demonstração e README com diagrama, decisões e resultados da avaliação
- [ ] Projeto no portfólio `/dev`
- **Pronto quando:** outra pessoa consegue rodar o projeto seguindo o README.

**Se atrasar:** os Dias 3, 7 e 13 são os que mais podem travar. O mínimo para mostrar é até o Dia 10. AWS e n8n podem vir depois sem quebrar nada.

## 10. Riscos

| Risco | Como tratar |
|---|---|
| Commits com mensagens fracas, como "ajustes" | O sistema responde `pista` ou `nao_encontrado`; issues e PRs entram na versão 2 |
| Endereço malicioso no campo de importar | Aceitar só `https://github.com/dono/nome`, montar o endereço no código, passar argumentos ao Git em lista e definir limite de tempo e tamanho |
| Repositório importado contém instruções para a IA | Tratar como dado no prompt; a LLM não executa nada nem tem acesso a ferramentas |
| Diff com HTML ou script | O React mostra como texto; nunca usar `dangerouslySetInnerHTML` |
| Senha esquecida em um commit antigo | Importar só repositórios seus ou conhecidos, e revisar antes de publicar |
| LLM e embeddings não cabem juntos na placa de vídeo | Conferir com `ollama ps`; reduzir o contexto ou usar um modelo menor |
| O Ollama corta o prompt sem avisar | Definir `num_ctx` e limitar o total de texto enviado |
| Visitantes gastando a LLM externa | Limite por visitante, teto diário geral e limite de gasto no provedor |
| Link do portfólio cair quando a AWS for desligada | **Modo demonstração:** o front-end usa respostas gravadas, sem servidor, hospedado de graça |

### AWS

- Contas novas recebem até US$ 200 em créditos. O plano gratuito termina em 6 meses ou quando os créditos acabam. Quem já teve conta na AWS não tem direito.
- É preciso cadastrar um cartão ou outro meio de pagamento.
- Máquina prevista: `m7i-flex.large` (8 GB de memória), que está entre os tipos do plano gratuito. Ela consome créditos enquanto estiver ligada.
- A EC2 acessa o S3 por uma **função do IAM**, sem chave da AWS no `.env`.
- Só ficam abertas as portas 80 e 443, e a 22 apenas para o seu IP. Postgres e Ollama nunca ficam expostos.

Fontes: [perguntas frequentes do plano gratuito](https://aws.amazon.com/free/faqs/) e [tipos de máquina incluídos](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/usage-reports.html), consultadas em 26/12/2026. Conferir de novo no Dia 12.

## 11. Avaliação: as primeiras perguntas

Repositório: `georgepxto/wireless-battery-rust`. Faltam 7 perguntas, que você escreve no Dia 7.

| Pergunta | Commit | Situação esperada |
|---|---|---|
| Por que o Bluetooth parou de usar a busca do Windows? | `f56eb98` | `registrado` |
| O que mudou na leitura durante jogos? | `9a96a81` | `registrado` |
| Por que o hidapi foi removido? | `bcc7219` | `pista` |

## 12. Antes de começar

**Dia 1**
- [ ] Python: `python --version`
- [ ] Git: `git --version`
- [ ] Repositório `maquina-do-tempo` criado no GitHub, vazio

**Dias 2 a 5**
- [ ] Docker Desktop: `docker --version`
- [ ] Driver da placa de vídeo: `nvidia-smi`
- [ ] Cerca de 20 GB livres no disco

**Dia 8**
- [ ] Node: `node --version`

**Dias 12 a 14**
- [ ] Saber se você já teve conta na AWS
- [ ] Chave de uma API de LLM, com limite de gasto
- [ ] Um domínio ou subdomínio, para o HTTPS
- [ ] Bot criado no Telegram pelo @BotFather
