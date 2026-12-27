import type { Answer, Commit, CommitDetail, Question, Repo, RepoFile } from './types'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export const api = {
  repos: () => request<Repo[]>('/repositorios'),
  repo: (id: number) => request<Repo>(`/repositorios/${id}`),
  importRepo: (url: string) => request<Repo>('/repositorios', post({ url })),
  removeRepo: (id: number) => request<void>(`/repositorios/${id}`, { method: 'DELETE' }),
  commits: (id: number, file?: string) =>
    request<Commit[]>(
      `/repositorios/${id}/commits${file ? `?arquivo=${encodeURIComponent(file)}` : ''}`,
    ),
  commit: (id: number, hash: string) => request<CommitDetail>(`/repositorios/${id}/commits/${hash}`),
  files: (id: number) => request<RepoFile[]>(`/repositorios/${id}/arquivos`),
  ask: (id: number, question: Question) =>
    request<Answer>(`/repositorios/${id}/perguntas`, post(question)),
}
