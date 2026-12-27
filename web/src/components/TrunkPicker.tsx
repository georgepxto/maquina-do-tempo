import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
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

/**
 * Com o mouse, passar mostra o commit, clicar escolhe e clicar duas vezes abre.
 * Com o dedo, tocar escolhe, e arrastar para os lados percorre os anéis até soltar.
 */
export function TrunkPicker({ repoId, trunk, commits, scene, selected, onSelect, onOpen, disabled = false }: Props) {
  const stage = useStage()
  const [hover, setHover] = useState<{ ring: number; x: number; y: number; side: 'left' | 'right' | 'above' } | null>(null)
  const dragged = useRef(false)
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

  function move(event: PointerEvent<HTMLButtonElement>) {
    const touch = event.pointerType !== 'mouse'
    const ring = pointed(event)
    if (ring === null) return touch ? undefined : setHover(null)
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    const y = event.clientY - box.top
    if (!touch) return setHover({ ring, x, y, side: x > box.width / 2 ? 'left' : 'right' })
    // Acima do dedo, e sem passar das bordas da tela.
    dragged.current = true
    const half = Math.min(135, box.width / 2)
    setHover({ ring, x: Math.max(half, Math.min(box.width - half, x)), y: Math.max(84, y - 34), side: 'above' })
  }

  function release(event: PointerEvent) {
    if (event.pointerType === 'mouse' || !hover) return
    setHover(null)
    onSelect(hover.ring)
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
        onPointerDown={() => (dragged.current = false)}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={() => setHover(null)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={keys}
        onDoubleClick={(event) => {
          const ring = pointed(event)
          if (ring !== null) onOpen(selected ?? ring)
        }}
        onClick={(event) => {
          if (dragged.current && event.nativeEvent instanceof window.PointerEvent && event.nativeEvent.pointerType !== 'mouse') return
          if (event.detail === 0) return onOpen(selected ?? commits.length - 1)
          const ring = pointed(event)
          if (ring !== null && event.detail === 1) onSelect(ring)
        }}
      />
      {pointedCommit && !disabled && (
        <p className={`tooltip is-${hover.side}`} style={{ left: hover.x, top: hover.y }} aria-hidden="true">
          <strong>{formatDay(pointedCommit.data)}</strong>
          <span>{pointedCommit.titulo}</span>
        </p>
      )}
    </div>
  )
}
