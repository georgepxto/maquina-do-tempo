import { useMutation, useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import { api } from '../api'
import { AnswerView, Searching } from '../components/AnswerView'
import { AskPanel } from '../components/AskPanel'
import { CommitPanel } from '../components/CommitPanel'
import { Moment } from '../components/Moment'
import { Notice } from '../components/Notice'
import { Timeline } from '../components/Timeline'
import { Wordmark } from '../components/Wordmark'
import { isReading, readingText } from '../lib/format'
import { samplesFor } from '../lib/samples'
import type { Answer, Commit, Evidence, Repo } from '../types'

const nothing: Evidence[] = []

export function Repository() {
  const id = Number(useParams().id)
  const repo = useQuery({
    queryKey: ['repo', id],
    queryFn: () => api.repo(id),
    refetchInterval: ({ state }) =>
      state.data && (['na_fila', 'importando'].includes(state.data.status) || isReading(state.data)) ? 1500 : false,
  })
  const ready = repo.data?.status === 'pronto'
  const commits = useQuery({
    queryKey: ['commits', id],
    queryFn: () => api.commits(id),
    enabled: ready,
  })

  const error = repo.error ?? commits.error
  return (
    <>
      <header className="topbar">
        <Wordmark />
        {repo.data && (
          <a href={`https://github.com/${repo.data.dono}/${repo.data.nome}`} target="_blank" rel="noreferrer">
            {repo.data.dono}/{repo.data.nome} <ExternalLink aria-hidden="true" />
          </a>
        )}
      </header>
      <main className="page">
        {error ? (
          <Notice title="Não foi possível abrir este repositório">
            {error.message} <Link to="/">Ver todos os repositórios</Link>
          </Notice>
        ) : repo.data && !ready ? (
          <Notice title={repo.data.status === 'erro' ? 'A importação falhou' : 'Importando o histórico'}>
            {repo.data.erro ?? 'A página abre sozinha quando terminar.'}
          </Notice>
        ) : repo.data && commits.data ? (
          <TimeMachine key={id} repo={repo.data} commits={commits.data} />
        ) : (
          <div className="page-loading" aria-busy="true" aria-label="Carregando" />
        )}
      </main>
    </>
  )
}

function TimeMachine({ repo, commits }: { repo: Repo; commits: Commit[] }) {
  const [params, setParams] = useSearchParams()
  const [traveled] = useState(useLocation().state?.traveled === true)
  const last = commits.length - 1
  const [index, setIndex] = useState(() => {
    const found = commits.findIndex((c) => c.hash === params.get('commit'))
    return found < 0 ? last : found
  })
  const [file, setFile] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [answers, setAnswers] = useState<Answer[]>([])
  const [shown, setShown] = useState<number | null>(null)
  const [conversationSize, setConversationSize] = useState(0)
  const [focus, setFocus] = useState<Evidence | null>(null)
  const result = useRef<HTMLDivElement>(null)
  const commitPanel = useRef<HTMLDivElement>(null)
  const past = index < last && focus === null ? commits[index]! : null

  const files = useQuery({ queryKey: ['files', repo.id], queryFn: () => api.files(repo.id) })
  const fileCommits = useQuery({
    queryKey: ['commits', repo.id, file],
    queryFn: () => api.commits(repo.id, file!),
    enabled: file !== null,
  })
  const conversa = answers
    .slice(0, conversationSize)
    .slice(0, 3)
    .reverse()
    .map((a) => ({ pergunta: a.texto, resposta: a.resposta }))
  const ask = useMutation({
    mutationFn: (texto: string) =>
      api.ask(repo.id, { texto, arquivo: file, ate: past?.data ?? null, conversa }),
    onSuccess: (answer) => {
      setAnswers((previous) => [answer, ...previous])
      setConversationSize((size) => size + 1)
      setShown(answer.id)
      setFocus(null)
    },
  })

  const current = commits[index]!
  const answer = answers.find((a) => a.id === shown) ?? null
  const evidence = ask.isPending ? nothing : (answer?.evidencias ?? nothing)
  const cited = useMemo(() => new Set(evidence.map((e) => e.hash)), [evidence])
  const touched = useMemo(
    () => (file && fileCommits.data ? new Set(fileCommits.data.map((c) => c.hash)) : null),
    [file, fileCommits.data],
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      setParams(index === last ? {} : { commit: commits[index]!.hash }, { replace: true })
    }, 300)
    return () => clearTimeout(timer)
  }, [index, last, commits, setParams])

  useEffect(() => {
    if (!playing) return
    if (index >= last) {
      setPlaying(false)
      return
    }
    const timer = setTimeout(() => setIndex(index + 1), Math.max(60, Math.min(500, 9000 / commits.length)))
    return () => clearTimeout(timer)
  }, [playing, index, last, commits.length])

  function goTo(next: number) {
    setPlaying(false)
    setFocus(null)
    setIndex(Math.max(0, Math.min(last, next)))
  }

  function play() {
    if (!playing && index === last) setIndex(0)
    setFocus(null)
    setPlaying(!playing)
  }

  function openEvidence(item: Evidence) {
    const position = commits.findIndex((c) => c.hash === item.hash)
    if (position < 0) return
    setPlaying(false)
    setIndex(position)
    setFocus(item)
    scrollOnMobile(commitPanel)
  }

  function submit(text: string) {
    setPlaying(false)
    ask.mutate(text)
    scrollOnMobile(result)
  }

  function scrollOnMobile(target: RefObject<HTMLElement | null>) {
    if (!window.matchMedia('(max-width: 900px)').matches) return
    requestAnimationFrame(() => target.current?.scrollIntoView({ block: 'start' }))
  }

  return (
    <>
      <Moment
        commit={current}
        index={index}
        total={commits.length}
        playing={playing}
        onStep={(delta) => goTo(index + delta)}
        onPlay={play}
      />
      <Timeline
        commits={commits}
        index={index}
        onChange={goTo}
        cited={cited}
        touched={touched}
        scanning={ask.isPending}
        settled={traveled}
      />
      <div className="workbench">
        <div className="conversation">
          <AskPanel
            files={files.data ?? []}
            file={file}
            onFile={setFile}
            samples={answers.length === 0 && !ask.isPending ? samplesFor(repo.dono, repo.nome) : []}
            past={past}
            onPresent={() => goTo(last)}
            pending={ask.isPending}
            onAsk={submit}
            reading={isReading(repo) ? readingText(repo) : null}
            continuing={conversationSize > 0 && !ask.isPending}
            onRestart={() => setConversationSize(0)}
          />
          <div ref={result} className="result">
            {ask.isPending ? (
              <Searching question={ask.variables} />
            ) : ask.error ? (
              <Notice title="A pergunta não foi respondida">
                {ask.error.message}{' '}
                <button type="button" className="link" onClick={() => submit(ask.variables!)}>
                  Tentar de novo
                </button>
              </Notice>
            ) : (
              answer && (
                <AnswerView
                  key={answer.id}
                  answer={answer}
                  selected={focus && `${focus.hash}-${focus.citacao}`}
                  onEvidence={openEvidence}
                />
              )
            )}
          </div>
          {answers.length > 1 && !ask.isPending && (
            <div className="previous">
              <h3>Outras perguntas desta visita</h3>
              <ul>
                {answers
                  .filter((a) => a.id !== shown)
                  .map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          ask.reset()
                          setShown(a.id)
                          setFocus(null)
                        }}
                      >
                        {a.texto}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
        <div ref={commitPanel} className="commit-column">
          <CommitPanel repo={repo} hash={current.hash} evidence={evidence} focus={focus} file={file} />
        </div>
      </div>
    </>
  )
}
