import type { Repo } from '../types'

const number = new Intl.NumberFormat('pt-BR')
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const longDay = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const month = new Intl.DateTimeFormat('pt-BR', { month: 'short' })

export const formatNumber = (value: number) => number.format(value)
export const formatDay = (iso: string) => day.format(new Date(iso))
export const formatLongDay = (iso: string) => longDay.format(new Date(iso))
export const formatTime = (iso: string) => time.format(new Date(iso))
export const shortHash = (hash: string) => hash.slice(0, 7)

export function dateParts(iso: string) {
  const date = new Date(iso)
  return {
    day: String(date.getDate()).padStart(2, '0'),
    month: month.format(date).replace('.', ''),
    year: String(date.getFullYear()),
  }
}

export const isReading = (repo: Repo) => repo.status === 'pronto' && repo.trechos_lidos < repo.trechos_total

export const readingText = (repo: Repo) =>
  repo.erro
    ? `Leitura parada: ${repo.erro}. Nova tentativa em instantes.`
    : `Lendo o código: ${formatNumber(repo.trechos_lidos)} de ${plural(repo.trechos_total, 'trecho', 'trechos')}.`

export const plural = (count: number, one: string, many: string) =>
  `${formatNumber(count)} ${count === 1 ? one : many}`
