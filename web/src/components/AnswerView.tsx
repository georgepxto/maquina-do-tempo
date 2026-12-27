import { BookOpen, CircleCheck, CircleHelp, CircleSlash, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { formatDay, shortHash } from '../lib/format'
import type { Answer, Evidence, Verdict } from '../types'
import { Mark } from './Mark'

const verdicts: Record<Verdict, { icon: LucideIcon; title: string; detail: string }> = {
  registrado: {
    icon: CircleCheck,
    title: 'Motivo registrado',
    detail: 'Alguém escreveu o porquê no histórico.',
  },
  pista: {
    icon: CircleHelp,
    title: 'Só uma pista',
    detail: 'Achei a mudança, mas não uma frase que diga o motivo.',
  },
  respondido: {
    icon: BookOpen,
    title: 'Respondido com o histórico',
    detail: 'Confira os commits usados.',
  },
  nao_encontrado: {
    icon: CircleSlash,
    title: 'Nada no histórico',
    detail: 'Tente citar o nome de um arquivo, função ou biblioteca.',
  },
}

interface Props {
  answer: Answer
  selected: string | null
  onEvidence: (evidence: Evidence) => void
}

export function AnswerView({ answer, selected, onEvidence }: Props) {
  const { icon: Icon, title, detail } = verdicts[answer.situacao]
  return (
    <article className={`answer is-${answer.situacao}`}>
      <h2>{answer.texto}</h2>
      <p className="verdict">
        <Icon aria-hidden="true" />
        <span>
          <strong>{title}.</strong>{' '}
          {answer.situacao === 'respondido' && answer.evidencias.length === 0
            ? 'Vem dos números e do README do projeto.'
            : detail}
        </span>
      </p>
      {answer.situacao !== 'nao_encontrado' && <AnswerText text={answer.resposta} />}
      {answer.evidencias.length > 0 && (
        <ol className="evidence">
          {answer.evidencias.map((evidence, i) => {
            const key = `${evidence.hash}-${evidence.citacao}`
            return (
              <li key={key} style={{ '--order': i } as CSSProperties}>
                <button type="button" aria-pressed={selected === key} onClick={() => onEvidence(evidence)}>
                  <q className={evidence.origem === 'diff' ? 'mono' : undefined}>{evidence.citacao.replace(/^[-+*•]\s+/, '')}</q>
                  <span className="evidence-source">
                    <span className="mono">{shortHash(evidence.hash)}</span> de {formatDay(evidence.data)},{' '}
                    {evidence.caminho ? <span className="mono">{evidence.caminho}</span> : 'na mensagem do commit'}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </article>
  )
}

function AnswerText({ text }: { text: string }) {
  const words = text.split(' ')
  return (
    <p className="answer-text">
      {words.map((word, i) => (
        <span key={i} style={{ '--at': i / words.length } as CSSProperties}>
          {word}{' '}
        </span>
      ))}
    </p>
  )
}

export function Searching({ question }: { question: string }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <article className="answer is-searching">
      <h2>{question}</h2>
      <p className="searching-status" role="status">
        <Mark busy />
        Lendo o histórico e conferindo as citações.
      </p>
      <p className="searching-time">
        {seconds < 25
          ? `${seconds} s. Costuma levar uns 10.`
          : `${seconds} s. A primeira pergunta demora mais, porque o modelo ainda está sendo carregado.`}
      </p>
    </article>
  )
}
