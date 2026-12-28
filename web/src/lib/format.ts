import type { Repo } from '../types'

const number = new Intl.NumberFormat('pt-BR')
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

export const formatNumber = (value: number) => number.format(value)
export const formatDay = (iso: string) => day.format(new Date(iso))
export const formatTime = (iso: string) => time.format(new Date(iso))
export const shortHash = (hash: string) => hash.slice(0, 7)

export const isBusy = (repo: Repo) => repo.status === 'na_fila' || repo.status === 'importando'
export const isReading = (repo: Repo) => repo.status === 'pronto' && repo.trechos_lidos < repo.trechos_total
/** Os repositórios prontos, do maior histórico para o menor. */
export const byGrowth = (repos: Repo[]) =>
  repos.filter((repo) => repo.status === 'pronto').sort((a, b) => b.total_commits - a.total_commits)
/** De quanto em quanto perguntar à API. A importação dura segundos; a leitura, minutos. */
export const pollEvery = (repos: Repo[]) => (repos.some(isBusy) ? 1000 : repos.some(isReading) ? 4000 : false)
export const readingShare = (repo: Repo) => (isReading(repo) ? repo.trechos_lidos / repo.trechos_total : null)

export const readingText = (repo: Repo) =>
  repo.erro
    ? `Leitura parada: ${repo.erro}. Nova tentativa em instantes.`
    : `Lendo o código: ${formatNumber(repo.trechos_lidos)} de ${plural(repo.trechos_total, 'trecho', 'trechos')}.`

export const plural = (count: number, one: string, many: string) =>
  `${formatNumber(count)} ${count === 1 ? one : many}`
