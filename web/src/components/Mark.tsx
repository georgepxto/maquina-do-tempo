export function Mark({ busy = false }: { busy?: boolean }) {
  return (
    <svg className={busy ? 'mark is-busy' : 'mark'} viewBox="0 0 32 32" aria-hidden="true">
      <path className="mark-bar" d="M3 21h5v9H3z" />
      <path className="mark-bar" d="M10.5 16h5v14h-5z" />
      <path className="mark-bar" d="M18 11h5v19h-5z" />
      <path className="mark-return" pathLength={1} d="M28.5 30V10.5a5 5 0 0 0-5-5H6" />
      <circle className="mark-past" cx="5.5" cy="5.5" r="4.5" />
    </svg>
  )
}
