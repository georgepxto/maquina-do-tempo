# Site de portfólio

Uma versão só para mostrar o projeto: três repositórios e perguntas que a IA já respondeu. É um site de arquivos prontos, sem API, banco nem IA. Por isso ele é leve, abre na hora e não tem custo por pergunta.

Quem visita escolhe entre as perguntas gravadas. A tela diz que as respostas foram gravadas e em que dia. Tronco, commits, arquivos e comparação funcionam como no projeto completo.

## 1. Gravar as respostas

No seu computador, com o `iniciar.bat` aberto, rode o `gravar.bat`. Ele importa os repositórios que faltarem, faz as perguntas à IA e grava tudo em `vitrine/dados`.

- **As perguntas** estão em `vitrine/perguntas.json`. As sugeridas na primeira página (`web/src/lib/samples.ts`) precisam estar lá, e um teste confere isso.
- **Leia as respostas antes de publicar.** Elas aparecem na janela enquanto são gravadas.
- **Só o histórico mudou?** `gravar.bat --so-historico` atualiza os commits e mantém as respostas. Se um commit citado sumir do histórico, grave tudo de novo.

Para ver o resultado, feche o `iniciar.bat` e rode `npm run vitrine`, dentro de `web`. O endereço é `http://127.0.0.1:5173`.

## 2. Publicar no Guara Cloud

O `Dockerfile` da raiz constrói esse site. No painel, crie um serviço:

| Campo | Valor |
|---|---|
| Fonte | GitHub, com Dockerfile |
| Repositório e branch | `georgepxto/maquina-do-tempo`, `main` |
| Diretório | `/` |
| Tipo | Serviço Web |
| Porta | `3000` |
| Recursos | 0,25 vCPU e 128 MB |
| Variáveis de ambiente | nenhuma |

O HTTPS é da própria plataforma. Cada push na `main` atualiza o site.

O mesmo `Dockerfile` serve em qualquer lugar que rode containers. A porta vem da variável `PORT`, ou `3000` se ela não existir.
