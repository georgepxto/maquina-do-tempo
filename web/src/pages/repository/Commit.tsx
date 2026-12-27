import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { api } from '../../api'
import { DiffView } from '../../components/DiffView'
import { Notice } from '../../components/Notice'
import { TrunkSlot } from '../../components/Stage'
import { isQuoted } from '../../lib/diff'
import { formatDay, formatNumber, formatTime, plural, shortHash } from '../../lib/format'
import { prefersStillness } from '../../lib/motion'
import { DIVE_TIME } from '../../lib/stage'
import type { Change, CommitDetail, Evidence } from '../../types'
import { useRepository } from './Repository'

const kinds: Record<Change['tipo'], string> = {
  adicionado: 'novo',
  modificado: '',
  removido: 'removido',
  renomeado: 'renomeado',
}

const ORIGINS: Record<string, string> = {
  commits: 'Voltar aos commits',
  arquivos: 'Voltar aos arquivos',
  comparar: 'Voltar à comparação',
}
const FIRST_FILES = 8
/** Um respiro depois do voo da câmera. */
const LANDING = DIVE_TIME + 60

interface Origin {
  from?: string
  path?: string | null
}

export function Commit() {
  const { repo, commits, trunk, answer, setSelected } = useRepository()
  const { hash } = useParams()
  const state = useLocation().state as Origin | null
  const navigate = useNavigate()
  const base = `/repositorios/${repo.id}`
  const from = state?.from ?? base
  const ring = commits.findIndex((commit) => commit.hash === hash)
  const lit = useMemo(() => [ring], [ring])
  const quoted = useMemo(() => {
    const hashes = new Set(answer?.evidencias.map((e) => e.hash))
    return [...hashes].map((value) => commits.findIndex((commit) => commit.hash === value)).filter((k) => k >= 0)
  }, [answer, commits])

  // O conteúdo entra quando a câmera para: montar tudo no meio do voo o faria engasgar.
  const [landed, setLanded] = useState(prefersStillness)
  useEffect(() => {
    const timer = setTimeout(() => setLanded(true), LANDING)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => setSelected(ring < 0 ? null : ring), [ring, setSelected])

  const go = (next: number) => {
    const target = commits[next]
    if (target) navigate(`${base}/commits/${target.hash}`, { replace: true, state: { from } })
  }

  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      // Dentro do diff, as setas rolam o código.
      if (event.target instanceof Element && event.target.closest('.diff, input, textarea')) return
      if (event.key === 'Escape') navigate(from, { state: { back: true } })
      if (event.key === 'ArrowLeft') go(ring - 1)
      if (event.key === 'ArrowRight') go(ring + 1)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })

  if (ring < 0) {
    return (
      <main className="page">
        <Notice title="Este commit não está no histórico">
          <Link to={base}>Voltar às perguntas</Link>
        </Notice>
      </main>
    )
  }

  const commit = commits[ring]!
  const quotes = answer?.evidencias.filter((e) => e.hash === hash) ?? []
  const place = from.split('?')[0]!.slice(base.length + 1)
  const backText = ORIGINS[place] ?? (answer ? 'Voltar à resposta' : 'Voltar às perguntas')
  const proof = quoted.indexOf(ring)

  return (
    <main className="ring-page">
      <div className="ring-side">
        <TrunkSlot repoId={repo.id} className="ring-slot" scene={{ trunk, view: 'ring', ring, lit }} />
        <div className="ring-steps">
          <button type="button" className="secondary" disabled={ring === 0} onClick={() => go(ring - 1)}>
            <ChevronLeft aria-hidden="true" /> Anterior
          </button>
          <button type="button" className="secondary" disabled={ring === commits.length - 1} onClick={() => go(ring + 1)}>
            Próximo <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
      <article className="commit" key={hash} tabIndex={0} aria-label="Commit">
        <Link to={from} state={{ back: true }} className="back">
          <ChevronLeft aria-hidden="true" /> {backText}
        </Link>
        <p className="huge-date">{formatDay(commit.data)}</p>
        <h1>{commit.titulo}</h1>
        <p className="muted">
          Commit {formatNumber(ring + 1)} de {formatNumber(commits.length)}, por {commit.autor} às {formatTime(commit.data)}.{' '}
          {plural(commit.adicionadas, 'linha entrou', 'linhas entraram')},{' '}
          {plural(commit.removidas, 'saiu', 'saíram')}.{' '}
          <a href={`https://github.com/${repo.dono}/${repo.nome}/commit/${commit.hash}`} target="_blank" rel="noreferrer">
            {shortHash(commit.hash)} no GitHub
          </a>
        </p>
        {proof >= 0 && (
          <p className="proof">
            Prova {proof + 1} de {quoted.length} para “{answer!.texto}”{' '}
            {quoted.length > 1 && (
              <button type="button" className="link" onClick={() => go(quoted[(proof + 1) % quoted.length]!)}>
                {quoted.length > 2 ? 'Ver a próxima prova' : 'Ver a outra prova'}
              </button>
            )}
          </p>
        )}
        <Detail repoId={repo.id} hash={commit.hash} quotes={quotes} path={state?.path ?? null} landed={landed} />
      </article>
    </main>
  )
}

interface DetailProps {
  repoId: number
  hash: string
  quotes: Evidence[]
  path: string | null
  landed: boolean
}

function Detail({ repoId, hash, quotes, path, landed }: DetailProps) {
  const { data, error } = useQuery({
    queryKey: ['commit', repoId, hash],
    queryFn: () => api.commit(repoId, hash),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  })
  if (error) return <Notice title="O conteúdo deste commit não abriu">{error.message}</Notice>
  if (!data || data.hash !== hash || !landed) return <div className="loading" aria-busy="true" aria-label="Carregando" />
  return <Changes commit={data} quotes={quotes} path={path} />
}

/** O arquivo citado, ou o que mais mudou sem contar documentação. */
function firstFile({ mudancas }: CommitDetail, quotes: Evidence[], path: string | null) {
  const wanted = path ?? quotes.find((quote) => quote.caminho)?.caminho
  if (wanted && mudancas.some((change) => change.caminho === wanted)) return wanted
  const weight = (change: Change) => {
    const lines = change.adicionadas + change.removidas * 0.2
    return /\.(md|txt|json|svg|lock)$/i.test(change.caminho) ? lines * 0.05 : lines
  }
  const readable = mudancas.filter((change) => change.diff)
  return readable.length ? readable.reduce((a, b) => (weight(b) > weight(a) ? b : a)).caminho : null
}

function Changes({ commit, quotes, path }: { commit: CommitDetail; quotes: Evidence[]; path: string | null }) {
  const [first] = useState(() => firstFile(commit, quotes, path))
  const [open, setOpen] = useState(first)
  useEffect(() => {
    if (path) setOpen(path)
  }, [path])

  const messageQuotes = quotes.filter((quote) => !quote.caminho).map((quote) => quote.citacao)
  const quotesOf = (file: string) => quotes.filter((quote) => quote.caminho === file).map((quote) => quote.citacao)

  // Os citados e o que abre sozinho vêm antes, para não se perderem em um commit grande.
  const rank = (file: string) => (quotesOf(file).length > 0 ? 0 : file === first ? 1 : 2)
  const files = [...commit.mudancas].sort((a, b) => rank(a.caminho) - rank(b.caminho))
  const [all, setAll] = useState(files.length <= FIRST_FILES + 2)

  return (
    <>
      {commit.corpo && (
        <div className="commit-body">
          {commit.corpo.split('\n').map((line, i) => (
            <p key={i} className={isQuoted(line, messageQuotes) ? 'is-quoted' : undefined}>
              {line || '\u00a0'}
            </p>
          ))}
        </div>
      )}
      <h2>{plural(commit.mudancas.length, 'arquivo mudou', 'arquivos mudaram')}</h2>
      <ul className="files">
        {(all ? files : files.slice(0, FIRST_FILES)).map((change) => {
          const isOpen = open === change.caminho
          const cited = quotesOf(change.caminho)
          return (
            <li key={change.caminho}>
              <button
                type="button"
                className="file"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : change.caminho)}
              >
                <ChevronDown aria-hidden="true" />
                <span className="file-path mono">{change.caminho}</span>
                <span className="file-meta">
                  {cited.length > 0 && <span className="file-cited">citado</span>}
                  {kinds[change.tipo] && <span>{kinds[change.tipo]}</span>}
                  <span className="mono">
                    {change.diff === null
                      ? 'binário'
                      : `+${formatNumber(change.adicionadas)} −${formatNumber(change.removidas)}`}
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="file-diff">
                  {change.caminho_antigo && (
                    <p className="diff-empty">
                      Antes se chamava <span className="mono">{change.caminho_antigo}</span>.
                    </p>
                  )}
                  <DiffView change={change} quotes={cited} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {!all && (
        <button type="button" className="link more" onClick={() => setAll(true)}>
          Mostrar os outros {formatNumber(files.length - FIRST_FILES)} arquivos
        </button>
      )}
    </>
  )
}
