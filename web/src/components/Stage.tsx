import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Stage, type Scene } from '../lib/stage'

const StageContext = createContext<Stage | null>(null)

export function useStage() {
  const stage = useContext(StageContext)
  if (!stage) throw new Error('useStage precisa estar dentro de StageProvider')
  return stage
}

export function StageProvider({ children }: { children: ReactNode }) {
  const [stage] = useState(() => new Stage())
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => stage.attach(root.current!, canvas.current!), [stage])

  return (
    <StageContext value={stage}>
      <div className="app" ref={root}>
        <canvas className="stage" ref={canvas} aria-hidden="true" />
        {children}
      </div>
    </StageContext>
  )
}

/** Liga um elemento ao tronco: ele passa a ser desenhado no lugar e no tamanho do elemento. */
export function useTrunkSlot<T extends HTMLElement>(id: number, scene: Scene | null) {
  const stage = useStage()
  const ref = useRef<T>(null)

  useLayoutEffect(() => {
    if (scene && ref.current) stage.place(id, ref.current, scene)
  })
  useLayoutEffect(() => {
    const el = ref.current
    return () => {
      if (el) stage.remove(id, el)
    }
  }, [stage, id])

  return ref
}

export function TrunkSlot({ repoId, scene, ...props }: { repoId: number; scene: Scene | null } & ComponentProps<'div'>) {
  const ref = useTrunkSlot<HTMLDivElement>(repoId, scene)
  return <div {...props} ref={ref} />
}
