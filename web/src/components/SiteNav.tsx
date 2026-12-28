import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Menu, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { api } from '../api'
import { canImport } from '../lib/access'
import { byGrowth, plural } from '../lib/format'
import { ImportForm } from './ImportForm'

type Panel = 'repos' | 'how'

/** A barra das páginas que não são de um repositório. Em tela estreita, abre pelo botão Menu. */
export function SiteNav() {
  const { pathname } = useLocation()
  const repos = useQuery({ queryKey: ['repos'], queryFn: api.repos })
  const ready = byGrowth(repos.data ?? [])
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)

  const [shownAt, setShownAt] = useState(pathname)
  if (shownAt !== pathname) {
    setShownAt(pathname)
    setOpen(false)
    setPanel(null)
  }

  // Clicar fora ou apertar Esc fecha o que estiver aberto.
  useEffect(() => {
    if (!open && !panel) return
    const outside = (event: PointerEvent) => {
      if (root.current?.contains(event.target as Node)) return
      setPanel(null)
      setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (panel) {
        root.current?.querySelector<HTMLElement>(`[aria-controls="painel-${panel}"]`)?.focus()
        setPanel(null)
      } else {
        menu.current?.focus()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, panel])

  const item = (id: Panel, label: string, content: ReactNode) => (
    <div className="nav-item">
      <button
        type="button"
        className="nav-link"
        aria-expanded={panel === id}
        aria-controls={`painel-${id}`}
        onClick={() => setPanel(panel === id ? null : id)}
      >
        <span>{label}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      <div className="nav-panel" id={`painel-${id}`} hidden={panel !== id}>
        {content}
      </div>
    </div>
  )

  return (
    <div className="site-nav" ref={root}>
      <button
        type="button"
        ref={menu}
        className="secondary menu-button"
        aria-expanded={open}
        aria-controls="menu"
        onClick={() => {
          setOpen(!open)
          setPanel(null)
        }}
      >
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        Menu
      </button>
      <div className={open ? 'nav-content is-open' : 'nav-content'} id="menu">
        <nav aria-label="Principal">
          {ready.length > 0 &&
            item(
              'repos',
              'Repositórios',
              <ul>
                {ready.map((repo) => (
                  <li key={repo.id}>
                    <Link to={`/repositorios/${repo.id}`}>
                      <strong>{repo.nome}</strong>
                      <span>
                        de {repo.dono}, {plural(repo.total_commits, 'commit', 'commits')}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>,
            )}
          {item(
            'how',
            'Como funciona',
            <ol>
              <li>
                <strong>Importa</strong>
                <span>O Git baixa o histórico do repositório, commit por commit.</span>
              </li>
              <li>
                <strong>Lê</strong>
                <span>Uma IA lê as mensagens e o código de cada mudança.</span>
              </li>
              <li>
                <strong>Responde</strong>
                <span>Outra IA responde com o commit que prova. Se não achar, ela diz.</span>
              </li>
            </ol>,
          )}
          <a className="nav-link" href="https://github.com/georgepxto/maquina-do-tempo" target="_blank" rel="noreferrer">
            <span>Código no GitHub</span>
          </a>
        </nav>
        {canImport && <ImportForm />}
      </div>
    </div>
  )
}
