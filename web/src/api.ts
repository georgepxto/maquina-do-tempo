import { recorded } from './lib/access'
import type { Answer, Commit, CommitDetail, Question, Recording, Repo, RepoFile } from './types'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (recorded) return read<T>(path)
  let response: Response
  try {
    response = await fetch(`/api${path}`, init)
  } catch {
    throw new ApiError('A API não respondeu. Confira se ela está ligada.', 0)
  }
  if (response.ok) return response.status === 204 ? (undefined as T) : response.json()

  const body = await response.json().catch(() => null)
  const detail = body?.detail
  if (typeof detail === 'string') throw new ApiError(detail, response.status)
  if (Array.isArray(detail)) {
    const message = String(detail[0]?.msg ?? '').replace(/^Value error, /, '')
    throw new ApiError(message || 'Confira o que foi digitado.', response.status)
  }
  throw new ApiError('A API não respondeu. Confira se ela está ligada.', response.status)
}

/** Os arquivos gravados têm o mesmo caminho da API, com .json no fim. */
async function read<T>(path: string): Promise<T> {
  const response = await fetch(`/dados${path}.json`).catch(() => null)
  if (response?.ok) return response.json()
  if (response?.status === 404) throw new ApiError('Isto não existe neste site.', 404)
  throw new ApiError('Os dados não carregaram. Confira a internet e tente de novo.', response?.status ?? 0)
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export const api = {
  repos: () => request<Repo[]>('/repositorios'),
  repo: async (id: number) => {
    if (!recorded) return request<Repo>(`/repositorios/${id}`)
    const repo = (await read<Repo[]>('/repositorios')).find((r) => r.id === id)
    if (!repo) throw new ApiError('Este repositório não existe neste site.', 404)
    return repo
  },
  importRepo: (url: string) => request<Repo>('/repositorios', post({ url })),
  removeRepo: (id: number) => request<void>(`/repositorios/${id}`, { method: 'DELETE' }),
  commits: (id: number) => request<Commit[]>(`/repositorios/${id}/commits`),
  commit: (id: number, hash: string) => request<CommitDetail>(`/repositorios/${id}/commits/${hash}`),
  files: (id: number) => request<RepoFile[]>(`/repositorios/${id}/arquivos`),
  ask: (id: number, question: Question) =>
    request<Answer>(`/repositorios/${id}/perguntas`, post(question)),
  recording: (id: number) => read<Recording>(`/repositorios/${id}/perguntas`),
}
