import { prefersStillness } from './motion'

export const NARROW = '(max-width: 900px)'
export const isNarrow = () => window.matchMedia(NARROW).matches

/** Em tela estreita, o resultado de um toque pode estar fora da vista: leva até ele. */
export function bringIntoView(element: Element | null) {
  if (!element || !isNarrow()) return
  requestAnimationFrame(() =>
    element.scrollIntoView({ block: 'start', behavior: prefersStillness() ? 'auto' : 'smooth' }),
  )
}
