import { expect, test } from 'vitest'
import { samplesFor } from './samples'

// O arquivo fica fora da pasta da tela, que é construída sozinha nos containers.
const found = import.meta.glob<{ repositorio: string; perguntas: string[] }[]>('../../../vitrine/perguntas.json', {
  eager: true,
  import: 'default',
})

test('toda pergunta sugerida na primeira página está entre as gravadas', () => {
  const list = Object.values(found)[0]!
  expect(list).not.toHaveLength(0)
  for (const { repositorio, perguntas } of list) {
    const [owner, name] = repositorio.split('/') as [string, string]
    expect(perguntas).toEqual(expect.arrayContaining(samplesFor(owner, name)))
  }
})
