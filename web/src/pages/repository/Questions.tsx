import { useQuery } from '@tanstack/react-query'
import { FileSearch, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api } from '../../api'
import { Notice } from '../../components/Notice'
import { useStage, useTrunkSlot } from '../../components/Stage'
import { Verdict } from '../../components/Verdict'
import { formatDay, formatNumber, isReading, readingShare, readingText, shortHash } from '../../lib/format'
import { samplesFor } from '../../lib/samples'
import { ringAt } from '../../lib/trunk'
import type { Answer, Evidence } from '../../types'
import { growthStep } from './Arrival'
import { useRepository } from './Repository'

export function Questions() {
  const { repo, commits, index, setIndex, answers, answer, show, ask, continuing, restart } = useRepository()
  const last = commits.length - 1
  const [text, setText] = useState(answer?.texto ?? '')
  const [error, setError] = useState('')
  const result = useRef<HTMLDivElement>(null)
  const past = index < last ? commits[index]! : null

  function submit(question: string) {
    if (question.length < 5) {
      setError('Escreva uma pergunta com pelo menos 5 letras.')
      return
    }
    setText(question)
    ask.mutate(question)
    if (window.matchMedia('(max-width: 900px)').matches) {
      requestAnimationFrame(() => result.current?.scrollIntoView({ block: 'start' }))
    }
  }

  const others = answers.filter((a) => a.id !== answer?.id)
  const samples = answers.length === 0 ? samplesFor(repo.dono, repo.nome).filter((sample) => sample !== text) : []

  return (
    <main className="split">
      <div className="side">
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            submit(text.trim())
          }}
        >
          <label htmlFor="question">Pergunte ao tronco</label>
          <textarea
            id="question"
            className={text.length > 70 ? 'question is-long' : 'question'}
            rows={2}
            maxLength={500}
            value={text}
            placeholder={continuing ? 'E antes disso?' : 'Por que, quando ou como mudou?'}
            aria-describedby="question-error"
            aria-invalid={error !== ''}
            onFocus={(event) => {
              if (text && text === answer?.texto) event.currentTarget.select()
            }}
            onChange={(event) => {
              setText(event.target.value)
              setError('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (!ask.isPending) event.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <p id="question-error" className="field-error" aria-live="polite">
            {error}
          </p>
          <div className="ask-row">
            <button type="submit" className="primary" disabled={ask.isPending}>
              Perguntar
            </button>
            <FileFilter />
          </div>
          {isReading(repo) && (
            <p className="note">{readingText(repo)} Já dá para perguntar, mas a resposta pode sair incompleta.</p>
          )}
          {past && (
            <p className="note">
              A resposta vai usar só o que existia até {formatDay(past.data)}.{' '}
              <button type="button" className="link" onClick={() => setIndex(last)}>
                Voltar ao presente
              </button>
            </p>
          )}
          {continuing && (
            <p className="note">
              A próxima pergunta continua a conversa.{' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  restart()
                  setText('')
                }}
              >
                Começar outra
              </button>
            </p>
          )}
        </form>

        <div ref={result} className="result">
          {ask.isPending ? (
            <Searching total={commits.length} />
          ) : ask.error ? (
            <Notice title="A pergunta não foi respondida">
              {ask.error.message}{' '}
              <button type="button" className="link" onClick={() => submit(ask.variables!)}>
                Tentar de novo
              </button>
            </Notice>
          ) : (
            answer && <AnswerView key={answer.id} answer={answer} />
          )}
        </div>

        {!ask.isPending && (samples.length > 0 || others.length > 0) && (
          <div className="others">
            {others.length > 0 && <h2>Outras perguntas desta visita</h2>}
            {samples.map((sample) => (
              <button key={sample} type="button" onClick={() => submit(sample)}>
                {sample}
              </button>
            ))}
            {others.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  show(a.id)
                  setText(a.texto)
                }}
              >
                {a.texto}
              </button>
            ))}
          </div>
        )}
      </div>
      <TrunkSide />
    </main>
  )
}

function FileFilter() {
  const { repo, file, setFile } = useRepository()
  const files = useQuery({ queryKey: ['files', repo.id], queryFn: () => api.files(repo.id) })
  const [text, setText] = useState('')

  if (file) {
    return (
      <span className="chip">
        <span className="mono">{file}</span>
        <button
          type="button"
          aria-label="Tirar o filtro de arquivo"
          onClick={() => {
            setText('')
            setFile(null)
          }}
        >
          <X />
        </button>
      </span>
    )
  }
  return (
    <span className="file-filter">
      <FileSearch aria-hidden="true" />
      <input
        list="files"
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          if (files.data?.some((f) => f.caminho === event.target.value)) setFile(event.target.value)
        }}
        placeholder="Todos os arquivos"
        aria-label="Filtrar por arquivo"
        autoComplete="off"
        spellCheck={false}
      />
      <datalist id="files">
        {files.data?.map((f) => (
          <option key={f.caminho} value={f.caminho}>
            {f.existe ? '' : 'removido'}
          </option>
        ))}
      </datalist>
    </span>
  )
}

function Searching({ total }: { total: number }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <>
      <p className="searching" role="status">
        Percorrendo {formatNumber(total)} anéis, de hoje até a origem
      </p>
      <p className="muted">
        {seconds < 25
          ? `${seconds} s. Costuma levar uns 10.`
          : `${seconds} s. A primeira pergunta demora mais, porque o modelo ainda está sendo carregado.`}
      </p>
    </>
  )
}

function AnswerView({ answer }: { answer: Answer }) {
  const { repo } = useRepository()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const open = (evidence: Evidence) =>
    navigate(`/repositorios/${repo.id}/commits/${evidence.hash}`, { state: { from: pathname, path: evidence.caminho } })

  return (
    <article className="answer">
      <p className="answer-text">
        {answer.situacao === 'nao_encontrado' ? 'Não achei nada sobre isso no histórico.' : answer.resposta}
      </p>
      <Verdict answer={answer} />
      {answer.evidencias.length > 0 && (
        <ol className="evidence" aria-label="Provas">
          {answer.evidencias.map((evidence) => (
            <li key={`${evidence.hash}-${evidence.citacao}`}>
              <button type="button" onClick={() => open(evidence)}>
                <span className="evidence-day">{formatDay(evidence.data)}</span>
                <span>
                  <q className={evidence.origem === 'diff' ? 'mono' : undefined}>
                    {evidence.citacao.replace(/^[-+*•]\s+/, '')}
                  </q>
                  <span className="muted">
                    <span className="mono">{shortHash(evidence.hash)}</span>,{' '}
                    {evidence.caminho ? <span className="mono">{evidence.caminho}</span> : 'na mensagem do commit'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </article>
  )
}

function TrunkSide() {
  const { repo, commits, trunk, index, setIndex, answer, ask } = useRepository()
  const last = commits.length - 1
  const stage = useStage()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [hover, setHover] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)

  const cited = useMemo(() => {
    const hashes = new Set(answer?.evidencias.map((e) => e.hash))
    return commits.flatMap((commit, k) => (hashes.has(commit.hash) ? [k] : []))
  }, [answer, commits])
  const labels = useMemo(
    () => cited.map((ring) => ({ ring, text: formatDay(commits[ring]!.data) })),
    [cited, commits],
  )

  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(
      () => (index < last ? setIndex(index + 1) : setPlaying(false)),
      index < last ? growthStep(commits.length) : 700,
    )
    return () => clearTimeout(timer)
  }, [playing, index, last, commits.length, setIndex])

  // Sair no meio da reprodução não pode deixar as próximas perguntas presas ao passado.
  const interrupted = useRef(false)
  interrupted.current = playing
  useEffect(
    () => () => {
      if (interrupted.current) setIndex(last)
    },
    [last, setIndex],
  )

  const slot = useTrunkSlot<HTMLButtonElement>(repo.id, {
    trunk,
    view: 'whole',
    lit: cited,
    labels: playing ? [] : labels,
    focus: playing ? null : (hover ?? (index < last ? index : null)),
    until: index,
    growing: playing,
    scanning: ask.isPending,
    progress: readingShare(repo),
  })

  const selected = playing ? index : Math.min(hover ?? index, last)
  const commit = commits[selected]!
  const open = (ring: number) =>
    navigate(`/repositorios/${repo.id}/commits/${commits[ring]!.hash}`, { state: { from: pathname } })
  const pointed = (event: MouseEvent) => {
    const point = stage.locate(repo.id, event.clientX, event.clientY)
    const ring = point ? ringAt(trunk, point.x, point.y) : -1
    return ring < 0 ? null : ring
  }

  return (
    <div className="trunk-side">
      <button
        type="button"
        ref={slot}
        className="trunk-slot"
        disabled={playing}
        aria-label={`Tronco com ${formatNumber(commits.length)} anéis. Abrir o anel de ${formatDay(commit.data)}`}
        onMouseMove={(event) => !playing && setHover(pointed(event))}
        onMouseLeave={() => setHover(null)}
        onClick={(event) => {
          const ring = event.detail > 0 ? pointed(event) : index
          if (ring !== null) open(ring)
        }}
      />
      <div className="moment">
        <button
          type="button"
          className="secondary"
          disabled={last === 0}
          onClick={() => {
            setIndex(playing ? last : 0)
            setPlaying(!playing)
          }}
        >
          {playing ? 'Parar' : 'Ver crescer'}
        </button>
        <strong>{formatDay(commit.data)}</strong>
        <span className="moment-title">{commit.titulo}</span>
        <span className="muted">
          anel {formatNumber(selected + 1)} de {formatNumber(commits.length)}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={index}
        disabled={last === 0}
        onChange={(event) => {
          setPlaying(false)
          setIndex(Number(event.target.value))
        }}
        aria-label="Voltar no tempo"
        aria-valuetext={`Anel ${index + 1} de ${commits.length}, ${formatDay(commits[index]!.data)}: ${commits[index]!.titulo}`}
      />
    </div>
  )
}
