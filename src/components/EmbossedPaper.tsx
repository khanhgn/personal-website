'use client'

import { useTheme } from 'next-themes'
import { useEffect, useRef } from 'react'

// Blind embossing for the page's paper. The sheet is blank, in the page's own colour, until the
// pointer passes over it; then a small repeat just surfaces, crests first, and settles flat again.
//
// Each pattern is a greyscale height map that tiles (white is high). To change one, put a new
// tile in public/paper/ or edit scripts/paper-patterns.py, which draws these two.

type Rgb = [number, number, number]
type Paper = {
  src: string
  width: number // of one repeat, in CSS pixels
  light: Rgb // colour of the edges that face the light
  shade: Rgb // and of those that face away
  strength: number // 0 to 1: how far the relief departs from the paper colour
}

const PAPERS: Record<'light' | 'dark', Paper> = {
  light: { src: '/paper/damask.webp', width: 128, light: [255, 254, 250], shade: [150, 138, 114], strength: 0.26 },
  dark: { src: '/paper/kiku.webp', width: 112, light: [128, 122, 110], shade: [0, 0, 0], strength: 0.24 },
}

const RADIUS = 230 // how far around the pointer the paper lifts, in CSS pixels
const RISE_MS = 170 // how quickly it comes up
const SETTLE_MS = 1100 // and how slowly it goes down
const AT_REST = 0 // relief left when nothing is touching the sheet; 0 is blank paper
const BEHIND_TEXT = 0.6 // how much of the relief is kept under the reading column
const COLUMN = 640 // width of that column, as in Container
const CELL = 16 // resolution of the lift, in CSS pixels

const VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0;
  gl_Position = vec4(corner, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D pattern, lift;
uniform vec2 view, tile, field;   // CSS pixels
uniform float dpr, scroll, rest, strength;
uniform vec3 light, shade;
out vec4 color;

float height(vec2 p) { return texture(pattern, p / tile + vec2(0.5, 0.0)).r; }

// four taps, so the coarse grid never shows
float raised(vec2 p) {
  vec2 o = vec2(${CELL / 2}.0, -${CELL / 2}.0);
  return 0.25 * (texture(lift, (p + o.xx) / field).r + texture(lift, (p + o.xy) / field).r
               + texture(lift, (p + o.yx) / field).r + texture(lift, (p + o.yy) / field).r);
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x / dpr, view.y - gl_FragCoord.y / dpr);
  vec2 page = screen + vec2(0.0, scroll);
  vec2 sheet = page - vec2(view.x * 0.5, 0.0);
  float r = raised(page), h = height(sheet);

  // the ornament surfaces from its highest point down
  float out_ = max(rest, smoothstep(0.0, 0.7, h - 1.0 + 1.7 * r) * mix(0.6, 1.0, r));
  vec2 e = vec2(0.5, 0.0);
  vec2 slope = tile.x * 0.0125 * out_ * vec2(height(sheet + e.xy) - height(sheet - e.xy), height(sheet + e.yx) - height(sheet - e.yx)) / (2.0 * e.x);

  float lit = tanh(1.5 * dot(slope, vec2(0.62, 0.78)));   // lamp at the top left
  float text = 1.0 - smoothstep(${COLUMN / 2}.0, ${COLUMN / 2 + 90}.0, abs(sheet.x));
  // anything that is nearly level stays exactly the page's colour
  float a = max(abs(lit) - 0.03, 0.0) * strength * mix(1.0, ${BEHIND_TEXT}, text);
  // a grain of noise keeps the faint gradients from banding
  a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0 * step(0.002, a);
  color = vec4((lit > 0.0 ? light : shade) / 255.0, 1.0) * clamp(a, 0.0, 1.0);
}`

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program
  console.error('EmbossedPaper:', gl.getProgramInfoLog(program))
  gl.deleteProgram(program)
  return null
}

// How far each patch of paper is raised, on a coarse grid that scrolls with the page. Rows wrap
// round, so scrolling only has to clear the ones that come into view.
class Lift {
  cols: number
  rows: number
  level: Float32Array
  private pull: Float32Array
  private top: number

  constructor(width: number, height: number, scroll: number) {
    this.cols = Math.ceil(width / CELL) + 1
    this.rows = Math.ceil(height / CELL) + 3
    this.level = new Float32Array(this.cols * this.rows)
    this.pull = new Float32Array(this.cols * this.rows)
    this.top = Math.floor(scroll / CELL) - 1
  }

  private row(y: number) {
    return (((y % this.rows) + this.rows) % this.rows) * this.cols
  }

  scrollTo(scroll: number) {
    const top = Math.floor(scroll / CELL) - 1
    const moved = top - this.top
    const fresh = Math.min(Math.abs(moved), this.rows)
    for (let i = 0; i < fresh; i++) {
      const at = this.row(moved > 0 ? top + this.rows - 1 - i : top + i)
      this.level.fill(0, at, at + this.cols)
      this.pull.fill(0, at, at + this.cols)
    }
    this.top = top
  }

  // Pull the paper up along the line the pointer took since the last frame.
  stroke(x0: number, y0: number, x1: number, y1: number) {
    const dx = x1 - x0
    const dy = y1 - y0
    const length2 = dx * dx + dy * dy
    const first = Math.max(this.top, Math.floor((Math.min(y0, y1) - RADIUS) / CELL))
    const last = Math.min(this.top + this.rows - 1, Math.ceil((Math.max(y0, y1) + RADIUS) / CELL))
    for (let j = first; j <= last; j++) {
      const at = this.row(j)
      const y = (j + 0.5) * CELL
      for (let i = 0; i < this.cols; i++) {
        const x = (i + 0.5) * CELL
        const t = length2 ? Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / length2)) : 0
        // fully up for the first quarter of the radius, then easing down to nothing
        const near = Math.min(1, (1 - Math.hypot(x - x0 - t * dx, y - y0 - t * dy) / RADIUS) / 0.75)
        if (near > 0) this.pull[at + i] = Math.max(this.pull[at + i], near * near * (3 - 2 * near))
      }
    }
  }

  // Returns false once the paper has come to rest: flat, or held up by a pointer that isn't moving.
  settle(ms: number, held: boolean) {
    const sink = Math.exp(-ms / SETTLE_MS)
    const follow = 1 - Math.exp(-ms / RISE_MS)
    let moving = false
    for (let i = 0; i < this.level.length; i++) {
      const gap = this.pull[i] - this.level[i]
      this.level[i] += gap * follow
      this.pull[i] *= sink
      if (this.pull[i] < 0.004 && this.level[i] < 0.004) this.pull[i] = this.level[i] = 0
      if (Math.abs(gap) > 0.005 || (!held && this.level[i] > 0)) moving = true
    }
    return moving
  }
}

function emboss(canvas: HTMLCanvasElement, paper: Paper) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' })
  const program = gl && compile(gl)
  if (!gl || !program) return () => {} // plain paper, as before

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const at = { scroll: uniform('scroll'), view: uniform('view'), dpr: uniform('dpr'), field: uniform('field') }
  const texture = (unit: number, wrapX: number, filter: number) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapX)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    return t
  }
  const pattern = texture(0, gl.REPEAT, gl.LINEAR_MIPMAP_LINEAR)
  const lifted = texture(1, gl.CLAMP_TO_EDGE, gl.LINEAR)

  let lift: Lift
  let pointer: { x: number; y: number } | null = null // in the window
  let last: { x: number; y: number } | null = null // on the page
  let frame = 0
  let then = 0
  let ready = false
  let stopped = false

  const draw = (now: number) => {
    frame = 0
    const ms = Math.min(Math.max(now - then, 0), 50)
    then = now
    const scroll = window.scrollY
    lift.scrollTo(scroll)
    if (pointer) {
      const here = { x: pointer.x, y: pointer.y + scroll }
      lift.stroke((last ?? here).x, (last ?? here).y, here.x, here.y)
      last = here
    }
    const moving = !still && lift.settle(ms, pointer !== null)
    gl.activeTexture(gl.TEXTURE1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, lift.cols, lift.rows, 0, gl.RED, gl.FLOAT, lift.level)
    gl.uniform1f(at.scroll, scroll)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (moving) frame = requestAnimationFrame(draw)
  }
  const wake = () => {
    if (!ready || frame || stopped) return
    then = performance.now() - 16
    frame = requestAnimationFrame(draw)
  }

  const resize = () => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    gl.viewport(0, 0, canvas.width, canvas.height)
    lift = new Lift(width, height, window.scrollY)
    gl.uniform2f(at.view, width, height)
    gl.uniform1f(at.dpr, dpr)
    gl.uniform2f(at.field, lift.cols * CELL, lift.rows * CELL)
    wake()
  }
  const move = (x: number, y: number) => {
    pointer = { x, y }
    wake()
  }
  const leave = () => {
    pointer = last = null
    wake()
  }
  const onPointer = (e: PointerEvent) => e.pointerType !== 'touch' && move(e.clientX, e.clientY)
  // touch events keep coming while a finger scrolls the page; pointer events stop
  const onTouch = (e: TouchEvent) => move(e.touches[0].clientX, e.touches[0].clientY)
  const onLost = () => {
    stopped = true
    canvas.classList.remove('is-ready')
  }

  gl.useProgram(program)
  gl.uniform1i(uniform('pattern'), 0)
  gl.uniform1i(uniform('lift'), 1)
  gl.uniform1f(uniform('rest'), AT_REST)
  gl.uniform1f(uniform('strength'), paper.strength)
  gl.uniform3fv(uniform('light'), paper.light)
  gl.uniform3fv(uniform('shade'), paper.shade)
  resize()

  const image = new Image()
  image.onload = () => {
    if (stopped) return
    gl.activeTexture(gl.TEXTURE0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform2f(uniform('tile'), paper.width, (paper.width * image.height) / image.width)
    ready = true
    wake()
    canvas.classList.add('is-ready')
  }
  image.src = paper.src

  const passive = { passive: true }
  window.addEventListener('resize', resize)
  window.addEventListener('scroll', wake, passive)
  canvas.addEventListener('webglcontextlost', onLost)
  if (!still) {
    window.addEventListener('pointermove', onPointer, passive)
    document.documentElement.addEventListener('pointerleave', leave)
    window.addEventListener('touchstart', onTouch, passive)
    window.addEventListener('touchmove', onTouch, passive)
    window.addEventListener('touchend', leave)
    window.addEventListener('touchcancel', leave)
  }

  return () => {
    stopped = true
    cancelAnimationFrame(frame)
    canvas.classList.remove('is-ready')
    window.removeEventListener('resize', resize)
    window.removeEventListener('scroll', wake)
    canvas.removeEventListener('webglcontextlost', onLost)
    window.removeEventListener('pointermove', onPointer)
    document.documentElement.removeEventListener('pointerleave', leave)
    window.removeEventListener('touchstart', onTouch)
    window.removeEventListener('touchmove', onTouch)
    window.removeEventListener('touchend', leave)
    window.removeEventListener('touchcancel', leave)
    gl.deleteTexture(pattern)
    gl.deleteTexture(lifted)
    gl.deleteProgram(program)
  }
}

export function EmbossedPaper() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    if (canvas.current && resolvedTheme) return emboss(canvas.current, PAPERS[resolvedTheme === 'dark' ? 'dark' : 'light'])
  }, [resolvedTheme])

  return <canvas ref={canvas} className="embossed-paper" aria-hidden="true" />
}
