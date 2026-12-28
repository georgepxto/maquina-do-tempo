import { useMutation, useQuery, type UseMutationResult } from '@tanstack/react-query'
import { FileCode2, GitCommitHorizontal, MessageCircleQuestion, SquareSplitHorizontal } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router'
import { api } from '../../api'
import { Notice } from '../../components/Notice'
import { TopBar } from '../../components/TopBar'
import { recorded } from '../../lib/access'
import { isBusy, pollEvery } from '../../lib/format'
import { prefersStillness } from '../../lib/motion'
import { trunkOf, type Trunk } from '../../lib/trunk'
import type { Answer, Commit, Repo } from '../../types'
import { Growing, Waiting } from './Arrival'

/** O que as telas de um repositório dividem: a conversa continua ao trocar de tela. */
export interface Shared {
  repo: Repo
  commits: Commit[]
  trunk: Trunk
  /** O anel escolhido no tronco. */
  selected: number | null
  setSelected: (ring: number | null) => void
  /** Até qual commit a resposta pode olhar. Vazio usa o histórico inteiro. */
  limit: number | null
  setLimit: (ring: number | null) => void
  search: string
  setSearch: (text: string) => void
  file: string | null
  setFile: (file: string | null) => void
  answers: Answer[]
  answer: Answer | null
  show: (id: number) => void
  ask: UseMutationResult<Answer, Error, string>
  continuing: boolean
  restart: () => void
}

export const useRepository = () => useOutletContext<Shared>()

export function Repository() {
  const id = Number(useParams().id)
  const repo = useQuery({
    queryKey: ['repo', id],
    queryFn: () => api.repo(id),
    refetchInterval: ({ state }) => (state.data ? pollEvery([state.data]) : false),
  })
  const ready = repo.data?.status === 'pronto'
  const commits = useQuery({ queryKey: ['commits', id], queryFn: () => api.commits(id), enabled: ready })
  const error = repo.error ?? commits.error

  // Quem viu a importação começar também vê o tronco crescer.
  const [arriving, setArriving] = useState<number | null>(null)
  const busy = repo.data ? isBusy(repo.data) : false
  if (busy && arriving !== id) setArriving(id)

  if (repo.data && commits.data?.length && arriving !== id) {
    return <Workspace key={id} repo={repo.data} commits={commits.data} />
  }
  return (
    <>
      <TopBar />
      {error || repo.data?.status === 'erro' ? (
        <main className="page">
          <Notice title={error ? 'Não foi possível abrir este repositório' : 'A importação falhou'}>
            {error?.message ?? repo.data?.erro} <Link to="/">Ver todos os repositórios</Link>
          </Notice>
        </main>
      ) : repo.data && commits.data?.length ? (
        <Growing repo={repo.data} commits={commits.data} onDone={() => setArriving(null)} />
      ) : busy ? (
        <Waiting repo={repo.data!} />
      ) : (
        <main className="page loading" aria-busy="true" aria-label="Carregando" />
      )}
    </>
  )
}

function Workspace({ repo, commits }: { repo: Repo; commits: Commit[] }) {
  const [selected, setSelected] = useState<number | null>(null)
  const [limit, setLimit] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [file, setFile] = useState<string | null>(null)
  const [answers, setAnswers] = useState<Answer[]>([])
  const [shown, setShown] = useState<number | null>(null)
  const [conversationSize, setConversationSize] = useState(0)
  const trunk = useMemo(() => trunkOf(repo, commits), [repo, commits])

  const ask = useMutation({
    mutationFn: async (texto: string) => {
      if (recorded) {
        // A luz passa uma vez pelo tronco antes de a resposta aparecer.
        const pause = new Promise((resolve) => setTimeout(resolve, prefersStillness() ? 0 : 700))
        const [{ respostas }] = await Promise.all([api.recording(repo.id), pause])
        const found = respostas.find((a) => a.texto === texto)
        if (!found) throw new Error('Esta pergunta não foi gravada.')
        return found
      }
      return api.ask(repo.id, {
        texto,
        arquivo: file,
        ate: limit === null ? null : commits[limit]!.data,
        conversa: answers
          .slice(0, Math.min(3, conversationSize))
          .reverse()
          .map((a) => ({ pergunta: a.texto, resposta: a.resposta })),
      })
    },
    onSuccess: (answer) => {
      setAnswers((previous) => [answer, ...previous.filter((a) => a.id !== answer.id)])
      setConversationSize((size) => size + 1)
      setShown(answer.id)
    },
  })

  const base = `/repositorios/${repo.id}`
  const { pathname, state } = useLocation()
  const origin = pathname.includes('/commits/') ? ((state as { from?: string } | null)?.from ?? base) : pathname
  const tab = (path: string) => (origin.split('?')[0] === path ? 'tab is-current' : 'tab')

  useEffect(() => {
    document.title = `${repo.nome}, Máquina do Tempo do Código`
    return () => {
      document.title = 'Máquina do Tempo do Código'
    }
  }, [repo.nome])

  const shared: Shared = {
    repo,
    commits,
    trunk,
    selected,
    setSelected,
    limit,
    setLimit,
    search,
    setSearch,
    file,
    setFile,
    answers,
    answer: ask.isPending ? null : (answers.find((a) => a.id === shown) ?? null),
    show: (id) => {
      ask.reset()
      setShown(id)
    },
    ask,
    continuing: conversationSize > 0 && !ask.isPending,
    restart: () => setConversationSize(0),
  }

  return (
    <>
      <TopBar>
        <a className="repo-link" href={`https://github.com/${repo.dono}/${repo.nome}`} target="_blank" rel="noreferrer">
          {repo.dono}/{repo.nome}
        </a>
        <nav aria-label="Telas do repositório">
          <NavLink to={base} end className={tab(base)}>
            <MessageCircleQuestion aria-hidden="true" />
            Perguntar
          </NavLink>
          <NavLink to={`${base}/commits`} end className={tab(`${base}/commits`)}>
            <GitCommitHorizontal aria-hidden="true" />
            Commits
          </NavLink>
          <NavLink to={`${base}/arquivos`} className={tab(`${base}/arquivos`)}>
            <FileCode2 aria-hidden="true" />
            Arquivos
          </NavLink>
          <NavLink to={`${base}/comparar`} className={tab(`${base}/comparar`)}>
            <SquareSplitHorizontal aria-hidden="true" />
            Comparar
          </NavLink>
        </nav>
      </TopBar>
      <Outlet context={shared} />
    </>
  )
}
