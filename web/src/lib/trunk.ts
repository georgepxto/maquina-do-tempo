import type { Commit, Repo } from '../types'

export const SIDES = 144
export const TURN = Math.PI * 2
export const COS = Array.from({ length: SIDES }, (_, i) => Math.cos((i / SIDES) * TURN))
export const SIN = Array.from({ length: SIDES }, (_, i) => Math.sin((i / SIDES) * TURN))

export type Ring = readonly [inner: number, outer: number]
type Color = readonly [number, number, number]

export interface Crack {
  angle: number
  from: number
  to: number
  width: number
}

/** O desenho de um repositório: um anel por commit, com raio 1 na borda de hoje. */
export interface Trunk {
  size: number
  rings: Ring[]
  colors: Color[]
  cracks: Crack[]
  /** Raio de verdade em uma direção: a madeira nunca é um círculo perfeito. */
  bend: (angle: number, radius: number) => number
}

const HEART: Color = [98, 48, 28]
const WOOD: Color = [206, 142, 90]
const SAP: Color = [240, 212, 172]
const SMALL = 40

const mix = (a: Color, b: Color, t: number): Color => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/** Anel grosso é commit grande; faixa escura entre anéis é tempo parado. */
export function buildTrunk(name: string, commits: Commit[]): Trunk {
  const seed = [...name.toLowerCase()].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 997, 7)
  const phase = (k: number) => ((seed * k) % 628) / 100
  const small = commits.length < SMALL
  const wild = small ? 1.35 : 1

  const bend = (angle: number, radius: number) =>
    radius *
    (1 +
      wild *
        (0.045 * Math.sin(angle * 2 + phase(3)) +
          0.03 * Math.sin(angle * 3 + phase(7) + radius * 0.9) +
          0.011 * Math.sin(angle * 7 + phase(11) + radius * 5) +
          0.005 * Math.sin(angle * 13 + phase(13) + radius * 14)))

  let radius = small ? 5 : 14
  const raw = commits.map((commit, k): Ring => {
    const before = commits[k - 1]
    const days = before ? Math.max(0, (Date.parse(commit.data) - Date.parse(before.data)) / 864e5) : 0
    const inner = radius + Math.min(26, days * (small ? 0.5 : 0.2))
    radius = inner + 1.7 + Math.sqrt(Math.min(5000, commit.adicionadas + commit.removidas)) * 0.17
    return [inner, radius]
  })

  const size = commits.length
  return {
    size,
    rings: raw.map(([inner, outer]) => [inner / radius, outer / radius]),
    colors: raw.map((_, k) => {
      const age = Math.min(1, (k / Math.max(1, size - 1)) * 0.8 + (((k * 37) % 11) / 11) * 0.18)
      const color = age < 0.55 ? mix(HEART, WOOD, age / 0.55) : mix(WOOD, SAP, (age - 0.55) / 0.45)
      return [color[0] * 0.78, color[1] * 0.78, color[2] * 0.78]
    }),
    cracks: [phase(17), phase(23) + 2, phase(29) + 4].map((angle, k) => ({
      angle,
      from: 0.1 + k * 0.05,
      to: 0.62 + k * 0.13,
      width: 0.011 - k * 0.0025,
    })),
    bend,
  }
}

/** Qual anel está neste ponto, com o centro do tronco em 0,0. Fora da casca, -1. */
export function ringAt(trunk: Trunk, x: number, y: number) {
  const distance = Math.hypot(x, y)
  if (distance > 1.12) return -1
  const angle = (Math.atan2(y, x) + TURN) % TURN
  const found = trunk.rings.findIndex(([, outer]) => trunk.bend(angle, outer) >= distance)
  return found < 0 ? trunk.size - 1 : found
}

/** Faixas de uma amostra retirada do tronco, como caminho de um SVG de 1000 de largura. */
export const corePath = (trunk: Trunk, rings: Iterable<number>, height: number, minimum = 0) =>
  Array.from(rings, (k) => {
    const [inner, outer] = trunk.rings[k]!
    const width = Math.max(minimum, (outer - inner) * 1000).toFixed(1)
    return `M${(inner * 1000).toFixed(1)} 0h${width}v${height}h-${width}Z`
  }).join('')

const trunks = new WeakMap<Commit[], Trunk>()

/** O mesmo histórico dá sempre o mesmo objeto, e é por ele que o tronco segue de uma página para outra. */
export function trunkOf(repo: Pick<Repo, 'dono' | 'nome'>, commits: Commit[]) {
  let trunk = trunks.get(commits)
  if (!trunk) {
    trunk = buildTrunk(`${repo.dono}/${repo.nome}`, commits)
    trunks.set(commits, trunk)
  }
  return trunk
}
