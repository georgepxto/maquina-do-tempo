# Planejamento: Máquina do Tempo do Código

Projeto de estudo e portfólio, em 15 dias, para aprender FastAPI, RAG, Docker e n8n com um front-end em React.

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
```

| | No seu PC | Na VPS |
|---|---|---|
| Front-end | Vite | Arquivos prontos, servidos pelo Caddy |
| API e banco | API no Windows, banco em container | Containers |
| Embeddings | Ollama com `bge-m3` | Ollama com `bge-m3`, sem placa de vídeo |
| LLM | Ollama com `qwen3:8b` | API externa |
| n8n | Container | Container |

O código é o mesmo nos dois ambientes. O que muda fica no `.env`.

## 3. Fluxos

### Importar um repositório

```mermaid
flowchart TD
    A[POST /repositorios] --> B[Validar o endereço e responder 202]
    B --> C[Em segundo plano: clonar]
    C --> D[Ler commits, arquivos e diffs]
    D --> F[Quebrar em trechos e gerar embeddings]
    F --> G[Marcar como pronto]
    C -->|Falhou| X[Marcar como erro, com o motivo]
```

A importação leva tempo, então a API responde na hora e o front-end consulta o andamento.

- Merges entram só com a mensagem, porque o diff repetiria os commits que eles juntam.
- Ficam de fora dos embeddings: arquivos binários, minificados e de lock (`Cargo.lock`, `package-lock.json`).
- O histórico é gravado primeiro e a tela já abre. Os embeddings são calculados depois, em segundo plano, e continuam de onde pararam se a API reiniciar.
- Cada commit tem até 400 trechos de código com embedding: o começo de cada arquivo, documentos e código comentado vêm antes. O resto é achado pela busca por palavra.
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
| GET | `/repositorios/{id}/arquivos` | Arquivos e os commits que mexeram em cada um | Público | 4 |
| GET | `/repositorios/{id}/busca?texto=` | Trechos mais parecidos, sem a LLM | Público, com limite | 5 |
| POST | `/repositorios/{id}/perguntas` | Pergunta; aceita `arquivo` e `ate` | Público, com limite | 6 |
| GET | `/repositorios/{id}/resumo?desde=` | Resumo do período | Chave | 14 |

**Chave** é o cabeçalho `X-API-Key`. Ela nunca vai para o front-end, porque tudo o que está no navegador é visível. O visitante só pergunta sobre os repositórios que você importou. No seu PC, a tela de importar funciona porque o Vite acrescenta a chave ao repassar a chamada.

**Erros:** 401 sem chave, 404 não encontrado, 409 já importado ou importação em andamento, 413 repositório acima do limite, 422 endereço inválido, 429 perguntas demais, 503 IA fora do ar.

## 6. Telas

| Tela | O que tem |
|---|---|
| **Início** | Repositórios importados, com número de commits e período. No PC, também o campo de importar e o andamento |
| **Importação** | O tronco cresce, um anel por commit, assim que o histórico chega |
| **Perguntar** | Perguntas, resposta com a situação e as provas, filtro de arquivo e de data, e o tronco para escolher um commit |
| **Commits** | Todos os commits, com busca por título, data ou código |
| **Um commit** | O commit de perto: mensagem completa, arquivos alterados e diff, com o trecho citado marcado |
| **Arquivos** | Uma faixa por arquivo, mostrando em quais commits ele mudou |
| **Comparar** | O projeto em duas datas, lado a lado, e o que mudou entre elas |

- Cada repositório é um tronco. Anel grosso é commit grande, e faixa escura é tempo parado.
- Um canvas só, atrás de todas as páginas, desenha o tronco (`web/src/lib/stage.ts`). Cada página reserva um espaço, e a câmera voa de um para o outro.
- Nas animações, nenhum anel é desenhado: a madeira e o anel de perto viram imagens prontas, e cada quadro só move e mistura as duas. O conteúdo da página entra depois que a câmera para.
- O `iniciar.bat` abre a versão otimizada (`npm run app`). Para mexer na tela com atualização automática, use `npm run dev`.
- Laranja marca só o que está em foco: a prova de uma resposta, o anel aberto ou o arquivo escolhido.
- No tronco, passar o mouse mostra o commit, clicar escolhe e só então dá para abrir: os anéis são finos, e um clique errado não pode trocar a tela.
- Os nomes na tela são os do Git (commit, arquivo). O tronco é o desenho, não o vocabulário.
- Limitar a resposta a uma data é sempre um botão, e o limite aparece dentro do campo da pergunta.
- No commit aberto, as setas trocam de commit e Esc volta.
- Estados que toda tela precisa ter: carregando, vazio, erro e IA fora do ar.
- Precisa funcionar no celular e pelo teclado. Em tela estreita, as abas ficam embaixo, e a ordem é pergunta, tronco e resposta. Arrastar o dedo no tronco percorre os anéis.
- O `iniciar.bat` também abre a tela para a rede local. A chave da API só acompanha os pedidos deste computador, então o celular consulta e pergunta, mas não importa nem apaga.
- Quem pede menos movimento no sistema vê tudo já no lugar, sem animação.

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

**Dia 12. Preparar a publicação**
- [x] LLM externa, no formato da OpenAI, escolhida pelo `.env`
- [x] Ajustes para servidor sem placa de vídeo e script de publicação
- [ ] Chave de um serviço de LLM e avaliação repetida com ele
- **Pronto quando:** a avaliação roda com a LLM externa e o resultado está anotado.

**Dia 13. No ar**
- [ ] VPS, domínio, HTTPS e cópia do banco, seguindo `docs/publicar.md`
- **Pronto quando:** uma pergunta funciona pelo celular, fora da sua rede.

**Dia 14. n8n**
- [ ] Rotas de atualizar e de resumo
- [ ] Fluxo semanal: atualizar, resumir e enviar no Telegram
- **Pronto quando:** o resumo chega no seu Telegram.

**Dia 15. Fechamento**
- [x] Modo demonstração, em `docs/portfolio.md`, e README com diagrama, decisões e resultados da avaliação
- [ ] Projeto no portfólio `/dev`
- **Pronto quando:** outra pessoa consegue rodar o projeto seguindo o README.

**Se atrasar:** os Dias 3, 7 e 13 são os que mais podem travar. O mínimo para mostrar é até o Dia 10. A publicação e o n8n podem vir depois sem quebrar nada.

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
| Link do portfólio cair se a VPS sair do ar | **Modo demonstração:** o front-end usa respostas gravadas, sem servidor, hospedado de graça |

### Por que não AWS

O plano original usava EC2, S3 e IAM. A VPS substitui a EC2 sem prazo de créditos, e o S3 ficaria sem função real, porque os dados brutos podem ser importados de novo a qualquer momento. O custo da troca é não praticar AWS neste projeto.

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
- [ ] VPS com Docker e 4 GB de memória livre
- [ ] Chave de uma API de LLM, com limite de gasto
- [ ] Um domínio ou subdomínio, para o HTTPS
- [ ] Bot criado no Telegram pelo @BotFather
