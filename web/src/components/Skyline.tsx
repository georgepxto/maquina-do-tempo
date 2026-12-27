import type { CSSProperties } from 'react'
import type { Commit } from '../types'

export function Skyline({ commits }: { commits: Commit[] }) {
  const max = Math.max(1, ...commits.map((c) => c.total_linhas))
  return (
    <svg
      className="skyline"
      viewBox={`0 0 ${Math.max(commits.length, 1)} 100`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {commits.map((commit, i) => {
        const height = Math.max(3, (commit.total_linhas / max) * 100)
        return (
          <rect
            key={commit.hash}
            x={i + 0.1}
            y={100 - height}
            width={0.8}
            height={height}
            style={{ '--i': i / commits.length } as CSSProperties}
          />
        )
      })}
    </svg>
  )
}
