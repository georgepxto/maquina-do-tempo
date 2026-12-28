import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Mark } from './Mark'
import { SiteNav } from './SiteNav'

export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className={children ? 'topbar has-tabs' : 'topbar'}>
      <Link to="/" className="wordmark" aria-label="Máquina do Tempo do Código, página inicial">
        <Mark />
        <span>Máquina do Tempo</span>
      </Link>
      {children ?? <SiteNav />}
    </header>
  )
}
