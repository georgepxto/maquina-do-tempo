import { FileSearch, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { formatDay } from '../lib/format'
import type { Commit, RepoFile } from '../types'

interface Props {
  files: RepoFile[]
  file: string | null
  onFile: (file: string | null) => void
  samples: string[]
  past: Commit | null
  onPresent: () => void
  pending: boolean
  onAsk: (text: string) => void
  reading: string | null
  continuing: boolean
  onRestart: () => void
}

export function AskPanel({ files, file, onFile, samples, past, onPresent, pending, onAsk, reading, continuing, onRestart }: Props) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [fileText, setFileText] = useState('')

  function submit(event: FormEvent) {
    event.preventDefault()
    const question = text.trim()
    if (question.length < 5) {
      setError('Escreva uma pergunta com pelo menos 5 letras.')
      return
    }
    onAsk(question)
  }

  function changeFile(value: string) {
    setFileText(value)
    if (files.some((f) => f.caminho === value)) onFile(value)
  }

  return (
    <form className="ask" onSubmit={submit}>
      <label htmlFor="question">Pergunte ao histórico</label>
      <textarea
        id="question"
        rows={2}
        maxLength={500}
        value={text}
        placeholder={
          continuing ? 'Continue a conversa, como em "e antes disso?"' : 'Por que mudou, quando entrou, como era antes'
        }
        aria-describedby="question-error"
        aria-invalid={error !== ''}
        onChange={(event) => {
          setText(event.target.value)
          setError('')
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (!pending) event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      <p id="question-error" className="field-error" aria-live="polite">
        {error}
      </p>

      <div className="ask-row">
        {file ? (
          <span className="chip">
            <span className="mono">{file}</span>
            <button
              type="button"
              aria-label="Tirar o filtro de arquivo"
              onClick={() => {
                setFileText('')
                onFile(null)
              }}
            >
              <X />
            </button>
          </span>
        ) : (
          <span className="file-filter">
            <FileSearch aria-hidden="true" />
            <input
              list="files"
              value={fileText}
              onChange={(event) => changeFile(event.target.value)}
              placeholder="Todos os arquivos"
              aria-label="Filtrar por arquivo"
              autoComplete="off"
              spellCheck={false}
            />
            <datalist id="files">
              {files.map((f) => (
                <option key={f.caminho} value={f.caminho}>
                  {f.existe ? '' : 'removido'}
                </option>
              ))}
            </datalist>
          </span>
        )}
        <button type="submit" className="primary" disabled={pending}>
          {pending ? 'Procurando' : 'Perguntar'}
        </button>
      </div>

      {reading && (
        <p className="past-note">{reading} Você já pode perguntar, mas a resposta pode sair incompleta.</p>
      )}

      {past && (
        <p className="past-note">
          A resposta vai usar só o que existia até {formatDay(past.data)}.{' '}
          <button type="button" className="link" onClick={onPresent}>
            Voltar ao presente
          </button>
        </p>
      )}

      {continuing && (
        <p className="past-note">
          A pergunta continua a conversa.{' '}
          <button type="button" className="link" onClick={onRestart}>
            Começar outra
          </button>
        </p>
      )}

      {samples.length > 0 && (
        <ul className="samples" aria-label="Perguntas de exemplo">
          {samples.map((sample) => (
            <li key={sample}>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setText(sample)
                  setError('')
                  onAsk(sample)
                }}
              >
                {sample}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
