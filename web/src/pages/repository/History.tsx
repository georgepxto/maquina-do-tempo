import { ChevronRight, Search } from 'lucide-react'
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { TrunkPicker } from '../../components/TrunkPicker'
import { formatDay, formatNumber, formatTime, plural, readingShare } from '../../lib/format'
import type { Commit } from '../../types'
import { useRepository } from './Repository'

const simple = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

export function History() {
  const { repo, commits, trunk, search, setSearch, selected } = useRepository()
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  const returning = (state as { back?: boolean } | null)?.back ? selected : null
  const [focus, setFocus] = useState(returning)
  const start = useRef(returning)

  // Voltar de um commit leva de novo para a linha dele.
  useLayoutEffect(() => {
    if (start.current !== null) document.getElementById(`commit-${start.current}`)?.scrollIntoView({ block: 'center' })
  }, [])

  const rings = useMemo(() => {
    const words = simple(search).split(/\s+/).filter(Boolean)
    return commits
      .map((commit, ring) => ({ ring, text: `${simple(commit.titulo)} ${commit.hash} ${formatDay(commit.data)}` }))
      .filter(({ text }) => words.every((word) => text.includes(word)))
      .map(({ ring }) => ring)
      .reverse()
  }, [commits, search])
  const lit = useMemo(() => (search.trim() ? rings : []), [rings, search])

  const days = useMemo(() => {
    const groups = new Map<string, number[]>()
    for (const ring of rings) {
      const day = formatDay(commits[ring]!.data)
      groups.set(day, [...(groups.get(day) ?? []), ring])
    }
    return [...groups]
  }, [rings, commits])

  const path = (ring: number) => `/repositorios/${repo.id}/commits/${commits[ring]!.hash}`
  const reveal = useCallback((ring: number) => {
    setFocus(ring)
    document.getElementById(`commit-${ring}`)?.scrollIntoView({ block: 'center' })
  }, [])

  return (
    <main className="history">
      <div className="history-side">
        <h1>Todos os commits</h1>
        <label className="search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={search}
            placeholder="Título, data ou código"
            aria-label="Procurar commit"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <p className="muted" role="status">
          {search.trim()
            ? `${plural(rings.length, 'commit encontrado', 'commits encontrados')} de ${formatNumber(commits.length)}`
            : plural(commits.length, 'commit, do mais novo ao mais antigo', 'commits, do mais novo ao mais antigo')}
        </p>
        <div className="history-list" onMouseLeave={() => setFocus(null)}>
          {days.map(([day, group]) => (
            <section key={day}>
              <h2>{day}</h2>
              <ul>
                {group.map((ring) => (
                  <Row
                    key={ring}
                    ring={ring}
                    commit={commits[ring]!}
                    path={path(ring)}
                    from={pathname}
                    focused={focus === ring}
                    onFocus={setFocus}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      <div className="history-trunk">
        <TrunkPicker
          repoId={repo.id}
          trunk={trunk}
          commits={commits}
          selected={focus}
          onSelect={reveal}
          onOpen={(ring) => navigate(path(ring), { state: { from: pathname } })}
          scene={{ lit, progress: readingShare(repo) }}
        />
      </div>
    </main>
  )
}

interface RowProps {
  ring: number
  commit: Commit
  path: string
  from: string
  focused: boolean
  onFocus: (ring: number) => void
}

/** Com `memo`, passar o mouse redesenha duas linhas, e não as centenas da lista. */
const Row = memo(function Row({ ring, commit, path, from, focused, onFocus }: RowProps) {
  return (
    <li>
      <Link
        id={`commit-${ring}`}
        to={path}
        state={{ from }}
        className={focused ? 'row is-focus' : 'row'}
        onMouseEnter={() => onFocus(ring)}
        onFocus={() => onFocus(ring)}
      >
        <span className="muted">{formatTime(commit.data)}</span>
        <span className="row-title">{commit.titulo}</span>
        <span className="muted row-count">
          +{formatNumber(commit.adicionadas)} −{formatNumber(commit.removidas)}
        </span>
        <ChevronRight aria-hidden="true" />
      </Link>
    </li>
  )
})
