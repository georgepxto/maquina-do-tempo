import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { formatDay, formatLongDay } from '../lib/format'
import type { Commit } from '../types'

interface Props {
  commits: Commit[]
  index: number
  onChange: (index: number) => void
  cited: Set<string>
  touched: Set<string> | null
  scanning: boolean
  settled?: boolean
}

const LABEL_WIDTH = 84
const GROWTH_TIME = 1300

export function Timeline({ commits, index, onChange, cited, touched, scanning, settled = false }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [growing, setGrowing] = useState(!settled)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setGrowing(false), GROWTH_TIME)
    return () => clearTimeout(timer)
  }, [])

  const max = Math.max(1, ...commits.map((c) => c.total_linhas))
  const slot = width / Math.max(commits.length, 1)
  const current = commits[index]

  const labels: { text: string; left: number }[] = []
  let previousDay = ''
  commits.forEach((commit, i) => {
    const text = formatDay(commit.data)
    if (text === previousDay) return
    previousDay = text
    const left = Math.min(i * slot, width - LABEL_WIDTH)
    const last = labels.at(-1)
    if (!last || left - last.left >= LABEL_WIDTH + 12) labels.push({ text, left })
  })

  return (
    <div className="timeline" style={{ '--slot': `${slot}px` } as CSSProperties}>
      <div className={scanning ? 'bars is-scanning' : growing ? 'bars is-growing' : 'bars'} ref={ref}>
        {commits.map((commit, i) => {
          const classes = ['bar']
          if (i > index) classes.push('is-future')
          if (i === index) classes.push('is-current')
          if (cited.has(commit.hash)) classes.push('is-cited')
          if (touched && !touched.has(commit.hash)) classes.push('is-muted')
          return (
            <span
              key={commit.hash}
              className={classes.join(' ')}
              style={
                {
                  height: `${Math.max(2, (commit.total_linhas / max) * 100)}%`,
                  '--i': i / commits.length,
                } as CSSProperties
              }
            />
          )
        })}
        {width > 0 && (
          <span className="needle" style={{ transform: `translateX(${(index + 0.5) * slot}px)` }} />
        )}
        <input
          type="range"
          min={0}
          max={commits.length - 1}
          step={1}
          value={index}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label="Momento do projeto"
          aria-valuetext={
            current &&
            `Commit ${index + 1} de ${commits.length}, ${formatLongDay(current.data)}: ${current.titulo}`
          }
        />
      </div>
      <div className="timeline-days" aria-hidden="true">
        {labels.map((label) => (
          <span key={label.text} style={{ left: label.left }}>
            {label.text}
          </span>
        ))}
      </div>
    </div>
  )
}
