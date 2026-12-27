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
  hidden: boolean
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
  /** `spent` soma os quadros mostrados, e não o relógio: se a página pesar, o voo espera em vez de pular. */
  flight: { from: Camera; to: Camera; spent: number; time: number; progress: number } | null
  /** O tronco se abrindo do centro para a borda, quando a página carrega. */
  birth: { spent: number; reach: number } | null
  shot: Shot | null
  previousShot: Shot | null
  sweep: number | null
}

const ORANGE = [255, 138, 60] as const
const SWEEP_TIME = 1900
const OVERSCAN = 0.4
/** Do tronco inteiro até um anel, e de volta. */
export const DIVE_TIME = 640
const LEAVE_TIME = 460
const STEP_TIME = 420
const MOVE_TIME = 760
const BIRTH_TIME = 620
/** Raio que já inclui a casca. */
const BARK = 1.06
/** Acima deste raio a câmera está perto de um anel, e não vendo o tronco. */
const CLOSE = 1200
/** Sobra em volta da imagem do anel de perto, em pixels. */
const SPARE = 120
/** Um quadro nunca anda mais do que isto, em milissegundos. */
const LONGEST_FRAME = 34
/** Com poucos anéis, desenhar um por um é barato e fica nítido. */
const FEW_RINGS = 24

const between01 = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Curva fechada, ou só o trecho entre os lados `from` e `to` quando o resto está fora da tela. */
function outline(path: Path2D, radii: ArrayLike<number>, from = 0, to = SIDES) {
  const x = (j: number) => COS[(j + SIDES) % SIDES]! * radii[(j + SIDES) % SIDES]!
  const y = (j: number) => SIN[(j + SIDES) % SIDES]! * radii[(j + SIDES) % SIDES]!
  path.moveTo((x(from) + x(from + 1)) / 2, (y(from) + y(from + 1)) / 2)
  for (let j = from + 1; j <= to; j++) {
    path.quadraticCurveTo(x(j), y(j), (x(j) + x(j + 1)) / 2, (y(j) + y(j + 1)) / 2)
  }
  if (to - from === SIDES) path.closePath()
}

interface Sprite {
  canvas: HTMLCanvasElement
  /** Raio do tronco na imagem, em pixels da tela. */
  radius: number
}

/** Um anel de perto, desenhado uma vez para a posição em que a câmera vai parar. */
interface Shot {
  canvas: HTMLCanvasElement
  camera: Camera
  ring: number
  scale: number
  left: number
  top: number
  width: number
  height: number
}

interface View {
  x: number
  y: number
  radius: number
}

/** Os contornos de um tronco, calculados só quando aparecem. */
class Shapes {
  private readonly edges = new Map<number, Float32Array>()
  private readonly paths = new Map<string, Path2D>()

  private sprites: Sprite[] = []

  constructor(readonly trunk: Trunk) {}

  has(radius: number) {
    return this.sprites.some((sprite) => sprite.radius === radius)
  }

  /**
   * A madeira inteira, desenhada uma vez para este tamanho. Em movimento, serve uma imagem
   * parecida que já exista: criar outra custaria um engasgo bem no meio da animação.
   */
  sprite(radius: number, exact: boolean) {
    let sprite = this.sprites.find((item) => item.radius === radius)
    if (!exact) sprite ??= this.sprites.find((item) => item.radius > radius * 0.7 && item.radius < radius * 2.6)
    if (!sprite) {
      const half = Math.ceil(radius * 1.2)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = half * 2
      const ctx = canvas.getContext('2d')!
      ctx.setTransform(radius, 0, 0, radius, half, half)
      drawWood(ctx, this, radius)
      sprite = { canvas, radius }
      this.sprites = [sprite, ...this.sprites].slice(0, 2)
    }
    return sprite
  }

  /** Contorno em um raio qualquer, para o que muda a cada quadro. */
  ringAt(radius: number) {
    const path = new Path2D()
    outline(path, Float32Array.from(COS, (_, j) => this.trunk.bend((j / SIDES) * TURN, radius)))
    return path
  }

  edge(radius: number) {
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

  /** Os veios de um anel largo, todos em um caminho só. */
  grain(path: Path2D, ring: number, lines: number, from: number, to: number) {
    const [inner, outer] = this.trunk.rings[ring]!
    const a = this.edge(inner)
    const b = this.edge(outer)
    for (let j = 1; j < lines; j++) {
      const at = j / lines + 0.04 * Math.sin(j * 5 + ring)
      outline(
        path,
        a.map((r, k) => r + (b[k]! - r) * at),
        from,
        to,
      )
    }
  }
}

interface Window {
  /** Distâncias do centro que aparecem na tela. */
  near: number
  far: number
  /** Lados do contorno que aparecem na tela. */
  from: number
  to: number
}

/** O pedaço do tronco que aparece em um retângulo, para não desenhar o resto. */
function seenFrom({ x, y, radius }: View, boxLeft: number, boxTop: number, width: number, height: number): Window {
  const left = boxLeft - x
  const right = left + width
  const above = boxTop - y
  const below = above + height
  const near = Math.hypot(Math.max(0, left, -right), Math.max(0, above, -below)) / radius
  const far = Math.hypot(Math.max(-left, right), Math.max(-above, below)) / radius
  if (left <= 0) return { near, far, from: 0, to: SIDES }
  // Centro à esquerda: só os lados virados para o retângulo aparecem.
  const side = (dy: number) => (Math.atan2(dy, left) / TURN) * SIDES
  return { near, far, from: Math.floor(side(above)) - 2, to: Math.ceil(side(below)) + 2 }
}

const WHOLE: Window = { near: 0, far: Infinity, from: 0, to: SIDES }

/** Desenha os anéis um por um. `count` e `lit` deixam mostrar só uma parte ou acender alguns. */
function drawWood(
  ctx: CanvasRenderingContext2D,
  shapes: Shapes,
  radius: number,
  { count = shapes.trunk.size, partial = 1, lit, dim = 0, seen = WHOLE }: {
    count?: number
    partial?: number
    lit?: Float32Array
    dim?: number
    seen?: Window
  } = {},
) {
  const { rings, colors, size, cracks } = shapes.trunk
  const alpha = ctx.globalAlpha
  ctx.fillStyle = '#150b07'
  ctx.fill(shapes.disc(Math.max(0, count - 2)))
  if (count === size && partial === 1) {
    ctx.fillStyle = '#2c1a11'
    ctx.fill(shapes.bark(false), 'evenodd')
    ctx.fillStyle = '#5a3a26'
    ctx.fill(shapes.bark(true), 'evenodd')
  }

  const part = seen.to - seen.from < SIDES
  const borders = new Path2D()
  const veins = new Path2D()
  // Anéis mais finos que um pixel são desenhados juntos.
  const step = Math.max(1, Math.ceil((1.2 * size) / radius))
  for (let first = 0; first < count; first += step) {
    const until = Math.min(count, first + step) - 1
    const inner = rings[first]![0]
    const outer = rings[until]![1]
    if (outer * 1.16 < seen.near || inner * 0.84 > seen.far) continue

    const glow = lit?.[first] ?? 0
    const shade = 1 - dim * 0.36 * (1 - glow)
    const base = colors[(first + until) >> 1]!
    const channel = (i: 0 | 1 | 2) => Math.round(base[i] * shade + (ORANGE[i] - base[i] * shade) * glow)
    ctx.globalAlpha = until === count - 1 ? alpha * partial : alpha
    ctx.fillStyle = `rgb(${channel(0)},${channel(1)},${channel(2)})`
    ctx.fill(shapes.band(first, until), 'evenodd')
    if (part) outline(borders, shapes.edge(outer), seen.from, seen.to)
    else borders.addPath(shapes.disc(until))

    const thickness = (outer - inner) * radius
    if (step === 1 && thickness > 15) {
      shapes.grain(veins, first, Math.min(7, Math.floor(thickness / 9)), seen.from, seen.to)
    }
  }
  ctx.globalAlpha = alpha
  ctx.strokeStyle = 'rgba(12,5,2,.7)'
  ctx.lineWidth = 1.1 / radius
  ctx.stroke(borders)
  ctx.strokeStyle = 'rgba(20,8,3,.18)'
  ctx.lineWidth = 1 / radius
  ctx.stroke(veins)

  ctx.globalAlpha = alpha * 0.75
  ctx.fillStyle = '#080302'
  for (const crack of cracks) drawCrack(ctx, shapes.trunk, crack, rings[count - 1]![1] * 0.93)
  ctx.globalAlpha = alpha
}

function drawCrack(ctx: CanvasRenderingContext2D, trunk: Trunk, crack: Trunk['cracks'][number], limit: number) {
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
  private last = 0
  private width = 0
  private height = 0
  private top = 0
  private scale = 1
  private moving = false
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
        hidden: false,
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
        shot: null,
        previousShot: null,
        sweep: null,
      }
      if (!previous && !still && !scene.growing && (scene.view === 'mini' || scene.view === 'whole')) {
        actor.birth = { spent: -70 * Math.min(6, this.actors.size), reach: 0 }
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
    if (moved) this.aim(actor, still || !actor.camera ? 0 : this.timeFor(before.view === 'ring', scene.view === 'ring'))
    this.wake()
  }

  remove(id: number, el: HTMLElement) {
    const actor = this.actors.get(id)
    if (actor?.el === el) actor.el = null
    this.wake()
  }

  /** Prepara a imagem grande de um tronco que está para ser aberto. */
  warm(id: number) {
    const actor = this.actors.get(id)
    const slot = Math.min(this.width * 0.53, Math.max(320, Math.min(760, window.innerHeight - 216)))
    actor?.shapes.sprite(Math.round((slot / 2.4) * this.scale), false)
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

  private timeFor(wasClose: boolean, close: boolean) {
    if (wasClose) return close ? STEP_TIME : LEAVE_TIME
    return close ? DIVE_TIME : MOVE_TIME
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
      if (!actor.flight) {
        this.aim(actor, 0)
        continue
      }
      actor.flight.to = this.cameraFor(actor) ?? actor.flight.to
      if (actor.scene.view === 'ring') this.shoot(actor, actor.flight.to)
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
    actor.hidden = to === null
    if (!to) {
      // A página não mostra o tronco neste tamanho de tela.
      actor.camera = null
      actor.flight = null
      return
    }
    if (actor.scene.view === 'ring') this.shoot(actor, to)
    if (time && actor.camera) {
      actor.flight = { from: { ...actor.camera }, to, spent: 0, time, progress: 0 }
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
    if (!this.root || this.frame) return
    this.last = performance.now()
    this.schedule()
  }

  private schedule() {
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number) => {
    this.frame = 0
    // Mesma velocidade em um monitor de 60 ou de 144 Hz.
    const passed = Math.min(LONGEST_FRAME, Math.max(0, now - this.last))
    const frames = passed / 16.7
    this.last = now
    const still = prefersStillness()
    let alive = false
    const near = (from: number, to: number, speed: number) => {
      if (still || Math.abs(to - from) < 0.004) return to
      alive = true
      return from + (to - from) * (1 - (1 - speed) ** frames)
    }

    let ringOpen = false
    let prepared = false
    for (const [id, actor] of this.actors) {
      const { scene, flight, birth } = actor
      const size = scene.trunk.size
      actor.alpha = near(actor.alpha, actor.el && !actor.hidden ? 1 : 0, 0.13)
      if (!actor.el && actor.alpha === 0) {
        this.actors.delete(id)
        continue
      }
      if (actor.el && scene.view === 'ring') ringOpen = true

      if (flight) {
        alive = true
        const { from, to } = flight
        flight.spent += passed
        const t = Math.min(1, flight.spent / flight.time)
        const eased = smooth(t)
        flight.progress = eased
        const radius = from.radius * (to.radius / from.radius) ** eased
        // Aproximar e andar no mesmo ritmo.
        const span = 1 / from.radius - 1 / to.radius
        const walked = Math.abs(span) < 1e-6 ? eased : (1 / from.radius - 1 / radius) / span
        if (from.radius <= CLOSE && to.radius > CLOSE) {
          // Quem mostra o mergulho é `dive`; a câmera só muda de lado na metade.
          actor.camera = eased < 0.5 ? from : to
        } else if (from.radius > CLOSE && to.radius <= CLOSE) {
          actor.camera = { ...to, radius: to.radius * mix(1.3, 1, eased) }
        } else {
          actor.camera = {
            radius,
            focal: mix(from.focal, to.focal, walked),
            x: mix(from.x, to.x, eased),
            y: mix(from.y, to.y, eased),
          }
        }
        if (t === 1) {
          actor.camera = to
          actor.flight = null
        }
      }

      if (birth) {
        alive = true
        const size = actor.camera ? this.spriteRadius(actor) : 0
        if (size && !actor.shapes.has(size)) {
          // Uma imagem por quadro, e só depois o tronco começa a abrir.
          if (!prepared) actor.shapes.sprite(size, false)
          prepared = true
        } else if (size) {
          birth.spent += passed
          const t = between01(birth.spent, 0, BIRTH_TIME)
          birth.reach = BARK * (1 - (1 - t) ** 3)
          if (t === 1) actor.birth = null
        }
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

    this.moving = alive
    this.draw(now)
    if (alive && !this.frame) this.schedule()
  }

  private draw(now = performance.now()) {
    const ctx = this.canvas?.getContext('2d')
    if (!ctx) return
    this.flat(ctx)
    ctx.clearRect(0, this.top, this.width, this.height)
    for (const actor of this.actors.values()) {
      if (!actor.camera || actor.alpha < 0.01) continue
      const { flight } = actor
      if (actor.scene.view === 'ring') {
        this.dive(ctx, actor)
        continue
      }
      const leaving = flight !== null && flight.from.radius > CLOSE
      const { alpha } = actor
      if (leaving) actor.alpha *= between01(flight.progress, 0.1, 0.7)
      this.trunk(ctx, actor, now)
      actor.alpha = alpha
      if (leaving && actor.shot) {
        const { camera } = actor.shot
        this.show(ctx, actor.shot, camera.x, camera.y, mix(1, 0.8, flight.progress), alpha * (1 - between01(flight.progress, 0, 0.14)))
      }
    }
    this.cover(ctx)
  }

  private trunk(ctx: CanvasRenderingContext2D, actor: Actor, now: number) {
    const { radius, focal, x: at, y } = actor.camera!
    const x = at - radius * focal
    if (y + radius * 1.3 < this.top || y - radius * 1.3 > this.top + this.height) return
    if (actor.scene.view === 'compare') this.halves(ctx, actor, x)
    else this.wood(ctx, actor, now)
    this.flat(ctx)
    if (actor.scene.view === 'whole') this.marks(ctx, actor, x)
    if (actor.scene.view === 'core') this.drill(ctx, actor, x)
  }

  /** Volta o desenho para pixels da página. */
  private flat(ctx: CanvasRenderingContext2D) {
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, -this.top * this.scale)
    ctx.globalAlpha = 1
  }

  /** Volta para a medida do tronco: 1 é a borda de hoje. */
  private zoom(ctx: CanvasRenderingContext2D, { x, y, radius }: View) {
    const s = this.scale
    ctx.setTransform(s * radius, 0, 0, s * radius, s * x, s * (y - this.top))
  }

  /** Tamanho da imagem pronta: o de um lugar onde o tronco para, nunca o do meio do voo. */
  private spriteRadius({ camera, flight }: Actor) {
    const stops = flight ? [flight.from.radius, flight.to.radius] : [camera!.radius]
    const resting = stops.filter((radius) => radius <= CLOSE)
    return Math.round((resting.length ? Math.max(...resting) : 320) * this.scale)
  }

  private shoot(actor: Actor, camera: Camera) {
    const ring = actor.scene.ring ?? 0
    const box = this.veilBox!
    const { shot } = actor
    const same =
      shot?.ring === ring && shot.scale === this.scale && shot.camera.radius === camera.radius && shot.camera.x === camera.x && shot.camera.y === camera.y
    if (same) return
    actor.previousShot = shot

    // Uma sobra em volta, que some aos poucos, esconde a emenda com a imagem do tronco.
    const left = Math.floor(box.x - SPARE)
    const top = Math.floor(box.y - SPARE)
    const width = Math.ceil(box.w + SPARE * 2)
    const height = Math.ceil(box.h + 110 + SPARE * 2)
    const canvas = document.createElement('canvas')
    canvas.width = width * this.scale
    canvas.height = height * this.scale
    const ctx = canvas.getContext('2d')!
    const view = { x: camera.x - camera.radius * camera.focal, y: camera.y, radius: camera.radius }
    const s = this.scale
    ctx.setTransform(s * view.radius, 0, 0, s * view.radius, s * (view.x - left), s * (view.y - top))
    const lit = new Float32Array(actor.scene.trunk.size)
    lit[ring] = 1
    drawWood(ctx, actor.shapes, view.radius, { lit, dim: 1, seen: seenFrom(view, left, top, width, height) })

    ctx.setTransform(s, 0, 0, s, 0, 0)
    ctx.globalCompositeOperation = 'destination-in'
    for (const [x, y] of [[width, 0], [0, height]] as const) {
      const fade = ctx.createLinearGradient(0, 0, x, y)
      const part = (SPARE - 10) / Math.max(x, y)
      fade.addColorStop(0, 'rgba(0,0,0,0)')
      fade.addColorStop(part, '#000')
      fade.addColorStop(1 - part, '#000')
      fade.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = fade
      ctx.fillRect(0, 0, width, height)
    }
    actor.shot = { canvas, camera, ring, scale: s, left, top, width, height }
  }

  /**
   * Chegar a um anel. Nenhum anel é desenhado aqui: a imagem do tronco cresce só até onde
   * continua nítida e se funde com a imagem do anel de perto.
   */
  private dive(ctx: CanvasRenderingContext2D, actor: Actor) {
    const { camera, shapes, flight, alpha, shot, previousShot } = actor
    if (!shot) return
    if (!flight) return this.show(ctx, shot, shot.camera.x, shot.camera.y, 1, alpha)

    const { from, to, progress } = flight
    if (from.radius > CLOSE) {
      // De um anel para o vizinho: as duas imagens deslizam juntas enquanto trocam.
      const way = Math.max(-160, Math.min(160, (to.focal - from.focal) * to.radius))
      if (previousShot) this.show(ctx, previousShot, to.x - way * progress, camera!.y, 1, alpha)
      this.show(ctx, shot, to.x + way * (1 - progress), camera!.y, 1, alpha * progress)
      return
    }

    const x = mix(from.x + (to.focal - from.focal) * from.radius, to.x, progress)
    const y = mix(from.y, to.y, progress)
    const trunk = alpha * (1 - between01(progress, 0.3, 0.65))
    if (trunk > 0) {
      const radius = from.radius * mix(1, 2.6, progress)
      const view = { x: x - to.focal * radius, y, radius }
      ctx.globalAlpha = trunk
      this.stamp(ctx, actor, view, this.spriteRadius(actor))
      this.zoom(ctx, view)
      ctx.fillStyle = '#ff8a3c'
      ctx.globalAlpha = trunk * between01(progress, 0, 0.2)
      ctx.fill(shapes.band(shot.ring, shot.ring), 'evenodd')
      this.flat(ctx)
    }
    this.show(ctx, shot, x, y, mix(0.5, 1, progress), alpha * between01(progress, 0.2, 0.55))
  }

  /** Mostra a imagem de um anel de perto, com o anel em `x`, `y`. */
  private show(ctx: CanvasRenderingContext2D, shot: Shot, x: number, y: number, zoom: number, alpha: number) {
    if (alpha <= 0) return
    ctx.globalAlpha = alpha
    ctx.drawImage(
      shot.canvas,
      x + (shot.left - shot.camera.x) * zoom,
      y + (shot.top - shot.camera.y) * zoom,
      shot.width * zoom,
      shot.height * zoom,
    )
    ctx.globalAlpha = 1
  }

  /** Cola a imagem da madeira, cortada no raio `edge` quando o tronco ainda não está inteiro. */
  private stamp(ctx: CanvasRenderingContext2D, actor: Actor, view: View, size: number, edge = Infinity) {
    const { canvas, radius } = actor.shapes.sprite(size, !this.moving)
    ctx.save()
    if (edge < BARK) {
      this.zoom(ctx, view)
      ctx.clip(actor.shapes.ringAt(edge))
    }
    const s = this.scale
    const ratio = (view.radius * s) / radius
    let left = view.x * s
    let top = (view.y - this.top) * s
    // Parado, cada pixel da imagem cai em um pixel da tela.
    if (Math.abs(ratio - 1) < 0.002) {
      left = Math.round(left)
      top = Math.round(top)
      ctx.setTransform(1, 0, 0, 1, left, top)
    } else {
      ctx.setTransform(ratio, 0, 0, ratio, left, top)
    }
    ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
    ctx.restore()
  }

  private halves(ctx: CanvasRenderingContext2D, actor: Actor, x: number) {
    const { scene, shapes, alpha } = actor
    const { rings, size } = scene.trunk
    const { y, radius } = actor.camera!
    const view = { x, y, radius }
    const since = scene.since ?? 0
    const until = scene.until ?? size - 1
    const edge = (ring: number) => (ring === size - 1 ? Infinity : rings[ring]![1])
    const sprite = this.spriteRadius(actor)
    const half = (left: boolean) => {
      ctx.save()
      ctx.beginPath()
      if (left) ctx.rect(0, this.top, x - 1.5, this.height)
      else ctx.rect(x + 1.5, this.top, this.width, this.height)
      ctx.clip()
      ctx.globalAlpha = alpha
    }

    half(true)
    this.stamp(ctx, actor, view, sprite, edge(since))
    this.zoom(ctx, view)
    ctx.strokeStyle = 'rgba(214,190,160,.45)'
    ctx.lineWidth = 1.2 / radius
    ctx.setLineDash([5 / radius, 7 / radius])
    ctx.stroke(shapes.disc(until))
    ctx.restore()

    half(false)
    this.stamp(ctx, actor, view, sprite, edge(until))
    this.zoom(ctx, view)
    ctx.globalAlpha = alpha * 0.62 * actor.dim
    ctx.fillStyle = '#000'
    ctx.fill(shapes.disc(since))
    ctx.restore()
  }

  private wood(ctx: CanvasRenderingContext2D, actor: Actor, now: number) {
    const { scene, shapes, camera, alpha, birth } = actor
    if (birth) {
      if (birth.reach < 0.01) return
      const { radius, focal, x, y } = camera!
      ctx.globalAlpha = alpha
      this.stamp(ctx, actor, { x: x - radius * focal, y, radius }, this.spriteRadius(actor), birth.reach)
      return
    }
    const { rings, size } = scene.trunk
    const shown = Math.min(size, actor.shown)
    const count = Math.ceil(shown)
    if (count < 1) return
    const whole = shown >= size
    const partial = Math.min(1, shown - count + 1)
    const last = rings[count - 1]!
    const edge = last[0] + (last[1] - last[0]) * partial
    const radius = camera!.radius * Math.max(0.03, edge) ** (-0.62 * actor.zoom)
    const view = { x: camera!.x - radius * camera!.focal, y: camera!.y, radius }

    ctx.save()
    ctx.globalAlpha = alpha
    const sprite = this.spriteRadius(actor)
    if (!whole && count <= FEW_RINGS && actor.zoom > 0.5) {
      this.zoom(ctx, view)
      drawWood(ctx, shapes, radius, { count, partial, lit: actor.lit, dim: actor.dim })
    } else {
      // Anéis mais novos que a data escolhida viram um rastro.
      const ghost = scene.view === 'whole' && !whole ? 0.16 * (1 - actor.zoom) : 0
      if (ghost > 0.01) {
        ctx.globalAlpha = alpha * ghost
        this.stamp(ctx, actor, view, sprite)
        ctx.globalAlpha = alpha
      }
      this.stamp(ctx, actor, view, sprite, whole ? Infinity : edge)
      this.zoom(ctx, view)
      if (actor.dim > 0.01) {
        ctx.globalAlpha = alpha * 0.36 * actor.dim
        ctx.fillStyle = '#000'
        ctx.fill(shapes.disc(count - 1))
      }
      ctx.fillStyle = '#ff8a3c'
      actor.lit.forEach((lit, k) => {
        if (lit < 0.02 || k >= count) return
        ctx.globalAlpha = alpha * lit
        ctx.fill(shapes.band(k, k), 'evenodd')
      })
    }
    if (actor.sweep !== null && !prefersStillness()) this.light(ctx, actor, view, now)
    ctx.restore()
  }

  /** A luz da busca: faixas de claridade pintadas só por cima da madeira. */
  private light(ctx: CanvasRenderingContext2D, actor: Actor, view: View, now: number) {
    const at = 1.08 - 1.25 * smooth(((now - actor.sweep!) % SWEEP_TIME) / SWEEP_TIME)
    if (at <= 0.02) return
    this.zoom(ctx, view)
    const path = actor.shapes.ringAt(at)
    ctx.globalCompositeOperation = 'source-atop'
    ctx.strokeStyle = '#ffeed2'
    for (const [width, strength] of [[0.2, 0.12], [0.14, 0.16], [0.09, 0.22], [0.05, 0.28], [0.02, 0.3]] as const) {
      ctx.globalAlpha = actor.alpha * strength
      ctx.lineWidth = width
      ctx.stroke(path)
    }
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
