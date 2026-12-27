import { useEffect, useMemo, useRef, useState } from 'react'
import { isQuoted, parseDiff } from '../lib/diff'
import { formatNumber } from '../lib/format'
import type { Change } from '../types'

const LIMIT = 300

export function DiffView({ change, quotes }: { change: Change; quotes: string[] }) {
  const [all, setAll] = useState(false)
  const quotedLine = useRef<HTMLTableRowElement>(null)
  const lines = useMemo(() => parseDiff(change.diff ?? ''), [change.diff])
  const quoted = useMemo(() => lines.map((line) => quotes.length > 0 && isQuoted(line.text, quotes)), [lines, quotes])
  const firstQuoted = quoted.indexOf(true)
  const visible = all || firstQuoted >= LIMIT ? lines : lines.slice(0, LIMIT)

  useEffect(() => {
    const row = quotedLine.current
    const box = row?.closest('.diff')
    if (row && box) box.scrollTop = row.offsetTop - box.clientHeight / 3
  }, [firstQuoted, change])

  if (change.diff === null) return <p className="diff-empty">Arquivo binário, sem diferença de texto para mostrar.</p>
  if (lines.length === 0) return <p className="diff-empty">O conteúdo não mudou.</p>

  return (
    <>
      <div className="diff" tabIndex={0} role="region" aria-label={`Diferença em ${change.caminho}`}>
        <table>
          <tbody>
            {visible.map((line, i) => (
              <tr
                key={i}
                ref={i === firstQuoted ? quotedLine : undefined}
                className={quoted[i] ? `${line.kind} is-quoted` : line.kind}
              >
                <td className="line-number">{line.kind === 'hunk' ? '' : line.before}</td>
                <td className="line-number">{line.kind === 'hunk' ? '' : line.after}</td>
                <td className="line-sign">{line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ''}</td>
                <td className="line-text">{line.text || ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visible.length < lines.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Mostrar as outras {formatNumber(lines.length - visible.length)} linhas
        </button>
      )}
    </>
  )
}
