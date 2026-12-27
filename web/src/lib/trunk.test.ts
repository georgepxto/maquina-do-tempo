import { describe, expect, it } from 'vitest'
import type { Commit } from '../types'
import { buildTrunk, corePath, ringAt } from './trunk'

const commit = (day: string, lines: number) =>
  ({ hash: day, data: `${day}T12:00:00Z`, adicionadas: lines, removidas: 0 }) as Commit

const commits = [commit('2026-01-01', 400), commit('2026-01-02', 4), commit('2026-06-02', 4), commit('2026-06-03', 900)]
const trunk = buildTrunk('ana/projeto', commits)
const width = (k: number) => trunk.rings[k]![1] - trunk.rings[k]![0]

describe('buildTrunk', () => {
  it('faz um anel por commit, do centro até a borda', () => {
    expect(trunk.size).toBe(4)
    expect(trunk.rings.at(-1)![1]).toBe(1)
    trunk.rings.forEach(([inner, outer], k) => {
      expect(outer).toBeGreaterThan(inner)
      if (k > 0) expect(inner).toBeGreaterThanOrEqual(trunk.rings[k - 1]![1])
    })
  })

  it('engrossa o anel de um commit grande', () => {
    expect(width(3)).toBeGreaterThan(width(2))
  })

  it('deixa um vão quando o projeto ficou parado', () => {
    const gap = (k: number) => trunk.rings[k]![0] - trunk.rings[k - 1]![1]
    expect(gap(2)).toBeGreaterThan(gap(1) * 10)
  })

  it('aguenta um repositório de um commit só', () => {
    const single = buildTrunk('ana/um', commits.slice(0, 1))
    expect(single.colors[0]!.every(Number.isFinite)).toBe(true)
    expect(ringAt(single, 0, 0)).toBe(0)
  })
})

describe('ringAt', () => {
  it('acha o anel em qualquer direção', () => {
    for (let k = 0; k < trunk.size; k++) {
      for (const angle of [0, 1.3, 3, 5.9]) {
        const radius = trunk.bend(angle, (trunk.rings[k]![0] + trunk.rings[k]![1]) / 2)
        expect(ringAt(trunk, Math.cos(angle) * radius, Math.sin(angle) * radius)).toBe(k)
      }
    }
  })

  it('ignora o que está fora da casca', () => {
    expect(ringAt(trunk, 1.4, 0)).toBe(-1)
  })
})

it('corePath não deixa um commit pequeno sumir', () => {
  expect(corePath(trunk, [1], 26, 500)).toContain('h500.0v26')
})
