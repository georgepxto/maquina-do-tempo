import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { dateParts, formatNumber, formatTime } from '../lib/format'
import type { Commit } from '../types'

interface Props {
  commit: Commit
  index: number
  total: number
  playing: boolean
  onStep: (delta: number) => void
  onPlay: () => void
}

export function Moment({ commit, index, total, playing, onStep, onPlay }: Props) {
  const { day, month, year } = dateParts(commit.data)
  return (
    <section className="moment" aria-label="Momento selecionado">
      <time className="moment-date" dateTime={commit.data}>
        <span>
          {day} {month}
        </span>
        <span className="moment-year">{year}</span>
      </time>
      <div className="moment-info">
        <h1>{commit.titulo}</h1>
        <p className="moment-stats">
          <span>
            {commit.autor}, às {formatTime(commit.data)}
          </span>
          <span>{formatNumber(commit.total_linhas)} linhas no projeto</span>
          <span className="added">+{formatNumber(commit.adicionadas)}</span>
          <span className="removed">−{formatNumber(commit.removidas)}</span>
        </p>
      </div>
      <div className="moment-controls">
        <button type="button" className="icon-button" onClick={() => onStep(-1)} disabled={index === 0} aria-label="Commit anterior">
          <ChevronLeft />
        </button>
        <button type="button" className="icon-button" onClick={onPlay} aria-label={playing ? 'Pausar' : 'Reproduzir a evolução'}>
          {playing ? <Pause /> : <Play />}
        </button>
        <button type="button" className="icon-button" onClick={() => onStep(1)} disabled={index === total - 1} aria-label="Próximo commit">
          <ChevronRight />
        </button>
        <span className="moment-position">
          {index + 1} de {total}
        </span>
      </div>
    </section>
  )
}
