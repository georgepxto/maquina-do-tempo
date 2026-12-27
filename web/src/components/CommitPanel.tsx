import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { isQuoted } from '../lib/diff'
import { formatNumber, plural, shortHash } from '../lib/format'
import type { Change, Evidence, Repo } from '../types'
import { DiffView } from './DiffView'
import { Notice } from './Notice'

const kinds: Record<Change['tipo'], string> = {
  adicionado: 'novo',
  modificado: '',
  removido: 'removido',
  renomeado: 'renomeado',
}

interface Props {
  repo: Repo
  hash: string
  evidence: Evidence[]
  focus: Evidence | null
  file: string | null
}

export function CommitPanel({ repo, hash, evidence, focus, file }: Props) {
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ['commit', repo.id, hash],
    queryFn: () => api.commit(repo.id, hash),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  })
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    setOpen(focus?.hash === hash && focus.caminho ? focus.caminho : file)
  }, [focus, hash, file])

  const quotes = useMemo(() => evidence.filter((e) => e.hash === hash), [evidence, hash])
  const quotesByFile = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const e of quotes) if (e.caminho) map.set(e.caminho, [...(map.get(e.caminho) ?? []), e.citacao])
    return map
  }, [quotes])
  const messageQuotes = quotes.filter((e) => !e.caminho).map((e) => e.citacao)

  if (error) return <Notice title="Não foi possível abrir este commit">{error.message}</Notice>
  if (!data) return <div className="commit is-loading" aria-busy="true" />

  return (
    <section className={isPlaceholderData ? 'commit is-stale' : 'commit'} aria-label="Commit selecionado">
      <header>
        <h2>O que entrou neste commit</h2>
        <a
          href={`https://github.com/${repo.dono}/${repo.nome}/commit/${data.hash}`}
          target="_blank"
          rel="noreferrer"
        >
          <span className="mono">{shortHash(data.hash)}</span> no GitHub <ExternalLink aria-hidden="true" />
        </a>
      </header>

      {data.corpo ? (
        <div className="commit-body">
          {data.corpo.split('\n').map((line, i) => (
            <p key={i} className={isQuoted(line, messageQuotes) ? 'is-quoted' : undefined}>
              {line || '\u00a0'}
            </p>
          ))}
        </div>
      ) : (
        <p className="commit-body is-empty">O autor não escreveu nada além do título.</p>
      )}

      <h3>{plural(data.mudancas.length, 'arquivo', 'arquivos')}</h3>
      <ul className="files">
        {data.mudancas.map((change) => {
          const isOpen = open === change.caminho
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
                {quotesByFile.has(change.caminho) && <span className="file-cited">citado</span>}
                {kinds[change.tipo] && <span className="file-kind">{kinds[change.tipo]}</span>}
                <span className="file-counts mono">
                  {change.diff === null ? (
                    <span className="file-kind">binário</span>
                  ) : (
                    <>
                      <span className="added">+{formatNumber(change.adicionadas)}</span>
                      <span className="removed">−{formatNumber(change.removidas)}</span>
                    </>
                  )}
                </span>
              </button>
              {isOpen && (
                <div className="file-diff">
                  {change.caminho_antigo && (
                    <p className="diff-empty">
                      Antes se chamava <span className="mono">{change.caminho_antigo}</span>.
                    </p>
                  )}
                  <DiffView key={hash} change={change} quotes={quotesByFile.get(change.caminho) ?? []} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
