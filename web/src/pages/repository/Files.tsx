import { useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api } from '../../api'
import { recorded } from '../../lib/access'
import { Notice } from '../../components/Notice'
import { TrunkSlot } from '../../components/Stage'
import { formatDay, formatNumber, plural } from '../../lib/format'
import { bringIntoView } from '../../lib/screen'
import { corePath } from '../../lib/trunk'
import type { RepoFile } from '../../types'
import { useRepository } from './Repository'

const ROWS = 10
const CORE = 26
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export function Files() {
  const { repo } = useRepository()
  const files = useQuery({ queryKey: ['files', repo.id], queryFn: () => api.files(repo.id) })

  if (files.error) {
    return (
      <main className="page">
        <Notice title="A lista de arquivos não carregou">{files.error.message}</Notice>
      </main>
    )
  }
  if (!files.data) return <main className="page loading" aria-busy="true" aria-label="Carregando" />
  if (files.data.length === 0) {
    return (
      <main className="page">
        <Notice title="Nenhum arquivo neste histórico">Os commits deste repositório não mexeram em arquivos.</Notice>
      </main>
    )
  }
  return <Cores files={files.data} />
}

function Cores({ files }: { files: RepoFile[] }) {
  const { repo, commits, trunk, setFile } = useRepository()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [text, setText] = useState('')

  const rows = useMemo(() => {
    const written = files.filter((file) => file.existe && !file.gerado)
    return [...(written.length ? written : files)].sort((a, b) => b.commits - a.commits).slice(0, ROWS)
  }, [files])
  const selected = files.find((file) => file.caminho === params.get('arquivo')) ?? rows[0]!
  const listed = rows.includes(selected) ? rows : [selected, ...rows.slice(0, ROWS - 1)]

  const positions = useMemo(() => new Map(commits.map((commit, k) => [commit.ordem, k])), [commits])
  const ringsOf = (file: RepoFile) => file.ordens.flatMap((order) => positions.get(order) ?? [])
  const lit = useMemo(() => ringsOf(selected), [selected, positions])
  const wood = useMemo(() => {
    const all = commits.map((_, k) => k)
    return [0, 1].map((odd) => corePath(trunk, all.filter((k) => k % 2 === odd), CORE))
  }, [commits, trunk])

  const detail = useRef<HTMLDivElement>(null)
  const choose = (path: string) => {
    setParams({ arquivo: path }, { replace: true })
    bringIntoView(detail.current)
  }
  const first = commits[lit[0]!]!
  const latest = commits[lit.at(-1)!]!

  return (
    <main className="files-page">
      <div className="cores">
        <h1>Onde cada arquivo mudou</h1>
        <p className="lead">
          Cada faixa vai do primeiro commit até hoje. Laranja é um commit que mexeu no arquivo.
        </p>
        <input
          className="core-search"
          list="all-files"
          value={text}
          placeholder="Procurar outro arquivo"
          aria-label="Procurar outro arquivo"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            const value = event.target.value
            const found = files.some((file) => file.caminho === value)
            setText(found ? '' : value)
            if (found) choose(value)
          }}
        />
        <datalist id="all-files">
          {files.map((file) => (
            <option key={file.caminho} value={file.caminho} />
          ))}
        </datalist>
        <ul>
          {listed.map((file) => (
            <li key={file.caminho}>
              <button type="button" className="core" aria-pressed={file === selected} onClick={() => choose(file.caminho)}>
                <span className="core-name" title={file.caminho}>
                  {fileName(file.caminho)}
                </span>
                <svg viewBox={`0 0 1000 ${CORE}`} preserveAspectRatio="none" aria-hidden="true">
                  <path d={wood[0]} fill="#6d452b" />
                  <path d={wood[1]} fill="#4a2d1c" />
                  <path d={corePath(trunk, ringsOf(file), CORE, 2.2)} fill={file === selected ? '#ff8a3c' : '#c77a45'} />
                  <path d="M0 0H1000V7H0Z" fill="#fff" opacity=".09" />
                  <path d="M0 18H1000V26H0Z" opacity=".28" />
                </svg>
                <span className="core-count">{formatNumber(file.commits)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="core-detail" ref={detail}>
        <TrunkSlot repoId={repo.id} className="core-slot" scene={{ trunk, view: 'core', lit }} />
        <h2>{selected.caminho}</h2>
        <p className="lead">
          Mudou em {formatNumber(selected.commits)} de {plural(commits.length, 'commit', 'commits')}.{' '}
          {lit.length > 1
            ? `A primeira vez foi em ${formatDay(first.data)} e a última em ${formatDay(latest.data)}.`
            : `Foi em ${formatDay(first.data)}.`}
          {!selected.existe && ' O arquivo já foi removido.'}
        </p>
        <h3>Mudanças neste arquivo</h3>
        <ul className="touches" key={selected.caminho} tabIndex={0} aria-label={`Mudanças em ${selected.caminho}`}>
          {[...lit].reverse().map((ring) => (
            <li key={ring}>
              <Link
                to={`/repositorios/${repo.id}/commits/${commits[ring]!.hash}`}
                state={{ from: pathname + search, path: selected.caminho }}
              >
                <span>{formatDay(commits[ring]!.data)}</span>
                {commits[ring]!.titulo}
              </Link>
            </li>
          ))}
        </ul>
        {!recorded && (
          <div className="actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setFile(selected.caminho)
                navigate(`/repositorios/${repo.id}`)
              }}
            >
              Perguntar sobre este arquivo
            </button>
          </div>
        )}
      </div>
    </main>
  )
}
