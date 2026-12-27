export interface DiffLine {
  kind: 'add' | 'remove' | 'context' | 'hunk' | 'note'
  text: string
  before: number | null
  after: number | null
}

export function parseDiff(diff: string): DiffLine[] {
  const lines = diff.replace(/\n$/, '').split('\n')
  const start = lines.findIndex((line) => line.startsWith('@@ '))
  if (start < 0) return []

  const result: DiffLine[] = []
  let before = 0
  let after = 0
  for (const line of lines.slice(start)) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line)
    if (hunk) {
      before = Number(hunk[1])
      after = Number(hunk[2])
      result.push({ kind: 'hunk', text: hunk[3] ?? '', before, after })
    } else if (line.startsWith('+')) {
      result.push({ kind: 'add', text: line.slice(1), before: null, after: after++ })
    } else if (line.startsWith('-')) {
      result.push({ kind: 'remove', text: line.slice(1), before: before++, after: null })
    } else if (line.startsWith(' ') || line === '') {
      result.push({ kind: 'context', text: line.slice(1), before: before++, after: after++ })
    } else {
      result.push({ kind: 'note', text: line.replace(/^\\ /, ''), before: null, after: null })
    }
  }
  return result
}

const simplify = (text: string) =>
  text
    .replace(/^[ \t]*[-+*•]/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

export function isQuoted(line: string, quotes: string[]) {
  const text = simplify(line)
  if (text.length < 6) return false
  return quotes.some((quote) => {
    const target = simplify(quote)
    return target.includes(text) || (target.length >= 10 && text.includes(target))
  })
}
