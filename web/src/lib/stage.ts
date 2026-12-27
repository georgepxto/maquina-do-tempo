import { prefersStillness } from './motion'
import { COS, SIDES, SIN, TURN, type Trunk } from './trunk'

export interface Scene {
  trunk: Trunk
  view: 'mini' | 'whole' | 'ring' | 'core' | 'compare'
  /** Anéis acesos. */
  lit?: readonly number[]
  /** Anel em destaque, com contorno branco. */
  focus?: number | null
  /** Último anel visível: os mais novos viram um rastro. */
  until?: number
  /** O tronco está sendo refeito desde o primeiro commit. */
  growing?: boolean
  /** Uma luz percorre os anéis enquanto a resposta não vem. */
  scanning?: boolean
  labels?: readonly { ring: number; text: string }[]
  /** O anel aberto em `ring`. */
  ring?: number
  /** Primeiro lado da comparação; o outro é `until`. */
  since?: number
  /** Quanto do código já foi lido, de 0 a 1. */
  progress?: number | null
}

interface Camera {
  radius: number
  /** Ponto do tronco que fica parado em `x`, `y` na página. */
  focal: number
  x: number
  y: number
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

interface Actor {
  el: HTMLElement | null
  scene: Scene
  shapes: Shapes
  alpha: number
  shown: number
  zoom: number
  lit: Float32Array
  dim: number
  drill: number
  arc: number
  camera: Camera | null
  flight: { from: Camera; to: Camera; start: number; time: number } | null
  birth: { start: number; time: number } | null
  sweep: number | null
}

const ORANGE = [255, 138, 60] as const
const LIGHT = [255, 238, 210] as const
const SWEEP_TIME = 1900
const OVERSCAN = 0.4

const smooth = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

function outline(path: Path2D, radii: ArrayLike<number>) {
  const x = (j: number) => COS[j % SIDES]! * radii[j % SIDES]!
  const y = (j: number) => SIN[j % SIDES]! * radii[j % SIDES]!
  path.moveTo((x(0) + x(1)) / 2, (y(0) + y(1)) / 2)
  for (let j = 1; j <= SIDES; j++) {
    path.quadraticCurveTo(x(j), y(j), (x(j) + x(j + 1)) / 2, (y(j) + y(j + 1)) / 2)
  }
  path.closePath()
}

/** Os contornos de um tronco, calculados só quando aparecem. */
class Shapes {
  private readonly edges = new Map<number, Float32Array>()
  private readonly paths = new Map<string, Path2D>()

  constructor(readonly trunk: Trunk) {}

  private edge(radius: number) {
    let edge = this.edges.get(radius)
    if (!edge) {
      edge = Float32Array.from(COS, (_, j) => this.trunk.bend((j / SIDES) * TURN, radius))
      this.edges.set(radius, edge)
    }
    return edge
  }

  private cached(key: string, draw: (path: Path2D) => void) {
    let path = this.paths.get(key)
    if (!path) {
      path = new Path2D()
      draw(path)
      this.paths.set(key, path)
    }
    return path
  }

  band(first: number, last: number) {
    return this.cached(`b${first}-${last}`, (path) => {
      outline(path, this.edge(this.trunk.rings[last]![1]))
      outline(path, this.edge(this.trunk.rings[first]![0]))
    })
  }

  disc(ring: number) {
    return this.cached(`d${ring}`, (path) => outline(path, this.edge(this.trunk.rings[ring]![1])))
  }

  bark(inner: boolean) {
    return this.cached(inner ? 'casca-dentro' : 'casca', (path) => {
      const edge = this.edge(1)
      outline(
        path,
        edge.map((r, j) => r * (inner ? 1.013 : 1.036 + 0.009 * Math.sin(j * 1.9) + 0.007 * Math.sin(j * 4.7))),
      )
      outline(path, edge)
    })
  }

  grain(ring: number, at: number) {
    const [inner, outer] = this.trunk.rings[ring]!
    const a = this.edge(inner)
    const b = this.edge(outer)
    return this.cached(`g${ring}-${at.toFixed(3)}`, (path) => outline(path, a.map((r, j) => r + (b[j]! - r) * at)))
  }
}

/**
 * Um canvas só, atrás de todas as páginas. Cada página reserva um espaço para o tronco,
 * e a câmera voa de um espaço para o outro: por isso ele não some ao navegar.
 */
export class Stage {
  private root: HTMLElement | null = null
  private canvas: HTMLCanvasElement | null = null
  private observer: ResizeObserver | null = null
  private readonly actors = new Map<number, Actor>()
  private frame = 0
  private width = 0
  private height = 0
  private top = 0
  private scale = 1
  private veil = 0
  private veilBox: Box | null = null

  attach(root: HTMLElement, canvas: HTMLCanvasElement) {
    this.root = root
    this.canvas = canvas
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(root)
    window.addEventListener('scroll', this.follow, { passive: true })
    window.addEventListener('resize', this.resize)
    void document.fonts?.ready.then(() => this.settle())
    this.resize()
    return () => {
      this.observer?.disconnect()
      window.removeEventListener('scroll', this.follow)
      window.removeEventListener('resize', this.resize)
      cancelAnimationFrame(this.frame)
      this.frame = 0
      this.root = this.canvas = null
    }
  }

  place(id: number, el: HTMLElement, scene: Scene) {
    let actor = this.actors.get(id)
    const still = prefersStillness()
    if (!actor || actor.scene.trunk !== scene.trunk) {
      const size = scene.trunk.size
      const previous = actor
      actor = {
        el: previous?.el ?? null,
        scene,
        shapes: new Shapes(scene.trunk),
        alpha: previous?.alpha ?? 0,
        shown: scene.growing ? 0.6 : size,
        zoom: scene.growing ? 1 : 0,
        lit: new Float32Array(size),
        dim: 0,
        drill: 1,
        arc: scene.progress ?? 0,
        camera: previous?.camera ?? null,
        flight: null,
        birth: null,
        sweep: null,
      }
      if (!previous && !still && !scene.growing && (scene.view === 'mini' || scene.view === 'whole')) {
        actor.birth = { start: performance.now(), time: 1500 + Math.min(4, this.actors.size) * 220 }
        actor.shown = 0.6
        actor.zoom = 1
      }
      this.actors.set(id, actor)
    }
    const before = actor.scene
    const moved = actor.el !== el || before.view !== scene.view || before.ring !== scene.ring
    if (scene.view === 'core' && (before.view !== 'core' || before.lit !== scene.lit)) actor.drill = still ? 1 : 0
    if (scene.progress != null && before.progress == null) actor.arc = 0
    if (!scene.scanning) actor.sweep = null
    else actor.sweep ??= performance.now()
    if (scene.growing && !before.growing) {
      actor.birth = null
      actor.shown = 0.6
    }
    actor.el = el
    actor.scene = scene
    if (moved) this.aim(actor, still || !actor.camera ? 0 : before.view === 'ring' && scene.view === 'ring' ? 520 : 950)
    this.wake()
  }

  remove(id: number, el: HTMLElement) {
    const actor = this.actors.get(id)
    if (actor?.el === el) actor.el = null
    this.wake()
  }

  /** A página voltou ao topo: o que está na tela precisa continuar no mesmo lugar. */
  scrolled(distance: number) {
    for (const { camera, flight } of this.actors.values()) {
      if (camera) camera.y -= distance
      if (flight) flight.from.y -= distance
    }
    this.follow()
  }

  /** Converte um ponto da janela para a medida do tronco. */
  locate(id: number, clientX: number, clientY: number) {
    const actor = this.actors.get(id)
    if (!actor?.camera || !this.root) return null
    const box = this.root.getBoundingClientRect()
    const { x, y, radius, focal } = actor.camera
    return { x: (clientX - box.left - x) / radius + focal, y: (clientY - box.top - y) / radius }
  }

  private readonly resize = () => {
    if (!this.root || !this.canvas) return
    this.width = this.root.clientWidth
    this.height = Math.min(this.root.offsetHeight, Math.ceil(window.innerHeight * (1 + OVERSCAN * 2)))
    this.scale = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(this.width * this.scale)
    const h = Math.round(this.height * this.scale)
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
      this.canvas.style.height = `${this.height}px`
    }
    this.anchor()
    this.settle()
  }

  private anchor() {
    const limit = Math.max(0, (this.root?.offsetHeight ?? 0) - this.height)
    this.top = Math.max(0, Math.min(limit, window.scrollY - window.innerHeight * OVERSCAN))
    this.canvas!.style.transform = `translateY(${this.top}px)`
  }

  // A folga em cima e embaixo deixa o navegador rolar sozinho; só redesenha quando ela acaba.
  private readonly follow = () => {
    if (!this.canvas) return
    const above = window.scrollY < this.top
    const below = window.scrollY + window.innerHeight > this.top + this.height
    if (!above && !below) return
    this.anchor()
    this.draw()
  }

  private settle() {
    for (const actor of this.actors.values()) {
      if (!actor.el) continue
      if (actor.flight) actor.flight.to = this.cameraFor(actor) ?? actor.flight.to
      else this.aim(actor, 0)
    }
    this.draw()
    this.wake()
  }

  private box(el: HTMLElement): Box {
    const page = this.root!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return { x: box.left - page.left, y: box.top - page.top, w: box.width, h: box.height }
  }

  private cameraFor({ el, scene }: Actor): Camera | null {
    if (!el || !this.root) return null
    const box = this.box(el)
    if (!box.w || !box.h) return null
    if (scene.view === 'ring') {
      this.veilBox = box
      const [inner, outer] = scene.trunk.rings[scene.ring ?? 0]!
      const radius = Math.max(1500, 22 / (outer - inner), Math.min(5200, 96 / (outer - inner)))
      return { radius, focal: scene.trunk.bend(0, (inner + outer) / 2), x: box.x + box.w * 0.52, y: box.y + box.h / 2 }
    }
    return {
      radius: Math.min(box.w, box.h) / (scene.view === 'mini' ? 2.2 : 2.4),
      focal: 0,
      x: box.x + box.w / 2,
      y: box.y + box.h / 2,
    }
  }

  private aim(actor: Actor, time: number) {
    const to = this.cameraFor(actor)
    if (!to) return
    if (time && actor.camera) {
      actor.flight = { from: { ...actor.camera }, to, start: performance.now(), time }
    } else {
      actor.camera = to
      actor.flight = null
      if (prefersStillness()) {
        actor.alpha = 1
        this.veil = actor.scene.view === 'ring' ? 1 : 0
      }
    }
  }

  private wake() {
    if (this.root) this.frame ||= requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number) => {
    this.frame = 0
    const still = prefersStillness()
    let alive = false
    const near = (from: number, to: number, speed: number) => {
      if (still || Math.abs(to - from) < 0.004) return to
      alive = true
      return from + (to - from) * speed
    }

    let ringOpen = false
    for (const [id, actor] of this.actors) {
      const { scene, flight, birth } = actor
      const size = scene.trunk.size
      actor.alpha = near(actor.alpha, actor.el ? 1 : 0, 0.13)
      if (!actor.el && actor.alpha === 0) {
        this.actors.delete(id)
        continue
      }
      if (actor.el && scene.view === 'ring') ringOpen = true

      if (flight) {
        alive = true
        const { from, to } = flight
        const t = Math.min(1, Math.max(0, (now - flight.start) / flight.time))
        const eased = smooth(t)
        const radius = from.radius * (to.radius / from.radius) ** eased
        // Aproximar e andar no mesmo ritmo: o anel escolhido cresce sem sair da vista.
        const span = 1 / from.radius - 1 / to.radius
        const walked = Math.abs(span) < 1e-6 ? eased : (1 / from.radius - 1 / radius) / span
        actor.camera = {
          radius,
          focal: from.focal + (to.focal - from.focal) * walked,
          x: from.x + (to.x - from.x) * eased,
          y: from.y + (to.y - from.y) * eased,
        }
        if (t === 1) {
          actor.camera = to
          actor.flight = null
        }
      }

      if (birth) {
        alive = true
        const t = Math.min(1, Math.max(0, (now - birth.start) / birth.time))
        actor.shown = Math.max(0.6, (1 - (1 - t) ** 2.4) * size)
        if (t === 1) actor.birth = null
      } else {
        const target = scene.growing || scene.view === 'whole' ? (scene.until ?? size - 1) + 1 : size
        actor.shown = near(actor.shown, target, 0.16)
        actor.zoom = near(actor.zoom, scene.growing ? 1 : 0, 0.09)
      }

      const lit = new Set(scene.lit)
      actor.lit.forEach((value, k) => (actor.lit[k] = near(value, lit.has(k) ? 1 : 0, 0.14)))
      actor.dim = near(actor.dim, lit.size > 0 ? 1 : 0, 0.12)
      actor.drill = near(actor.drill, 1, 0.09)
      actor.arc = near(actor.arc, scene.progress ?? 1, 0.08)
      if (actor.sweep !== null && !still) alive = true
    }
    this.veil = near(this.veil, ringOpen ? 1 : 0, 0.18)

    this.draw(now)
    if (alive) this.wake()
  }

  private draw(now = performance.now()) {
    const ctx = this.canvas?.getContext('2d')
    if (!ctx) return
    this.flat(ctx)
    ctx.clearRect(0, this.top, this.width, this.height)
    for (const actor of this.actors.values()) {
      if (!actor.camera || actor.alpha < 0.01) continue
      const { camera, scene } = actor
      const x = camera.x - camera.radius * camera.focal
      const bottom = this.top + this.height
      if (camera.y + camera.radius * 1.3 < this.top || camera.y - camera.radius * 1.3 > bottom) continue

      if (scene.view === 'compare') this.halves(ctx, actor, x)
      else this.wood(ctx, actor, now)

      if (scene.view === 'whole') this.marks(ctx, actor, x)
      if (scene.view === 'core') this.drill(ctx, actor, x)
    }
    this.cover(ctx)
  }

  /** Volta o desenho para pixels da página. */
  private flat(ctx: CanvasRenderingContext2D) {
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, -this.top * this.scale)
    ctx.globalAlpha = 1
  }

  private halves(ctx: CanvasRenderingContext2D, actor: Actor, x: number) {
    const { camera, scene, alpha } = actor
    const since = scene.since ?? 0
    const until = scene.until ?? scene.trunk.size - 1
    for (const left of [true, false]) {
      ctx.save()
      ctx.beginPath()
      if (left) ctx.rect(0, this.top, x - 1.5, this.height)
      else ctx.rect(x + 1.5, this.top, this.width, this.height)
      ctx.clip()
      if (left) {
        ctx.translate(x, camera!.y)
        ctx.scale(camera!.radius, camera!.radius)
        ctx.strokeStyle = `rgba(214,190,160,${0.45 * alpha})`
        ctx.lineWidth = 1.2 / camera!.radius
        ctx.setLineDash([5 / camera!.radius, 7 / camera!.radius])
        ctx.stroke(actor.shapes.disc(until))
        ctx.setLineDash([])
      }
      this.wood(ctx, actor, 0, (left ? since : until) + 1, left)
      ctx.restore()
    }
  }

  private wood(ctx: CanvasRenderingContext2D, actor: Actor, now: number, only?: number, plain = false) {
    const { scene, shapes, camera, alpha } = actor
    const { rings, colors, size } = scene.trunk
    const shown = Math.min(size, only ?? actor.shown)
    const count = Math.ceil(shown)
    if (count < 1) return
    const comparing = scene.view === 'compare'
    const last = rings[count - 1]!
    const edge = last[0] + (last[1] - last[0]) * Math.min(1, shown - count + 1)
    const radius = camera!.radius * Math.max(0.03, edge) ** (-0.62 * actor.zoom)
    const x = camera!.x - radius * camera!.focal
    const y = camera!.y
    const px = 1 / radius
    const dim = plain ? 0 : actor.dim
    const ghost = 0.16 * (1 - actor.zoom)
    const sweep =
      actor.sweep === null || prefersStillness() ? null : 1.08 - 1.25 * smooth(((now - actor.sweep) % SWEEP_TIME) / SWEEP_TIME)

    // Só os anéis que cabem na tela, e juntos quando ficam mais finos que um pixel.
    const nearest = Math.hypot(Math.max(0, -x, x - this.width), Math.max(0, this.top - y, y - this.top - this.height))
    const farthest = Math.hypot(Math.max(x, this.width - x), Math.max(y - this.top, this.top + this.height - y))
    const step = Math.max(1, Math.ceil((1.2 * size) / radius))

    const s = this.scale
    ctx.setTransform(s * radius, 0, 0, s * radius, s * x, s * (y - this.top))
    ctx.globalAlpha = alpha
    ctx.fillStyle = '#150b07'
    ctx.fill(shapes.disc(Math.max(0, count - 2)))
    if (only === undefined ? actor.shown >= size : count === size) {
      ctx.fillStyle = '#2c1a11'
      ctx.fill(shapes.bark(false), 'evenodd')
      ctx.fillStyle = '#5a3a26'
      ctx.fill(shapes.bark(true), 'evenodd')
    }

    const end = only === undefined && ghost > 0.01 && scene.view === 'whole' && !actor.birth ? size : count
    for (let first = 0; first < end; first += step) {
      const until = Math.min(end, first + step) - 1
      const inner = rings[first]![0]
      const outer = rings[until]![1]
      if (outer * 1.16 * radius < nearest || inner * 0.84 * radius > farthest) continue

      let lit = 0
      if (!plain) for (let k = first; k <= until; k++) lit = Math.max(lit, actor.lit[k]!)
      const shade = 1 - dim * (comparing ? 0.62 : 0.36) * (1 - lit)
      const glow = sweep === null ? 0 : Math.exp(-((((inner + outer) / 2 - sweep) / 0.06) ** 2)) * 0.85
      const base = colors[(first + until) >> 1]!
      const channel = (i: 0 | 1 | 2) => {
        let value = base[i] * shade
        if (comparing) value *= 1 + 0.18 * lit
        else value += (ORANGE[i] - value) * lit
        return Math.min(255, Math.round(value + (LIGHT[i] - value) * glow))
      }
      ctx.globalAlpha = alpha * Math.max(end === size ? ghost : 0, Math.min(1, Math.max(0, shown - first)))
      ctx.fillStyle = `rgb(${channel(0)},${channel(1)},${channel(2)})`
      ctx.fill(shapes.band(first, until), 'evenodd')
      ctx.strokeStyle = 'rgba(12,5,2,.7)'
      ctx.lineWidth = 1.1 * px
      ctx.stroke(shapes.disc(until))

      const thickness = (outer - inner) * radius
      if (step === 1 && thickness > 15) {
        const lines = Math.min(9, Math.floor(thickness / 9))
        ctx.lineWidth = px
        for (let j = 1; j < lines; j++) {
          const at = j / lines + 0.04 * Math.sin(j * 5 + first)
          ctx.strokeStyle = `rgba(20,8,3,${0.1 + 0.16 * at})`
          ctx.stroke(shapes.grain(first, at))
        }
      }
    }

    ctx.globalAlpha = alpha * 0.75
    ctx.fillStyle = '#080302'
    for (const crack of scene.trunk.cracks) this.crack(ctx, scene.trunk, crack, edge * 0.93)
    this.flat(ctx)
  }

  private crack(ctx: CanvasRenderingContext2D, trunk: Trunk, crack: Trunk['cracks'][number], limit: number) {
    const to = Math.min(crack.to, limit)
    if (to <= crack.from) return
    const points = Array.from({ length: 13 }, (_, j) => {
      const at = crack.from + ((to - crack.from) * j) / 12
      const angle = crack.angle + 0.05 * Math.sin(at * 16 + crack.angle) + 0.02 * Math.sin(at * 47)
      const radius = trunk.bend(angle, at)
      return { x: Math.cos(angle), y: Math.sin(angle), radius, half: (crack.width / 2) * Math.sin(Math.PI * (j / 12) ** 0.8) }
    })
    ctx.beginPath()
    for (const p of points) ctx.lineTo(p.x * p.radius - p.y * p.half, p.y * p.radius + p.x * p.half)
    for (const p of points.reverse()) ctx.lineTo(p.x * p.radius + p.y * p.half, p.y * p.radius - p.x * p.half)
    ctx.fill()
  }

  private marks(ctx: CanvasRenderingContext2D, actor: Actor, x: number) {
    const { scene, shapes, camera, alpha } = actor
    const { radius, y } = camera!
    const { rings, bend } = scene.trunk

    if (scene.progress != null || actor.arc < 0.99) {
      ctx.lineCap = 'round'
      ctx.lineWidth = 4
      for (const [color, part] of [['rgba(255,255,255,.14)', 1], ['#ff8a3c', actor.arc]] as const) {
        ctx.globalAlpha = alpha
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.arc(x, y, radius * 1.15, -TURN / 4, -TURN / 4 + TURN * part)
        ctx.stroke()
      }
    }
    if (actor.zoom > 0.02 || actor.birth) return

    ctx.save()
    ctx.translate(x, y)
    ctx.scale(radius, radius)
    ctx.globalAlpha = alpha
    if (scene.focus != null && actor.lit[scene.focus]! < 0.5) {
      ctx.strokeStyle = 'rgba(255,255,255,.95)'
      ctx.lineWidth = 2 / radius
      ctx.stroke(shapes.disc(scene.focus))
    }
    ctx.strokeStyle = '#ff8a3c'
    ctx.lineWidth = ((scene.lit?.length ?? 0) > 12 ? 1.6 : 4.5) / radius
    actor.lit.forEach((lit, k) => {
      if (lit < 0.02) return
      ctx.globalAlpha = alpha * lit
      ctx.stroke(shapes.disc(k))
    })
    ctx.restore()

    ctx.font = "600 17px 'Hanken Grotesk Variable', sans-serif"
    ctx.textBaseline = 'middle'
    const angles = [-0.98, -0.62, -0.3, 0.3, 0.62, 0.98]
    scene.labels?.slice(0, angles.length).forEach(({ ring, text }, i) => {
      const angle = angles[i]!
      const from = bend(angle + TURN, rings[ring]![1]) * radius
      const lineX = x + Math.cos(angle) * radius * 1.1
      const lineY = y + Math.sin(angle) * radius * 1.1
      ctx.globalAlpha = alpha * actor.lit[ring]!
      ctx.strokeStyle = 'rgba(255,255,255,.85)'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(x + Math.cos(angle) * from, y + Math.sin(angle) * from)
      ctx.lineTo(lineX, lineY)
      ctx.lineTo(lineX + 14, lineY)
      ctx.stroke()
      const width = ctx.measureText(text).width
      const textX = Math.min(lineX + 20, this.width - width - 8)
      if (textX < lineX + 20) {
        ctx.fillStyle = '#000'
        ctx.fillRect(textX - 4, lineY - 12, width + 8, 24)
      }
      ctx.fillStyle = '#fff'
      ctx.fillText(text, textX, lineY)
    })
    ctx.globalAlpha = 1
  }

  /** O trado: a ferramenta que tira uma amostra do tronco sem derrubar a árvore. */
  private drill(ctx: CanvasRenderingContext2D, actor: Actor, x: number) {
    const { scene, camera, alpha } = actor
    const { radius, y } = camera!
    const tip = -1.12 + 1.12 * actor.drill
    ctx.globalAlpha = alpha
    ctx.strokeStyle = 'rgba(255,255,255,.9)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x - 1.12 * radius, y)
    ctx.lineTo(x + tip * radius, y)
    ctx.stroke()
    ctx.fillStyle = '#fff'
    for (const k of scene.lit ?? []) {
      const [inner, outer] = scene.trunk.rings[k]!
      const at = -scene.trunk.bend(Math.PI, (inner + outer) / 2)
      if (at > tip) continue
      ctx.beginPath()
      ctx.arc(x + at * radius, y, 3.4, 0, TURN)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  /** Com um anel aberto, a madeira ocupa a tela toda; aqui ela some atrás do texto. */
  private cover(ctx: CanvasRenderingContext2D) {
    if (this.veil < 0.01 || !this.veilBox) return
    const { x, y, w, h } = this.veilBox
    const fade = (gradient: CanvasGradient, from: string, to: string) => {
      gradient.addColorStop(0, from)
      gradient.addColorStop(1, to)
      ctx.fillStyle = gradient
    }
    const bottom = this.top + this.height
    ctx.globalAlpha = this.veil
    if (w < this.width * 0.8) {
      fade(ctx.createLinearGradient(x + w - 200, 0, x + w - 6, 0), 'rgba(0,0,0,0)', '#000')
      ctx.fillRect(x + w - 200, this.top, this.width, this.height)
    } else {
      fade(ctx.createLinearGradient(0, y + h - 90, 0, y + h), 'rgba(0,0,0,0)', '#000')
      ctx.fillRect(0, y + h - 90, this.width, Math.max(0, bottom - (y + h - 90)))
    }
    fade(ctx.createLinearGradient(0, y, 0, y + 80), '#000', 'rgba(0,0,0,0)')
    ctx.fillRect(0, 0, this.width, y + 80)
    ctx.globalAlpha = 1
  }
}
