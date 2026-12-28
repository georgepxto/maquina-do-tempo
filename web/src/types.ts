export type RepoStatus = 'na_fila' | 'importando' | 'pronto' | 'erro'

export interface Repo {
  id: number
  dono: string
  nome: string
  status: RepoStatus
  erro: string | null
  branch: string | null
  total_commits: number
  primeiro_commit: string | null
  ultimo_commit: string | null
  trechos_total: number
  trechos_lidos: number
}

export interface Commit {
  ordem: number
  hash: string
  autor: string
  data: string
  titulo: string
  total_linhas: number
  arquivos: number
  adicionadas: number
  removidas: number
}

export interface Change {
  caminho: string
  caminho_antigo: string | null
  tipo: 'adicionado' | 'modificado' | 'removido' | 'renomeado'
  adicionadas: number
  removidas: number
  diff: string | null
}

export interface CommitDetail extends Commit {
  corpo: string
  mudancas: Change[]
}

export interface RepoFile {
  caminho: string
  commits: number
  existe: boolean
  gerado: boolean
  ordens: number[]
}

export type Verdict = 'registrado' | 'pista' | 'respondido' | 'nao_encontrado'

export interface Evidence {
  hash: string
  data: string
  titulo: string
  origem: 'mensagem' | 'diff'
  caminho: string | null
  citacao: string
}

export interface Answer {
  id: number
  texto: string
  resposta: string
  situacao: Verdict
  evidencias: Evidence[]
}

/** As respostas que a IA deu antes, para o site que não tem IA. */
export interface Recording {
  gravado_em: string | null
  respostas: Answer[]
}

export interface Question {
  texto: string
  arquivo: string | null
  ate: string | null
  conversa: { pergunta: string; resposta: string }[]
}
