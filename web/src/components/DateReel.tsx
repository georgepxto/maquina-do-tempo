import { useState, type CSSProperties } from 'react'
import { dateParts, formatLongDay } from '../lib/format'

export function DateReel({ iso }: { iso: string }) {
  const [shown, setShown] = useState({ iso, back: false })
  if (shown.iso !== iso) setShown({ iso, back: new Date(iso) < new Date(shown.iso) })

  const { day, month, year } = dateParts(iso)
  return (
    <time className={shown.back ? 'reel is-back' : 'reel'} dateTime={iso}>
      <span className="visually-hidden">{formatLongDay(iso)}</span>
      <Word text={day} offset={0} />
      <Word text={month} offset={2} />
      <Word text={year} offset={5} className="reel-year" />
    </time>
  )
}

function Word({ text, offset, className = '' }: { text: string; offset: number; className?: string }) {
  return (
    <span className={className} aria-hidden="true">
      {[...text].map((char, i) => (
        <Slot key={i} char={char} order={offset + i} />
      ))}
    </span>
  )
}

function Slot({ char, order }: { char: string; order: number }) {
  const [state, setState] = useState({ char, previous: '', turn: 0 })
  if (state.char !== char) setState({ char, previous: state.char, turn: state.turn + 1 })
  return (
    <span className="slot" style={{ '--order': order } as CSSProperties}>
      {state.turn > 0 && (
        <span key={`out-${state.turn}`} className="slot-out">
          {state.previous}
        </span>
      )}
      <span key={`in-${state.turn}`} className={state.turn > 0 ? 'slot-in' : undefined}>
        {char}
      </span>
    </span>
  )
}
