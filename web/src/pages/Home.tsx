import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCw, Trash2 } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { api } from '../api'
import { Notice } from '../components/Notice'
import { TrunkSlot, useStage } from '../components/Stage'
import { TopBar } from '../components/TopBar'
import { canImport, recorded } from '../lib/access'
import { byGrowth, formatDay, formatNumber, isReading, plural, pollEvery, readingText } from '../lib/format'
import { prefersStillness } from '../lib/motion'
import { samplesFor } from '../lib/samples'
import { trunkOf } from '../lib/trunk'
import type { Commit, Repo } from '../types'

const TITLE = 'Todo projeto cresce em anéis'
/** Quanto dura uma passada de luz pelo tronco. */
const GLOW_TIME = 1850

/** Posição na fila de entrada: o CSS atrasa cada item um pouco mais que o anterior. */
const order = (index: number) => ({ '--i': index }) as CSSProperties

export function Home() {
  const repos = useQuery({
    queryKey: ['repos'],
    queryFn: api.repos,
    staleTime: 0,
    refetchInterval: ({ state }) => pollEvery(state.data ?? []),
  })
  const ready = byGrowth(repos.data ?? [])
  const waiting = (repos.data ?? []).filter((repo) => repo.status !== 'pronto')
  const histories = useQueries({
    queries: ready.map((repo) => ({ queryKey: ['commits', repo.id], queryFn: () => api.commits(repo.id) })),
  })

  return (
    <>
      <TopBar />
      <main className="home">
        <h1 aria-label={TITLE}>
          {TITLE.split(' ').map((word, i) => (
            <span key={word} aria-hidden="true" style={order(i)}>
              {word}{' '}
            </span>
          ))}
        </h1>
        <div className="home-intro">
          <p className="lead">
            Cada commit vira um anel. {recorded ? 'Escolha uma pergunta' : 'Pergunte em português'}, e veja em qual anel está a prova.
          </p>
          {ready.length > 0 && (
            <p className="home-total">
              {plural(ready.length, 'repositório', 'repositórios')},{' '}
              <Counting to={ready.reduce((sum, repo) => sum + repo.total_commits, 0)} /> commits
            </p>
          )}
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
            {canImport ? 'Cole no campo Importar, no topo, o endereço de um repositório público do GitHub.' : 'Volte em breve.'}
          </Notice>
        ) : (
          <ul className="forest" aria-label="Repositórios">
            {ready.map((repo, i) => (
              <Tree key={repo.id} repo={repo} commits={histories[i]?.data} index={i} />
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

function Tree({ repo, commits, index }: { repo: Repo; commits: Commit[] | undefined; index: number }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const stage = useStage()
  const [glowing, setGlowing] = useState(false)
  const newest = commits?.at(-1)
  const path = `/repositorios/${repo.id}`

  // Passar o mouse faz uma luz percorrer os anéis, uma vez só.
  useEffect(() => {
    if (!glowing) return
    const timer = setTimeout(() => setGlowing(false), GLOW_TIME)
    return () => clearTimeout(timer)
  }, [glowing])

  const warm = () => stage.warm(repo.id)
  const seed = () => client.setQueryData(['repo', repo.id], repo)
  return (
    <li style={order(index)}>
      <Link
        to={path}
        onPointerEnter={(event: PointerEvent) => {
          warm()
          if (event.pointerType === 'mouse') setGlowing(true)
        }}
        onFocus={warm}
        onClick={seed}
      >
        <TrunkSlot
          repoId={repo.id}
          className="tree"
          scene={commits?.length ? { trunk: trunkOf(repo, commits), view: 'mini', scanning: glowing } : null}
        />
        <strong>{repo.nome}</strong>
        <span>
          de {repo.dono}, {plural(repo.total_commits, 'commit', 'commits')}
        </span>
        {isReading(repo) ? (
          <span>{readingText(repo)}</span>
        ) : (
          <span className="tree-newest" title={newest?.titulo}>
            {newest ? `${formatDay(newest.data)}: ${newest.titulo}` : formatDay(repo.ultimo_commit!)}
          </span>
        )}
      </Link>
      <ul className="tree-samples" aria-label={`Perguntas sobre ${repo.nome}`}>
        {samplesFor(repo.dono, repo.nome)
          .slice(0, 2)
          .map((question) => (
            <li key={question}>
              <button
                type="button"
                onPointerEnter={warm}
                onFocus={warm}
                onClick={() => {
                  seed()
                  navigate(path, { state: { ask: question } })
                }}
              >
                {question}
              </button>
            </li>
          ))}
      </ul>
    </li>
  )
}

/** Conta de zero até o total enquanto os troncos se abrem. */
function Counting({ to }: { to: number }) {
  const [value, setValue] = useState(() => (prefersStillness() ? to : 0))
  useEffect(() => {
    if (prefersStillness()) return setValue(to)
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - start) / 900))
      setValue(Math.round(to * (1 - (1 - t) ** 3)))
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [to])
  return <>{formatNumber(value)}</>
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
