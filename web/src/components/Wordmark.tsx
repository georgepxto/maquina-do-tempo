import { Link } from 'react-router'

export function Wordmark() {
  return (
    <Link to="/" className="wordmark" aria-label="Máquina do Tempo do Código, página inicial">
      <svg viewBox="0 0 22 20" aria-hidden="true">
        <path className="wordmark-dim" d="M0 15h4v5H0zM6 11h4v9H6zM18 5h4v15h-4z" />
        <path className="wordmark-now" d="M12 0h4v20h-4z" />
      </svg>
      <span>Máquina do Tempo</span>
    </Link>
  )
}
