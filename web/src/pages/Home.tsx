import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCw, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { api } from '../api'
import { Notice } from '../components/Notice'
import { TrunkSlot, useStage } from '../components/Stage'
import { TopBar } from '../components/TopBar'
import { formatDay, isBusy, isReading, plural, readingText } from '../lib/format'
import { trunkOf } from '../lib/trunk'
import type { Commit, Repo } from '../types'

// Só no seu computador: em desenvolvimento ou na versão que o iniciar.bat abre.
// Pelo celular, na mesma rede, a tela só consulta e pergunta.
const canImport =
  (import.meta.env.DEV || import.meta.env.MODE === 'pc') && ['127.0.0.1', 'localhost'].includes(location.hostname)

export function Home() {
  const repos = useQuery({
    queryKey: ['repos'],
    queryFn: api.repos,
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.some((repo) => isBusy(repo) || isReading(repo)) ? 1500 : false),
  })
  const ready = (repos.data ?? [])
    .filter((repo) => repo.status === 'pronto')
    .sort((a, b) => b.total_commits - a.total_commits)
  const waiting = (repos.data ?? []).filter((repo) => repo.status !== 'pronto')
  const histories = useQueries({
    queries: ready.map((repo) => ({ queryKey: ['commits', repo.id], queryFn: () => api.commits(repo.id) })),
  })

  return (
    <>
      <TopBar />
      <main className="home">
        <h1>Todo projeto cresce em anéis</h1>
        <div className="home-intro">
          <p>
            Cada commit vira um anel. Pergunte em português quando, como ou por que o código mudou, e veja em qual
            anel está a prova.
          </p>
          {canImport && <ImportForm />}
        </div>

        {repos.error ? (
          <Notice title="A lista não carregou">
            {repos.error.message}{' '}
            <button type="button" className="link" onClick={() => repos.refetch()}>
              Tentar de novo
            </button>
          </Notice>
        ) : !repos.data ? (
          <div className="loading" aria-busy="true" aria-label="Carregando" />
        ) : repos.data.length === 0 ? (
          <Notice title="Nenhum repositório ainda">
            {canImport ? 'Cole acima o endereço de um repositório público do GitHub.' : 'Volte em breve.'}
          </Notice>
        ) : (
          <ul className="forest" aria-label="Repositórios">
            {ready.map((repo, i) => (
              <Tree key={repo.id} repo={repo} commits={histories[i]?.data} />
            ))}
          </ul>
        )}
        {waiting.length > 0 && (
          <ul className="waiting" aria-label="Importações">
            {waiting.map((repo) => (
              <Waiting key={repo.id} repo={repo} />
            ))}
          </ul>
        )}
      </main>
    </>
  )
}

function Tree({ repo, commits }: { repo: Repo; commits: Commit[] | undefined }) {
  const client = useQueryClient()
  const stage = useStage()
  const warm = () => stage.warm(repo.id)
  return (
    <li>
      <Link
        to={`/repositorios/${repo.id}`}
        onPointerEnter={warm}
        onFocus={warm}
        onClick={() => client.setQueryData(['repo', repo.id], repo)}
      >
        <TrunkSlot
          repoId={repo.id}
          className="tree"
          scene={commits?.length ? { trunk: trunkOf(repo, commits), view: 'mini' } : null}
        />
        <strong>{repo.nome}</strong>
        <span>de {repo.dono}</span>
        <span>
          {plural(repo.total_commits, 'commit', 'commits')}, {formatDay(repo.primeiro_commit!)} a{' '}
          {formatDay(repo.ultimo_commit!)}
        </span>
        {isReading(repo) && <span>{readingText(repo)}</span>}
      </Link>
    </li>
  )
}

function Waiting({ repo }: { repo: Repo }) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: ['repos'] })
  const retry = useMutation({
    mutationFn: () => api.importRepo(`https://github.com/${repo.dono}/${repo.nome}`),
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: () => api.removeRepo(repo.id), onSettled: refresh })
  return (
    <li>
      <p>
        <strong>{repo.nome}</strong> <span>de {repo.dono}</span>
        <br />
        {repo.status === 'na_fila' ? 'Na fila para importar' : repo.status === 'importando' ? 'Baixando o histórico' : repo.erro}
      </p>
      {canImport && repo.status === 'erro' && (
        <>
          <button type="button" className="icon-button" aria-label={`Importar ${repo.nome} de novo`} onClick={() => retry.mutate()}>
            <RotateCw />
          </button>
          <button type="button" className="icon-button" aria-label={`Remover ${repo.nome} da lista`} onClick={() => remove.mutate()}>
            <Trash2 />
          </button>
        </>
      )}
    </li>
  )
}

function ImportForm() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [url, setUrl] = useState('')
  const importRepo = useMutation({
    mutationFn: api.importRepo,
    onSuccess: (repo) => {
      client.setQueryData(['repo', repo.id], repo)
      client.invalidateQueries({ queryKey: ['repos'] })
      navigate(`/repositorios/${repo.id}`)
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    importRepo.mutate(url.trim())
  }

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="url">Endereço de um repositório público no GitHub</label>
      <div className="import-row">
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
