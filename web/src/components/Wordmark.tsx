import { Link } from 'react-router'
import { useTravel } from '../lib/travel'
import { Mark } from './Mark'

export function Wordmark({ busy = false }: { busy?: boolean }) {
  const travel = useTravel()
  return (
    <Link
      to="/"
      className="wordmark"
      aria-label="Máquina do Tempo do Código, página inicial"
      onClick={(event) => travel(event, '/', '.home')}
    >
      <Mark busy={busy} />
      <span>Máquina do Tempo</span>
    </Link>
  )
}
