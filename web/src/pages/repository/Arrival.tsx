import { useEffect, useMemo, useState } from 'react'
import { TrunkSlot } from '../../components/Stage'
import { formatDay, formatNumber } from '../../lib/format'
import { prefersStillness } from '../../lib/motion'
import { trunkOf } from '../../lib/trunk'
import type { Commit, Repo } from '../../types'

export const growthStep = (total: number) => Math.max(18, Math.min(220, 6500 / total))

export function Waiting({ repo }: { repo: Repo }) {
  return (
    <main className="split">
      <div className="side arrival">
        <h1 role="status">{repo.status === 'na_fila' ? 'Na fila para importar' : 'Baixando o histórico'}</h1>
        <p className="lead">
          {repo.dono}/{repo.nome} está vindo do GitHub. Quando chegar, cada commit vira um anel.
        </p>
      </div>
      <div className="trunk-side">
        <div className="trunk-slot seed" aria-hidden="true">
          <span />
        </div>
      </div>
    </main>
  )
}

export function Growing({ repo, commits, onDone }: { repo: Repo; commits: Commit[]; onDone: () => void }) {
  const [index, setIndex] = useState(0)
  const last = commits.length - 1
  const trunk = useMemo(() => trunkOf(repo, commits), [repo, commits])
  const commit = commits[index]!

  useEffect(() => {
    if (prefersStillness()) return onDone()
    const timer =
      index < last ? setTimeout(() => setIndex(index + 1), growthStep(commits.length)) : setTimeout(onDone, 900)
    return () => clearTimeout(timer)
  }, [index, last, commits.length, onDone])

  return (
    <main className="split">
      <div className="side arrival">
        <h1>O tronco está crescendo</h1>
        <p className="lead">Cada commit vira um anel, do mais antigo ao mais novo.</p>
        <p className="big-date">{formatDay(commit.data)}</p>
        <p className="arrival-title">{commit.titulo}</p>
        <p className="muted">
          {formatNumber(index + 1)} de {formatNumber(commits.length)} commits
        </p>
        <button type="button" className="secondary" onClick={onDone}>
          Pular
        </button>
      </div>
      <div className="trunk-side">
        <TrunkSlot repoId={repo.id} className="trunk-slot" scene={{ trunk, view: 'whole', until: index, growing: true }} />
      </div>
    </main>
  )
}
