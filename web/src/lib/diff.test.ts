import { expect, test } from 'vitest'
import { isQuoted, parseDiff } from './diff'

const diff = [
  'diff --git a/m.rs b/m.rs',
  'index 1..2 100644',
  '--- a/m.rs',
  '+++ b/m.rs',
  '@@ -3,3 +3,3 @@ fn main() {',
  ' let a = 1;',
  '-let b = old();',
  '+let b = fresh();',
  '--- not a header',
  '\\ No newline at end of file',
  '',
].join('\n')

test('numbers lines on both sides and ignores the file header', () => {
  expect(parseDiff(diff).map((l) => [l.kind, l.before, l.after, l.text])).toEqual([
    ['hunk', 3, 3, 'fn main() {'],
    ['context', 3, 3, 'let a = 1;'],
    ['remove', 4, null, 'let b = old();'],
    ['add', null, 4, 'let b = fresh();'],
    ['remove', 5, null, '-- not a header'],
    ['note', null, null, 'No newline at end of file'],
  ])
})

test('a rename without changes has no lines', () => {
  expect(parseDiff('diff --git a/a b/b\nrename from a\nrename to b\n')).toEqual([])
})

test('finds quoted lines despite diff signs and spacing', () => {
  const quotes = ['+  let b = fresh();\n+  let c = 2;']
  expect(isQuoted('    let b =  fresh();', quotes)).toBe(true)
  expect(isQuoted('let d = 3;', quotes)).toBe(false)
  expect(isQuoted('}', quotes)).toBe(false)
})
