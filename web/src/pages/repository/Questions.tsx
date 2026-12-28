import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, FileSearch, Play, Square, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api } from '../../api'
import { Notice } from '../../components/Notice'
import { TrunkPicker } from '../../components/TrunkPicker'
import { Verdict } from '../../components/Verdict'
import { recorded } from '../../lib/access'
import { formatDay, formatNumber, isReading, readingShare, readingText, shortHash } from '../../lib/format'
import { samplesFor } from '../../lib/samples'
import { bringIntoView, isNarrow } from '../../lib/screen'
import type { Answer, Evidence } from '../../types'
import { growthStep } from './Arrival'
import { useRepository } from './Repository'

export function Questions() {
  const { repo, commits, limit, setLimit, setSelected, answers, answer, show, ask, continuing, restart } = useRepository()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const page = useRef<HTMLElement>(null)

  function submit(question: string) {
    if (question.length < 5) {
      setError('Escreva uma pergunta com pelo menos 5 letras.')
      return
    }
    setText('')
    setError('')
    setSelected(null)
    ask.mutate(question)
    if (isNarrow()) {
      // Fecha o teclado e mostra o tronco, com a busca correndo e a resposta logo abaixo.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      bringIntoView(page.current!.querySelector('.trunk-side'))
    }
  }

  // Uma pergunta escolhida na primeira página já chega sendo respondida.
  const { state, pathname } = useLocation()
  const navigate = useNavigate()
  const arrived = useRef((state as { ask?: string } | null)?.ask)
  useEffect(() => {
    const question = arrived.current
    if (!question) return
    arrived.current = undefined
    // Sem isto, recarregar a página perguntaria de novo.
    navigate(pathname, { replace: true, state: null })
    submit(question)
  })

  const fresh = !answer && !ask.isPending && !ask.error
  const others = answers.filter((a) => a.id !== answer?.id)
  const asked = ask.isPending ? ask.variables : answer?.texto

  return (
    <main className={fresh ? 'split questions is-fresh' : 'split questions'} ref={page}>
      <div className="side">
        <h1 className={fresh ? undefined : 'visually-hidden'}>O que você quer saber sobre este código?</h1>
        {!recorded && <form
          className="ask"
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            if (!ask.isPending) submit(text.trim())
          }}
        >
          <label htmlFor="question">{continuing ? 'Continue a conversa ou pergunte outra coisa' : 'Sua pergunta'}</label>
          <div className="ask-box">
            <textarea
              id="question"
              rows={2}
              maxLength={500}
              value={text}
              placeholder={continuing ? 'E antes disso?' : 'Por que mudou? Quando entrou? Como era antes?'}
              aria-describedby="question-error"
              aria-invalid={error !== ''}
              onChange={(event) => {
                setText(event.target.value)
                setError('')
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }
              }}
            />
            <div className="ask-row">
              <FileFilter />
              {limit !== null && (
                <span className="chip">
                  só até {formatDay(commits[limit]!.data)}
                  <button type="button" aria-label="Voltar a usar o histórico inteiro" onClick={() => setLimit(null)}>
                    <X />
                  </button>
                </span>
              )}
              <button type="submit" className="primary" disabled={ask.isPending}>
                Perguntar
              </button>
            </div>
          </div>
          <p id="question-error" className="field-error" aria-live="polite">
            {error}
          </p>
          {isReading(repo) && (
            <p className="note">{readingText(repo)} Já dá para perguntar, mas a resposta pode sair incompleta.</p>
          )}
        </form>}

        {recorded && fresh && <Recorded asked={asked} onAsk={submit} />}
        {!recorded && fresh && (
          <div className="others samples">
            <h2>Experimente</h2>
            {samplesFor(repo.dono, repo.nome).map((sample) => (
              <button key={sample} type="button" onClick={() => submit(sample)}>
                {sample}
              </button>
            ))}
          </div>
        )}

        <div className="result">
          {ask.isPending ? (
            <Searching question={ask.variables} total={commits.length} />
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

        {!recorded && !ask.isPending && continuing && (
          <p className="note memory">
            A IA lembra das últimas perguntas.{' '}
            <button type="button" className="link" onClick={restart}>
              Mudar de assunto
            </button>
          </p>
        )}
        {recorded && !fresh && <Recorded asked={asked} onAsk={submit} />}
        {!recorded && !ask.isPending && others.length > 0 && (
          <div className="others">
            <h2>Outras perguntas desta visita</h2>
            {others.map((a) => (
              <button key={a.id} type="button" onClick={() => show(a.id)}>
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

/** No site sem IA, a pessoa escolhe entre as perguntas que ela já respondeu. */
function Recorded({ asked, onAsk }: { asked: string | undefined; onAsk: (question: string) => void }) {
  const { repo } = useRepository()
  const recording = useQuery({ queryKey: ['recording', repo.id], queryFn: () => api.recording(repo.id) })
  const { gravado_em: day, respostas = [] } = recording.data ?? {}
  return (
    <>
      <div className="others samples">
        <h2>{asked ? 'Outras perguntas' : 'Escolha uma pergunta'}</h2>
        {respostas
          .filter((a) => a.texto !== asked)
          .map((a) => (
            <button key={a.id} type="button" onClick={() => onAsk(a.texto)}>
              {a.texto}
            </button>
          ))}
      </div>
      {recording.error && <p className="note recorded">{recording.error.message}</p>}
      {recording.data && (
        <p className="note recorded">
          {day ? `Respostas dadas pela IA em ${formatDay(`${day}T12:00`)} e gravadas.` : 'As respostas ainda não foram gravadas.'}{' '}
          Para perguntar o que quiser,{' '}
          <a href="https://github.com/georgepxto/maquina-do-tempo#rodar-no-windows" target="_blank" rel="noreferrer">
            rode o projeto no seu computador
          </a>
          .
        </p>
      )}
    </>
  )
}

function FileFilter() {
  const { repo, file, setFile } = useRepository()
  const files = useQuery({ queryKey: ['files', repo.id], queryFn: () => api.files(repo.id) })
  const [text, setText] = useState('')

  if (file) {
    return (
      <span className="chip" title={file}>
        <span className="chip-text">só em {file.slice(file.lastIndexOf('/') + 1)}</span>
        <button
          type="button"
          aria-label="Voltar a procurar em todos os arquivos"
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
        placeholder="Filtrar arquivo"
        aria-label="Procurar só em um arquivo"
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

function Searching({ question, total }: { question: string; total: number }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <>
      <h2 className="asked">{question}</h2>
      <p className="searching" role="status">
        {recorded ? 'Abrindo a resposta' : `Procurando em ${formatNumber(total)} commits`}
      </p>
      {!recorded && (
        <p className="muted">
          {seconds < 25
            ? `${seconds} s. Costuma levar uns 10.`
            : `${seconds} s. A primeira pergunta demora mais, porque o modelo ainda está sendo carregado.`}
        </p>
      )}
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
      <h2 className="asked">{answer.texto}</h2>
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
                <ChevronRight aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      )}
    </article>
  )
}

function TrunkSide() {
  const { repo, commits, trunk, selected, setSelected, limit, setLimit, answer, ask } = useRepository()
  const last = commits.length - 1
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [frame, setFrame] = useState<number | null>(null)
  const playing = frame !== null

  const cited = useMemo(() => {
    const hashes = new Set(answer?.evidencias.map((e) => e.hash))
    return commits.flatMap((commit, k) => (hashes.has(commit.hash) ? [k] : []))
  }, [answer, commits])
  const labels = useMemo(() => cited.map((ring) => ({ ring, text: formatDay(commits[ring]!.data) })), [cited, commits])

  useEffect(() => {
    if (frame === null) return
    const timer = setTimeout(
      () => setFrame(frame < last ? frame + 1 : null),
      frame < last ? growthStep(commits.length) : 700,
    )
    return () => clearTimeout(timer)
  }, [frame, last, commits.length])

  const open = (ring: number) =>
    navigate(`/repositorios/${repo.id}/commits/${commits[ring]!.hash}`, { state: { from: pathname } })
  const shown = frame ?? selected ?? last
  const commit = commits[shown]!

  return (
    <div className="trunk-side">
      <TrunkPicker
        repoId={repo.id}
        trunk={trunk}
        commits={commits}
        selected={selected}
        onSelect={setSelected}
        onOpen={open}
        disabled={playing}
        scene={{
          lit: cited,
          labels: playing ? [] : labels,
          until: frame ?? limit ?? last,
          growing: playing,
          scanning: ask.isPending,
          progress: readingShare(repo),
        }}
      />
      <div className="scrub">
        <button type="button" className="link" disabled={last === 0} onClick={() => setFrame(playing ? null : 0)}>
          {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
          {playing ? 'Parar' : 'Ver crescer'}
        </button>
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={shown}
          disabled={last === 0}
          onChange={(event) => {
            setFrame(null)
            setSelected(Number(event.target.value))
          }}
          aria-label="Escolher um commit"
          aria-valuetext={`Commit ${shown + 1} de ${commits.length}, ${formatDay(commit.data)}: ${commit.titulo}`}
        />
      </div>
      <section className="picked" aria-label="Commit escolhido">
        {selected === null && !playing ? (
          <p className="picked-hint">
            Cada anel é um commit: o centro é o primeiro e a borda é o de hoje. Escolha um anel para ver o que mudou.
          </p>
        ) : (
          <>
            <div className="picked-step">
              <button
                type="button"
                className="icon-button"
                aria-label="Commit anterior"
                disabled={playing || shown === 0}
                onClick={() => setSelected(shown - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Próximo commit"
                disabled={playing || shown === last}
                onClick={() => setSelected(shown + 1)}
              >
                <ChevronRight />
              </button>
            </div>
            <div className="picked-text">
              <strong>{formatDay(commit.data)}</strong>
              <span title={commit.titulo}>{commit.titulo}</span>
            </div>
            <div className="picked-actions">
              {!recorded && (
                <button
                  type="button"
                  className="secondary"
                  disabled={playing || shown === last || limit === shown}
                  onClick={() => setLimit(shown)}
                >
                  {limit === shown ? 'Perguntando até aqui' : 'Perguntar até aqui'}
                </button>
              )}
              <button type="button" className="primary" disabled={playing} onClick={() => open(shown)}>
                Abrir commit
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
