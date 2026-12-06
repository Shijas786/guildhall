import { Edges } from '@react-three/drei'
import { useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'

export const PAPER = '#f3f2ee'
export const INK = '#111'
export const CREAM = '#fff'

// everything is flat fill plus an ink outline, like a pen drawing on paper
// ink outline: the mesh drawn again inside-out and pushed out along its normals
const hulls = new Map<string, THREE.Material>()
function hullMat(t: number, c: string) {
  const key = `${t}|${c}`
  let m = hulls.get(key)
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: c, side: THREE.BackSide })
    m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normalize(normal) * ${t.toFixed(4)};`) }
    m.customProgramCacheKey = () => key
    hulls.set(key, m)
  }
  return m
}
export function Hull({ t = 0.03, c = INK }: { t?: number; c?: string }) {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    const g = ref.current!
    const m = new THREE.Mesh((g.parent as THREE.Mesh).geometry, hullMat(t, c))
    g.add(m)
    return () => { g.remove(m) }
  }, [t, c])
  return <group ref={ref} />
}
export const Line = ({ t = 0.07 }: { t?: number }) => (
  <>
    <Hull t={t * 0.55} />
    <Edges threshold={50} color={INK} lineWidth={t * 45} />
  </>
)
export const Fill = ({ c = '#fff' }: { c?: string }) => <meshBasicMaterial color={c} />
export const Crease = () => null

// marker fill with pencil hatching over it, one texture per colour
const made = new Map<string, THREE.Texture>()
export function hatchOf(bg: string) {
  let t = made.get(bg)
  if (t) return t
  const c = document.createElement('canvas')
  c.width = 512; c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = bg; g.fillRect(0, 0, 512, 512)
  // uneven marker strokes, then pencil lines
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(255,255,255,${0.1 + (i % 3) * 0.06})`; g.fillRect(0, i * 20 + ((i * 7) % 5), 512, 5 + (i % 4)) }
  for (let i = -40; i < 80; i++) {
    g.strokeStyle = `rgba(17,17,17,${0.45 + ((i * 7) % 5) * 0.1})`
    g.lineWidth = 1.6 + ((i * 3) % 3) * 0.6
    const x = i * 13 + ((i * 37) % 7)
    g.beginPath(); g.moveTo(x, 0)
    for (let y = 0; y <= 512; y += 64) g.lineTo(x + y * 0.55 + Math.sin(y * 0.05 + i) * 3, y)
    g.stroke()
  }
  t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  made.set(bg, t)
  return t
}
export const hatch = hatchOf('#ffffff')
export const Hatch = ({ c = '#fff' }: { c?: string }) => <meshBasicMaterial map={hatchOf(c)} />

// a hand-drawn town facade: wobbly window frames, a door and a shopfront, one texture per building
export function facade(cols: number, floors: number, seed: number, shop: boolean, look?: { wall: string; trim: string }, bare = false) {
  const W = 96 * cols, H = 110 * floors
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  let s = seed * 9973 + 7
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  const wall = ['#fff6e6', '#fde3d6', '#e3eef8', '#fff', '#e9f3df', '#f3e6f7'][seed % 6]
  const trim = ['#e8735a', '#3d7fc0', '#3f9a6b', '#d99a2b'][seed % 4]
  g.fillStyle = look?.wall ?? wall; g.fillRect(0, 0, W, H)
  // pencil shading and a few brick marks
  for (let i = 0; i < W * H / 900; i++) { g.strokeStyle = `rgba(17,17,17,${0.05 + r() * 0.12})`; g.lineWidth = 1; const x = r() * W, y = r() * H, l = 6 + r() * 16; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (r() - 0.5) * 2); g.stroke() }
  for (let i = 0; i < 40 * cols; i++) { g.strokeStyle = 'rgba(17,17,17,.09)'; const x = r() * W * 0.35, y = r() * H; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14, y + 9); g.stroke() }
  const box = (x: number, y: number, w: number, h: number, fill?: string) => {
    if (fill) { g.fillStyle = fill; g.fillRect(x, y, w, h) }
    g.strokeStyle = '#111'; g.lineWidth = 3.2; g.lineJoin = 'round'
    g.beginPath()
    const j = () => (r() - 0.5) * 2.4
    g.moveTo(x + j(), y + j()); g.lineTo(x + w + j(), y + j()); g.lineTo(x + w + j(), y + h + j()); g.lineTo(x + j(), y + h + j()); g.closePath(); g.stroke()
  }
  if (!bare) for (let f = 0; f < floors; f++) for (let i = 0; i < cols; i++) {
    const x = i * 96 + 24, y = f * 110 + 26
    if (f === floors - 1) {
      if (shop && i > 0) { box(x - 14, y - 4, 76, 62, r() < 0.5 ? '#fff' : '#e9e7e1'); g.fillStyle = look?.trim ?? trim; for (let k = 0; k < 5; k++) if (k % 2 === 0) g.fillRect(x - 18 + k * 17, y - 22, 17, 16); box(x - 18, y - 22, 85, 16) }
      else if (i === 0) { box(x + 6, y, 38, 84, look?.trim ?? trim); g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 36, y + 46, 3, 0, 7); g.fill() }
      else box(x, y, 48, 56, r() < 0.4 ? '#222' : '#fff')
      continue
    }
    const lit = r()
    box(x, y, 48, 60, lit < 0.3 ? '#35485c' : '#dcebf7')
    g.lineWidth = 2; g.strokeStyle = lit < 0.3 ? '#fff' : '#111'
    g.beginPath(); g.moveTo(x + 24, y + 2); g.lineTo(x + 24, y + 58); g.moveTo(x + 2, y + 28); g.lineTo(x + 46, y + 28); g.stroke()
    g.strokeStyle = '#111'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 6, y + 64); g.lineTo(x + 54, y + 64 + (r() - 0.5) * 2); g.stroke()
  }
  g.strokeStyle = '#111'; g.lineWidth = 3
  for (let f = 1; f < floors; f++) { g.globalAlpha = 0.35; g.beginPath(); g.moveTo(0, f * 110 + 6); g.lineTo(W, f * 110 + 6 + (r() - 0.5) * 3); g.stroke(); g.globalAlpha = 1 }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
