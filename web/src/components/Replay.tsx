import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { prefersStillness } from '../lib/motion'
import { useTravel } from '../lib/travel'
import type { Commit, Repo } from '../types'
import { DateReel } from './DateReel'
import { Timeline } from './Timeline'

const START_DELAY = 1100
const DURATION = 3200
const none = new Set<string>()

export function Replay({ repo }: { repo: Repo }) {
  const commits = useQuery({ queryKey: ['commits', repo.id], queryFn: () => api.commits(repo.id) })
  if (!commits.data?.length) return <div className="replay is-loading" />
  return <Rewind key={repo.id} repo={repo} commits={commits.data} />
}

function biggestChange(commits: Commit[]) {
  let best = 0
  commits.forEach((commit, i) => {
    const size = (c: Commit) => c.adicionadas + c.removidas
    if (i > 0 && (best === 0 || size(commit) > size(commits[best]!))) best = i
  })
  return best
}

function Rewind({ repo, commits }: { repo: Repo; commits: Commit[] }) {
  const last = commits.length - 1
  const target = useMemo(() => biggestChange(commits), [commits])
  const [index, setIndex] = useState(() => (prefersStillness() ? target : last))
  const touched = useRef(false)
  const section = useRef<HTMLElement>(null)
  const travel = useTravel()
  const client = useQueryClient()

  useEffect(() => {
    if (prefersStillness()) return
    let frame = 0
    let start = 0
    const step = (now: number) => {
      if (touched.current) return
      start ||= now
      const progress = Math.min(1, (now - start) / DURATION)
      const eased = progress < 0.5 ? 2 * progress ** 2 : 1 - (-2 * progress + 2) ** 2 / 2
      setIndex(Math.round(last + (target - last) * eased))
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    const timer = setTimeout(() => (frame = requestAnimationFrame(step)), START_DELAY)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [last, target])

  const commit = commits[index]!
  const path = `/repositorios/${repo.id}?commit=${commit.hash}`
  return (
    <section ref={section} className="replay" aria-label={`Evolução de ${repo.nome}`}>
      <div className="replay-head">
        <DateReel iso={commit.data} />
        <div className="replay-info">
          <p className="replay-title">{commit.titulo}</p>
          <Link
            to={path}
            onClick={(event) => {
              client.setQueryData(['repo', repo.id], repo)
              travel(event, path, '.moment', section.current?.querySelector('.bars'))
            }}
          >
            Abrir {repo.nome} neste dia
          </Link>
        </div>
      </div>
      <Timeline
        commits={commits}
        index={index}
        onChange={(next) => {
          touched.current = true
          setIndex(next)
        }}
        cited={none}
        touched={null}
        scanning={false}
      />
    </section>
  )
}
