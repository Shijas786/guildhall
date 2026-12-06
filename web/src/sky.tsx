import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { create } from 'zustand'
import { sfx } from './sound'

export type Weather = 'clear' | 'cloudy' | 'rain' | 'fog'
const DAY = 240 // seconds for a full day

// live values the scene reads every frame
export const sky = { t: 0.2, night: 0, rain: 0, cloud: 0, fog: 0, wind: 0 }

export const useSky = create<{ part: string; weather: Weather; skip: () => void; gust: () => void; cycle: () => void }>((set, get) => ({
  part: 'Morning',
  weather: 'clear',
  skip: () => { sky.t = ({ Morning: 0.4, Noon: 0.72, Evening: 0.08 } as Record<string, number>)[get().part] },
  gust: () => { gustUntil = performance.now() / 1000 + 7; sfx.wind() },
  cycle: () => { const w: Weather[] = ['clear', 'cloudy', 'rain', 'fog']; set({ weather: w[(w.indexOf(get().weather) + 1) % 4] }) },
}))

// time, sky colour, paper tint, exposure
const KEYS: [number, string, string, number][] = [
  [0, '#ffd9c2', '#fff0e6', 0.9],
  [0.12, '#dff0fb', '#fff6ea', 1],
  [0.4, '#cfe9ff', '#ffffff', 1.04],
  [0.66, '#d9ecfa', '#fff3e0', 1],
  [0.86, '#ffc493', '#ffe4c8', 0.92],
  [1, '#ffd9c2', '#fff0e6', 0.9],
]
let gustUntil = 0
let nextGust = 18
const partOf = (t: number) => (t < 0.33 ? 'Morning' : t < 0.66 ? 'Noon' : 'Evening')
const ease = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, k)

export function SkyRig() {
  const { scene, gl } = useThree()
  const sun = useRef<THREE.DirectionalLight>(null)
  const rain = useRef<THREE.InstancedMesh>(null)
  const clouds = useRef<THREE.Group>(null)
  const tint = useRef<HTMLDivElement | null>(null)
  const next = useRef(30)
  const a = useMemo(() => new THREE.Color(), [])
  const b = useMemo(() => new THREE.Color(), [])
  const grey = useMemo(() => new THREE.Color(), [])
  const o = useMemo(() => new THREE.Object3D(), [])
  useEffect(() => {
    gl.toneMapping = THREE.LinearToneMapping
    scene.background = new THREE.Color('#dff0fb')
    scene.fog = new THREE.Fog('#dff0fb', 70, 150)
    const d = document.createElement('div')
    d.className = 'tint'
    document.body.appendChild(d)
    tint.current = d
    return () => { d.remove() }
  }, [gl, scene])
  useFrame(({ clock }, dt) => {
    const st = useSky.getState()
    sky.t = (sky.t + dt / DAY) % 1
    const t = sky.t
    const p = partOf(t)
    if (p !== st.part) useSky.setState({ part: p })
    if (clock.elapsedTime > next.current) {
      next.current = clock.elapsedTime + 28 + Math.random() * 30
      const r = Math.random()
      useSky.setState({ weather: r < 0.4 ? 'clear' : r < 0.65 ? 'cloudy' : r < 0.88 ? 'rain' : 'fog' })
    }
    const w = useSky.getState().weather
    const k = dt * 0.6
    sky.rain = ease(sky.rain, w === 'rain' ? 1 : 0, k)
    sky.cloud = ease(sky.cloud, w === 'clear' ? 0.15 : w === 'fog' ? 0.5 : 1, k)
    sky.fog = ease(sky.fog, w === 'fog' ? 1 : w === 'rain' ? 0.35 : 0, k)
    const nowS = performance.now() / 1000
    if (clock.elapsedTime > nextGust) { nextGust = clock.elapsedTime + 26 + Math.random() * 30; gustUntil = nowS + 6 + Math.random() * 4; sfx.wind() }
    sky.wind = ease(sky.wind, Math.max(nowS < gustUntil ? 1 : 0, sky.rain * 0.55), dt * 0.9)
    sky.night = 0

    let i = 0
    while (KEYS[i + 1][0] < t) i++
    const f = (t - KEYS[i][0]) / (KEYS[i + 1][0] - KEYS[i][0])
    const dull = sky.cloud * 0.35 + sky.rain * 0.25
    a.set(KEYS[i][1]).lerp(b.set(KEYS[i + 1][1]), f)
    grey.set('#aab4bf').multiplyScalar(1 - sky.night * 0.75)
    a.lerp(grey, dull)
    ;(scene.background as THREE.Color).copy(a)
    const fog = scene.fog as THREE.Fog
    fog.color.copy(a)
    fog.near = 70 - sky.fog * 52
    fog.far = 150 - sky.fog * 78
    gl.toneMappingExposure = (KEYS[i][3] + (KEYS[i + 1][3] - KEYS[i][3]) * f) * (1 - dull * 0.22)
    if (tint.current) tint.current.style.background = '#' + a.set(KEYS[i][2]).lerp(b.set(KEYS[i + 1][2]), f).lerp(grey.set('#dfe4ea'), dull * 0.6).getHexString()
    if (sun.current) {
      const ang = (0.14 + t * 0.72) * Math.PI
      // the sun dips for a moment between evening and the next morning
      const up = THREE.MathUtils.smoothstep(t, 0, 0.04) * (1 - THREE.MathUtils.smoothstep(t, 0.96, 1))
      sun.current.position.set(-Math.cos(ang) * 26, 6 + Math.sin(ang) * 20, 10)
      sun.current.intensity = 2.6 * up * (1 - dull * 0.8)
    }
    if (rain.current) {
      rain.current.visible = sky.rain > 0.03
      if (rain.current.visible) {
        const n = Math.floor(900 * sky.rain)
        for (let j = 0; j < n; j++) {
          const s = j * 12.9898
          const y = 22 - ((clock.elapsedTime * (17 + (j % 7)) + j * 1.7) % 22)
          o.position.set(((Math.sin(s) * 43758.5) % 1) * 38 + y * (0.12 + sky.wind * 0.3), y, 4 + ((Math.sin(s * 1.7) * 24634.6) % 1) * 30)
          o.rotation.z = -0.12 - sky.wind * 0.3
          o.updateMatrix()
          rain.current.setMatrixAt(j, o.matrix)
        }
        rain.current.count = n
        rain.current.instanceMatrix.needsUpdate = true
      }
    }
    clouds.current?.children.forEach((c, j) => {
      c.position.x = ((clock.elapsedTime * (0.5 + (j % 3) * 0.2) + j * 17) % 90) - 45
      ;((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (0.05 + sky.cloud * 0.13) * (1 - sky.night * 0.6)
    })
  })
  return (
    <>
      <hemisphereLight args={['#fff', '#888', 1.1]} />
      <directionalLight ref={sun} color="#fff" intensity={2.6} position={[-14, 22, 8]} castShadow shadow-bias={-0.0004} shadow-mapSize={[4096, 4096]} shadow-camera-left={-30} shadow-camera-right={30} shadow-camera-top={30} shadow-camera-bottom={-30} shadow-radius={6} />
      <instancedMesh ref={rain} args={[undefined, undefined, 900]} frustumCulled={false} visible={false}>
        <boxGeometry args={[0.025, 0.7, 0.025]} />
        <meshBasicMaterial color="#6f8fb3" transparent opacity={0.55} />
      </instancedMesh>
      {/* cloud shadows drifting over the town */}
      <group ref={clouds}>
        {Array.from({ length: 7 }, (_, j) => (
          <mesh key={j} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, -14 + j * 6]} scale={[1.8 + (j % 3) * 0.5, 1, 1]}>
            <circleGeometry args={[4 + (j % 2) * 2, 24]} />
            <meshBasicMaterial color="#1b2a3a" transparent opacity={0.1} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </>
  )
}
