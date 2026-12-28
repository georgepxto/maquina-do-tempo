# Publicar na VPS

Na VPS rodam a tela, a API, o banco e o modelo de embeddings. A LLM é um serviço externo, porque sem placa de vídeo ela seria lenta demais.

## O que é preciso

- **VPS com Linux, Docker 25 ou mais novo e Docker Compose 2.24 ou mais novo.** Confira com `docker version` e `docker compose version`.
- **4 GB de memória livre**, por estimativa: o `bge-m3` ocupa cerca de 1,3 GB, e construir a tela pede mais por alguns minutos.
- **Cerca de 15 GB livres em disco.**
- **Um domínio ou subdomínio** apontando para o IP da VPS.
- **Uma chave de API de LLM** em um serviço que siga o formato da OpenAI e aceite `json_schema`.

## 1. Baixar o projeto

```bash
git clone https://github.com/georgepxto/maquina-do-tempo.git
cd maquina-do-tempo
cp .env.example .env
chmod 600 .env
openssl rand -hex 24   # rode duas vezes: uma para CHAVE_API, outra para POSTGRES_PASSWORD
nano .env
```

## 2. Preencher o .env

Troque estas linhas, que já existem no arquivo:

```
POSTGRES_PASSWORD=a senha gerada
CHAVE_API=a chave gerada
MODELO_LLM=nome do modelo no serviço
LLM_URL=endereço do serviço
LLM_CHAVE=chave do serviço
```

Exemplo com a [Groq](https://console.groq.com/docs/rate-limits), que tem plano gratuito:

```
MODELO_LLM=openai/gpt-oss-20b
LLM_URL=https://api.groq.com/openai/v1
LLM_RACIOCINIO=low
PERGUNTAS_POR_DIA=30
PERGUNTAS_POR_VISITANTE=5
```

Em dezembro de 2026, o plano gratuito dela permitia 8 mil tokens por minuto e 200 mil por dia em cada modelo. Uma pergunta gasta por volta de 6 mil, por estimativa. Isso dá **uma pergunta por minuto e umas 30 por dia**, e por isso os limites acima. Confira os valores atuais antes de usar.

A senha do banco só vale na primeira vez que ele sobe. Defina antes.

## 3. Escolher como receber as visitas

**A VPS já tem outro servidor nas portas 80 e 443** (Nginx, por exemplo). Acrescente ao `.env`:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.vps.yml
WEB_PORT=8080
```

E, no Nginx, um site que repasse para essa porta:

```nginx
server {
    server_name tempo.seudominio.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 120s;
    }
}
```

O certificado fica por conta do Nginx, com `certbot --nginx`.

**Nada usa as portas 80 e 443.** Acrescente ao `.env`:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.vps.yml:docker-compose.https.yml
SITE=tempo.seudominio.com
```

O Caddy cria e renova o certificado sozinho. O firewall precisa liberar as duas portas.

## 4. Subir

```bash
./publicar.sh
```

O script baixa a versão atual, constrói, sobe e confere tudo pela porta de entrada. Para atualizar depois, rode de novo. A primeira vez demora, por causa das imagens e do modelo.

## 5. Levar os repositórios importados

Sem placa de vídeo, gerar os embeddings na VPS leva minutos. É mais rápido importar no PC e copiar o banco.

No PC, na pasta do projeto:

```powershell
docker compose exec -T banco pg_dump -U maquina -d maquina_do_tempo -Fc --exclude-table-data=uso --exclude-table-data=perguntas -f /tmp/dados.dump
docker compose cp banco:/tmp/dados.dump .
scp dados.dump usuario@ip-da-vps:maquina-do-tempo/
```

Na VPS, na pasta do projeto. **Isto substitui o que estiver no banco de lá:**

```bash
docker compose cp dados.dump banco:/tmp/dados.dump
docker compose exec banco sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner /tmp/dados.dump'
rm dados.dump
```

Para importar direto na VPS:

```bash
curl -X POST https://tempo.seudominio.com/api/repositorios \
  -H "X-API-Key: SUA_CHAVE" -H "content-type: application/json" \
  -d '{"url":"https://github.com/dono/nome"}'
```

## Quanto ela gasta

Parado, o projeto usa pouco processador. Duas coisas pesam:

- **Memória:** o `bge-m3` fica carregado o tempo todo, para a primeira pergunta não esperar por ele. Se a memória apertar, troque `OLLAMA_KEEP_ALIVE` no `docker-compose.vps.yml` por `10m`. Depois de 10 minutos sem uso ele sai da memória, e a pergunta seguinte demora mais.
- **Importar um repositório:** gerar os embeddings usa o processador por alguns minutos. O Ollama tem prioridade baixa, então os outros containers continuam respondendo.

## Cuidados

- **Só publique repositórios revisados.** O histórico inteiro fica visível, inclusive uma senha apagada em um commit antigo.
- **Os trechos vão para o serviço de LLM.** Com repositórios públicos não há problema. Não use com código de cliente.
- **Defina um teto de gasto no serviço de LLM**, se ele for pago.
- **Uma LLM diferente responde diferente.** Os resultados de `avaliacao/` são do `qwen3:8b`. Vale repetir a avaliação com o modelo da VPS.

## Se algo der errado

```bash
docker compose ps
docker compose logs --tail 50 api
docker compose logs --tail 50 web
```
