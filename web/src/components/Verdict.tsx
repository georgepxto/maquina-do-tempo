import { BookOpen, CircleCheck, CircleHelp, CircleSlash, type LucideIcon } from 'lucide-react'
import type { Answer, Verdict as Kind } from '../types'

const verdicts: Record<Kind, { icon: LucideIcon; title: string; detail: string }> = {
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

export function Verdict({ answer }: { answer: Answer }) {
  const { icon: Icon, title, detail } = verdicts[answer.situacao]
  const fromNumbers = answer.situacao === 'respondido' && answer.evidencias.length === 0
  return (
    <p className={`verdict is-${answer.situacao}`}>
      <Icon aria-hidden="true" />
      <span>
        <strong>{title}.</strong> {fromNumbers ? 'Vem dos números e do README do projeto.' : detail}
      </span>
    </p>
  )
}
