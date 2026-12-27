import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { api } from '../../api'
import { Notice } from '../../components/Notice'
import { TrunkSlot } from '../../components/Stage'
import { formatDay, formatNumber, plural } from '../../lib/format'
import { useRepository } from './Repository'

export function Compare() {
  const { commits } = useRepository()
  if (commits.length < 2) {
    return (
      <main className="page">
        <Notice title="Ainda não dá para comparar">Este repositório tem um commit só.</Notice>
      </main>
    )
  }
  return <Halves />
}

function Halves() {
  const { repo, commits, trunk } = useRepository()
  const last = commits.length - 1
  const [params, setParams] = useSearchParams()
  const { pathname, search } = useLocation()
  const files = useQuery({ queryKey: ['files', repo.id], queryFn: () => api.files(repo.id) })

  const read = (name: string, fallback: number) => {
    const value = Number(params.get(name) ?? NaN)
    return Number.isInteger(value) ? value - 1 : fallback
  }
  const until = Math.max(1, Math.min(last, read('ate', last)))
  const since = Math.max(0, Math.min(until - 1, read('de', Math.floor(last / 3))))
  const move = (from: number, to: number) => setParams({ de: String(from + 1), ate: String(to + 1) }, { replace: true })

  const period = useMemo(() => commits.slice(since + 1, until + 1), [commits, since, until])
  const lit = useMemo(() => period.map((_, k) => since + 1 + k), [period, since])
  const a = commits[since]!
  const b = commits[until]!
  const days = Math.round((Date.parse(b.data) - Date.parse(a.data)) / 864e5)
  const newest = Date.parse(commits[last]!.data)
  const presets = [
    { name: 'Última semana', days: 7 },
    { name: 'Último mês', days: 30 },
    { name: 'Tudo', days: Infinity },
  ].map((preset) => {
    // O retrato de antes do período: o último commit que ficou de fora dele.
    const inside = commits.findIndex((commit) => newest - Date.parse(commit.data) <= preset.days * 864e5)
    return { name: preset.name, from: Math.max(0, Math.min(last - 1, inside - 1)) }
  })
  const size = (commit: (typeof commits)[number]) => commit.adicionadas + commit.removidas
  const biggest = [...period]
    .sort((x, y) => size(y) - size(x))
    .slice(0, 3)
    .sort((x, y) => x.ordem - y.ordem)
  const changed = (files.data ?? [])
    .filter((file) => !file.gerado)
    .map((file) => ({ path: file.caminho, times: file.ordens.filter((o) => o > a.ordem && o <= b.ordem).length }))
    .filter((file) => file.times > 0)
    .sort((x, y) => y.times - x.times)
    .slice(0, 5)

  return (
    <main className="split comparison">
      <div className="side compare">
        <h1>{days > 0 ? `O que cresceu em ${plural(days, 'dia', 'dias')}` : 'O que cresceu em menos de um dia'}</h1>
        <p className="lead">
          {plural(period.length, 'commit novo', 'commits novos')} entre as duas datas. Entraram{' '}
          {plural(period.reduce((sum, c) => sum + c.adicionadas, 0), 'linha', 'linhas')} e saíram{' '}
          {formatNumber(period.reduce((sum, c) => sum + c.removidas, 0))}.
        </p>
        <div className="presets" role="group" aria-label="Escolher o período">
          {presets.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className="secondary"
              aria-pressed={since === preset.from && until === last}
              onClick={() => move(preset.from, last)}
            >
              {preset.name}
            </button>
          ))}
        </div>
        <h2>Maiores mudanças no período</h2>
        <ul className="biggest">
          {biggest.map((commit) => (
            <li key={commit.hash}>
              <Link to={`/repositorios/${repo.id}/commits/${commit.hash}`} state={{ from: pathname + search }}>
                <span>{formatDay(commit.data)}</span>
                {commit.titulo}
              </Link>
            </li>
          ))}
        </ul>
        {changed.length > 0 && (
          <>
            <h2>Arquivos que mais mudaram</h2>
            <ul className="changed">
              {changed.map((file) => (
                <li key={file.path}>
                  <span>{file.path}</span>
                  <span className="muted">{plural(file.times, 'vez', 'vezes')}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="trunk-side">
        <TrunkSlot repoId={repo.id} className="trunk-slot" scene={{ trunk, view: 'compare', since, until, lit }} />
        <div className="sides">
          <Side id="since" name="Antes" commit={a} value={since} max={last} onChange={(k) => move(Math.min(k, until - 1), until)} />
          <Side id="until" name="Depois" commit={b} value={until} max={last} onChange={(k) => move(since, Math.max(k, since + 1))} />
        </div>
      </div>
    </main>
  )
}

interface SideProps {
  id: string
  name: string
  commit: { data: string; titulo: string; total_linhas: number }
  value: number
  max: number
  onChange: (value: number) => void
}

function Side({ id, name, commit, value, max, onChange }: SideProps) {
  return (
    <div>
      <label htmlFor={id}>
        <span className="side-name">{name}</span>
        {formatDay(commit.data)}
      </label>
      <p className="side-title">{commit.titulo}</p>
      <p className="muted">{plural(commit.total_linhas, 'linha no projeto', 'linhas no projeto')}</p>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        value={value}
        aria-valuetext={`${formatDay(commit.data)}: ${commit.titulo}`}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}
