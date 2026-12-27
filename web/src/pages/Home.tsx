import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCw, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { Notice } from '../components/Notice'
import { Skyline } from '../components/Skyline'
import { Wordmark } from '../components/Wordmark'
import { formatDay, isReading, plural, readingText } from '../lib/format'
import type { Repo } from '../types'

const canImport = import.meta.env.DEV
const isBusy = (repo: Repo) => repo.status === 'na_fila' || repo.status === 'importando'

export function Home() {
  const repos = useQuery({
    queryKey: ['repos'],
    queryFn: api.repos,
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.some((repo) => isBusy(repo) || isReading(repo)) ? 1500 : false),
  })

  return (
    <>
      <header className="topbar">
        <Wordmark />
      </header>
      <main className="page home">
        <section className="intro">
          <h1>Volte ao dia em que o código mudou</h1>
          <p>
            Todo repositório guarda o que aconteceu, mas nem sempre o motivo. Pergunte em português: a
            resposta traz o commit citado e avisa quando não acha o porquê.
          </p>
          {canImport && <ImportForm />}
        </section>

        <section aria-labelledby="repos-title">
          <h2 id="repos-title">Repositórios</h2>
          {repos.error ? (
            <Notice title="A lista não carregou">
              {repos.error.message}{' '}
              <button type="button" className="link" onClick={() => repos.refetch()}>
                Tentar de novo
              </button>
            </Notice>
          ) : !repos.data ? (
            <div className="page-loading" aria-busy="true" aria-label="Carregando" />
          ) : repos.data.length === 0 ? (
            <Notice title="Nenhum repositório ainda">
              {canImport ? 'Cole acima o endereço de um repositório público do GitHub.' : 'Volte em breve.'}
            </Notice>
          ) : (
            <ul className="repos">
              {repos.data.map((repo) => (
                <RepoRow key={repo.id} repo={repo} />
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  )
}

function RepoRow({ repo }: { repo: Repo }) {
  const client = useQueryClient()
  const ready = repo.status === 'pronto'
  const commits = useQuery({
    queryKey: ['commits', repo.id],
    queryFn: () => api.commits(repo.id),
    enabled: ready,
  })
  const refresh = () => client.invalidateQueries({ queryKey: ['repos'] })
  const retry = useMutation({
    mutationFn: () => api.importRepo(`https://github.com/${repo.dono}/${repo.nome}`),
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: () => api.removeRepo(repo.id), onSettled: refresh })

  const name = (
    <>
      <span className="repo-owner">{repo.dono}/</span>
      {repo.nome}
    </>
  )

  return (
    <li className="repo">
      {ready && <Skyline commits={commits.data ?? []} />}
      <div className="repo-text">
        {ready ? (
          <Link to={`/repositorios/${repo.id}`} className="repo-name">
            {name}
          </Link>
        ) : (
          <span className="repo-name">{name}</span>
        )}
        <p>
          {ready
            ? `${plural(repo.total_commits, 'commit', 'commits')}, de ${formatDay(repo.primeiro_commit!)} a ${formatDay(repo.ultimo_commit!)}`
            : isBusy(repo)
              ? repo.status === 'na_fila'
                ? 'Na fila para importar'
                : 'Baixando o histórico'
              : repo.erro}
        </p>
        {isReading(repo) && <p>{readingText(repo)}</p>}
      </div>
      {canImport && repo.status === 'erro' && (
        <div className="repo-actions">
          <button type="button" className="icon-button" aria-label={`Importar ${repo.nome} de novo`} onClick={() => retry.mutate()}>
            <RotateCw />
          </button>
          <button type="button" className="icon-button" aria-label={`Remover ${repo.nome} da lista`} onClick={() => remove.mutate()}>
            <Trash2 />
          </button>
        </div>
      )}
      {(isBusy(repo) || (isReading(repo) && !repo.erro)) && <span className="repo-progress" aria-hidden="true" />}
    </li>
  )
}

function ImportForm() {
  const client = useQueryClient()
  const [url, setUrl] = useState('')
  const importRepo = useMutation({
    mutationFn: api.importRepo,
    onSuccess: () => {
      setUrl('')
      client.invalidateQueries({ queryKey: ['repos'] })
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    importRepo.mutate(url.trim())
  }

  return (
    <form className="import" onSubmit={submit} noValidate>
      <label htmlFor="url">Endereço no GitHub</label>
      <div>
        <input
          id="url"
          type="url"
          value={url}
          placeholder="https://github.com/dono/nome"
          aria-describedby="url-error"
          aria-invalid={importRepo.isError}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setUrl(event.target.value)
            importRepo.reset()
          }}
        />
        <button type="submit" className="primary" disabled={importRepo.isPending}>
          Importar
        </button>
      </div>
      <p id="url-error" className="field-error" aria-live="polite">
        {importRepo.error?.message}
      </p>
    </form>
  )
}
