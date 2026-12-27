import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { prefersStillness } from './motion'

const ARRIVAL_LIMIT = 400

async function arrivalOf(selector: string) {
  const limit = performance.now() + ARRIVAL_LIMIT
  while (!document.querySelector(selector) && performance.now() < limit) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

export function useTravel() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  return (event: MouseEvent, to: string, arrival: string, timeline?: Element | null) => {
    const opensElsewhere = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    if (opensElsewhere || pathname === to || !document.startViewTransition || prefersStillness()) return
    event.preventDefault()
    const source = timeline as HTMLElement | SVGElement | null | undefined
    source?.style.setProperty('view-transition-name', 'timeline')
    document.startViewTransition(async () => {
      source?.style.removeProperty('view-transition-name')
      navigate(to, { state: { traveled: source != null } })
      await arrivalOf(arrival)
    })
  }
}
