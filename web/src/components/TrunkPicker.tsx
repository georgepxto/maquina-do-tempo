import { useState, type KeyboardEvent, type MouseEvent } from 'react'
import { formatDay, formatNumber } from '../lib/format'
import type { Scene } from '../lib/stage'
import { ringAt, type Trunk } from '../lib/trunk'
import type { Commit } from '../types'
import { useStage, useTrunkSlot } from './Stage'

interface Props {
  repoId: number
  trunk: Trunk
  commits: Commit[]
  scene: Omit<Scene, 'trunk' | 'view' | 'focus'>
  selected: number | null
  onSelect: (ring: number) => void
  onOpen: (ring: number) => void
  disabled?: boolean
}

/** O tronco com o mouse: passar mostra o commit, clicar escolhe, clicar duas vezes abre. */
export function TrunkPicker({ repoId, trunk, commits, scene, selected, onSelect, onOpen, disabled = false }: Props) {
  const stage = useStage()
  const [hover, setHover] = useState<{ ring: number; x: number; y: number; left: boolean } | null>(null)
  const slot = useTrunkSlot<HTMLButtonElement>(repoId, {
    ...scene,
    trunk,
    view: 'whole',
    focus: disabled ? null : (hover?.ring ?? selected),
  })

  const pointed = (event: MouseEvent) => {
    const point = stage.locate(repoId, event.clientX, event.clientY)
    const ring = point ? ringAt(trunk, point.x, point.y) : -1
    return ring < 0 ? null : ring
  }

  function move(event: MouseEvent<HTMLButtonElement>) {
    const ring = pointed(event)
    if (ring === null) return setHover(null)
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    setHover({ ring, x, y: event.clientY - box.top, left: x > box.width / 2 })
  }

  function keys(event: KeyboardEvent) {
    const delta = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key]
    if (!delta) return
    event.preventDefault()
    onSelect(Math.max(0, Math.min(commits.length - 1, (selected ?? commits.length - 1) + delta)))
  }

  const current = selected === null ? null : commits[selected]!
  const pointedCommit = hover && commits[hover.ring]
  return (
    <div className="picker">
      <button
        type="button"
        ref={slot}
        className="trunk-slot"
        disabled={disabled}
        aria-label={
          current
            ? `Commit escolhido: ${formatDay(current.data)}, ${current.titulo}. Setas trocam, Enter abre.`
            : `Histórico com ${formatNumber(commits.length)} commits. Use as setas para escolher um.`
        }
        onMouseMove={move}
        onMouseLeave={() => setHover(null)}
        onKeyDown={keys}
        onDoubleClick={(event) => {
          const ring = pointed(event)
          if (ring !== null) onOpen(selected ?? ring)
        }}
        onClick={(event) => {
          if (event.detail === 0) return onOpen(selected ?? commits.length - 1)
          const ring = pointed(event)
          if (ring !== null && event.detail === 1) onSelect(ring)
        }}
      />
      {pointedCommit && !disabled && (
        <p className={hover.left ? 'tooltip is-left' : 'tooltip'} style={{ left: hover.x, top: hover.y }} aria-hidden="true">
          <strong>{formatDay(pointedCommit.data)}</strong>
          <span>{pointedCommit.titulo}</span>
        </p>
      )}
    </div>
  )
}
