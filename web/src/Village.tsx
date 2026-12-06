import { Canvas, useFrame } from '@react-three/fiber'
import { Edges, Html, OrbitControls, PerformanceMonitor } from '@react-three/drei'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { CREAM, Crease, Fill, Hatch, Hull, INK, Line, facade, hatchOf } from './ink'
import { sfx } from './sound'
import { sky, SkyRig } from './sky'
import { useGuild, type AgentId, STAGES } from './store'
import { theme } from './themes'

// one little ink person: pill body, round head, two stubby legs
// what each main agent has earned so far: its own things, one more per level
function gear(id: AgentId | undefined, L: number) {
  const M = ({ p, r, s, c, children }: { p: [number, number, number]; r?: [number, number, number]; s?: [number, number, number]; c?: string; children: React.ReactNode }) => <mesh position={p} rotation={r} scale={s} castShadow>{children}<Fill c={c} /><Hull t={0.02} c="#333" /></mesh>
  const g: { hand?: React.ReactNode; back?: React.ReactNode; head?: React.ReactNode; chest?: React.ReactNode } = {}
  if (!id || L < 2) return g
  if (id === 'scout') {
    g.hand = <group position={[0.1, -0.32, 0.08]}><M p={[0, 0.12, 0]} c="#6bb3ee"><torusGeometry args={[0.09, 0.025, 8, 16]} /></M><M p={[0, -0.02, 0]} c="#8a5a36"><cylinderGeometry args={[0.02, 0.02, 0.14, 6]} /></M></group>
    if (L >= 3) g.back = <M p={[0, 0.62, -0.24]} c="#c98b4e"><boxGeometry args={[0.3, 0.36, 0.16]} /></M>
    if (L >= 4) g.head = <group position={[0, 1.3, 0]}><M p={[0, 0, 0]} c="#c98b4e"><cylinderGeometry args={[0.32, 0.32, 0.03, 16]} /></M><M p={[0, 0.07, 0]} c="#c98b4e"><cylinderGeometry args={[0.16, 0.19, 0.14, 12]} /></M><M p={[0.2, -0.55, -0.26]} r={[0.5, 0, 0.4]} c="#444"><cylinderGeometry args={[0.035, 0.05, 0.5, 8]} /></M></group>
  }
  if (id === 'scribe') {
    g.head = <M p={[0.2, 1.3, -0.02]} r={[0, 0, -0.5]} c="#fff"><coneGeometry args={[0.035, 0.36, 6]} /></M>
    if (L >= 3) g.hand = <M p={[0.08, -0.3, 0.06]} r={[0, 0, Math.PI / 2]} c="#fff3d6"><cylinderGeometry args={[0.05, 0.05, 0.3, 10]} /></M>
    if (L >= 4) g.back = <group position={[0, 0.5, -0.25]}>{[0, 1, 2].map((i) => <M key={i} p={[0, i * 0.1, 0]} c={['#f59a7a', '#6bb3ee', '#ffc94d'][i]}><boxGeometry args={[0.3 - i * 0.03, 0.09, 0.2]} /></M>)}</group>
  }
  if (id === 'rival') {
    g.back = <M p={[0, 0.58, -0.2]} r={[0.12, 0, 0]} c="#5b3fb0"><boxGeometry args={[0.44, 0.62, 0.03]} /></M>
    if (L >= 3) g.chest = <>{[-1, 1].map((s) => <M key={s} p={[s * 0.24, 0.84, 0]} r={[0, 0, -s * 0.7]} c="#222"><coneGeometry args={[0.05, 0.2, 6]} /></M>)}</>
    if (L >= 4) g.head = <group position={[0, 1.3, 0]}>{[0, 1, 2, 3, 4].map((i) => <M key={i} p={[Math.cos(i * 1.257) * 0.17, 0, Math.sin(i * 1.257) * 0.17]} c="#9b7fe6"><coneGeometry args={[0.04, 0.16, 5]} /></M>)}</group>
  }
  if (id === 'foreman') {
    g.head = <M p={[0, 1.5, 0]} c="#e8735a"><sphereGeometry args={[0.06, 10, 8]} /></M>
    if (L >= 3) g.back = <M p={[0, 0.58, -0.2]} r={[0.12, 0, 0]} c="#e8735a"><boxGeometry args={[0.46, 0.64, 0.03]} /></M>
    if (L >= 4) g.hand = <group position={[0.1, -0.1, 0.1]}><M p={[0, 0.1, 0]} c="#8a5a36"><cylinderGeometry args={[0.022, 0.022, 0.9, 6]} /></M><M p={[0, 0.6, 0]} c="#ffc94d"><octahedronGeometry args={[0.08]} /></M></group>
  }
  if (id === 'judge') {
    g.hand = <group position={[0.1, -0.3, 0.08]} rotation={[0.5, 0, 0]}><M p={[0, 0, 0]} c="#8a5a36"><cylinderGeometry args={[0.02, 0.02, 0.26, 6]} /></M><M p={[0, 0.14, 0]} r={[0, 0, Math.PI / 2]} c="#8a5a36"><cylinderGeometry args={[0.055, 0.055, 0.16, 10]} /></M></group>
    if (L >= 3) g.chest = <M p={[0, 0.66, 0.19]} r={[Math.PI / 2, 0, 0]} c="#ffc94d"><cylinderGeometry args={[0.08, 0.08, 0.02, 14]} /></M>
    if (L >= 4) g.head = <M p={[0, 1.48, 0]} r={[Math.PI / 2, 0, 0]} c="#ffc94d"><torusGeometry args={[0.17, 0.02, 8, 20]} /></M>
  }
  return g
}

function Person({ body = '#fff', hair = false, hat, walk, id, level = 1 }: { body?: string; hair?: boolean; hat?: 'crown' | 'cap' | 'hood'; walk: React.RefObject<number>; mood?: string; antenna?: boolean; id?: AgentId; level?: number }) {
  const kit = useMemo(() => gear(id, level), [id, level])
  const legs = useRef<THREE.Group>(null)
  const arms = useRef<THREE.Group>(null)
  const torso = useRef<THREE.Group>(null)
  const gait = useRef({ ph: 0, amp: 0 })
  // the stride follows the ground covered, so feet plant instead of sliding
  useFrame((_, dt) => {
    const w = walk.current ?? 0
    const g = gait.current
    g.ph += w * dt * 5.4
    g.amp = THREE.MathUtils.lerp(g.amp, Math.min(1, w / 1.1), 0.15)
    const run = Math.min(1, w / 5)
    legs.current?.children.forEach((l, i) => { l.rotation.x = Math.sin(g.ph + i * Math.PI) * (0.55 + run * 0.35) * g.amp })
    arms.current?.children.forEach((l, i) => { l.rotation.x = -Math.sin(g.ph + i * Math.PI) * (0.5 + run * 0.5) * g.amp })
    if (torso.current) {
      torso.current.position.y = Math.abs(Math.cos(g.ph)) * 0.035 * g.amp
      torso.current.rotation.z = Math.sin(g.ph) * 0.04 * g.amp
      torso.current.rotation.y = Math.sin(g.ph) * 0.1 * g.amp
      torso.current.rotation.x = 0.06 * g.amp + run * 0.12
    }
  })
  // a soft white person in a clear dark pen line: round head, bean body, stubby arms, little feet
  const P = ({ t = 0.03 }: { t?: number }) => <Hull t={t} c="#4a4a4a" />
  return (
    <group scale={0.95}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.06, 0.075, -0.04]} scale={[1.15, 0.8, 1]}><circleGeometry args={[0.34, 20]} /><meshBasicMaterial color="#1c2430" transparent opacity={0.26} depthWrite={false} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.06, 0.072, -0.04]} scale={[1.15, 0.8, 1]}><circleGeometry args={[0.46, 20]} /><meshBasicMaterial color="#1c2430" transparent opacity={0.1} depthWrite={false} /></mesh>
      <group ref={legs} position={[0, 0.3, 0]}>
        {[-0.1, 0.1].map((x) => (
          <group key={x} position={[x, 0, 0]}>
            <mesh position={[0, -0.13, 0]} castShadow><capsuleGeometry args={[0.07, 0.14, 4, 10]} /><Fill /><P /></mesh>
            <mesh position={[0, -0.25, 0.05]} scale={[1, 0.6, 1.5]}><sphereGeometry args={[0.075, 10, 8]} /><Fill /><P /></mesh>
          </group>
        ))}
      </group>
      <group ref={torso}>
      <mesh position={[0, 0.58, 0]} scale={[1, 1, 0.85]} castShadow><capsuleGeometry args={[0.2, 0.3, 6, 16]} /><Fill /><P /></mesh>
      {body !== '#fff' && <mesh position={[0, 0.68, 0]} scale={[1, 1, 0.85]}><capsuleGeometry args={[0.207, 0.1, 6, 16]} /><Fill c={body === INK ? '#3a3a3a' : body} /></mesh>}
      <group ref={arms}>{[-1, 1].map((s) => <group key={s} position={[s * 0.2, 0.72, 0]}><mesh position={[s * 0.035, -0.16, 0]} rotation={[0, 0, s * 0.22]} castShadow><capsuleGeometry args={[0.05, 0.24, 4, 8]} /><Fill /><P /></mesh>{s === 1 && kit.hand}</group>)}</group>
      {kit.back}{kit.chest}{kit.head}
      <mesh position={[0, 1.08, 0]} castShadow><sphereGeometry args={[0.215, 20, 16]} /><Fill /><P /></mesh>
      {hair && <mesh position={[0, 1.24, 0]} scale={[1.05, 0.38, 1.05]}><sphereGeometry args={[0.2, 16, 10]} /><Fill c="#3a3a3a" /></mesh>}
      {hat === 'crown' && <mesh position={[0, 1.36, 0]}><cylinderGeometry args={[0.18, 0.13, 0.18, 6]} /><Fill /><Line t={0.03} /></mesh>}
      {hat === 'cap' && <mesh position={[0, 1.31, 0]}><boxGeometry args={[0.46, 0.06, 0.46]} /><Fill c={INK} /></mesh>}
      {hat === 'hood' && <mesh position={[0, 1.4, 0]}><coneGeometry args={[0.2, 0.36, 12]} /><Fill c={INK} /></mesh>}
      </group>
    </group>
  )
}

const ROOF: Partial<Record<AgentId, string>> = { scout: '#6bb3ee', scribe: '#f59a7a', rival: '#9b7fe6' }
const LOOK: Record<AgentId, { body: string; hair?: boolean; hat?: 'crown' | 'cap' | 'hood' }> = {
  foreman: { body: '#ffc94d', hat: 'crown' },
  scout: { body: '#6bb3ee', hair: true },
  scribe: { body: '#f59a7a' },
  judge: { body: '#7fd1a8', hat: 'cap' },
  rival: { body: '#9b7fe6', hat: 'hood' },
}

function Villager({ id }: { id: AgentId }) {
  const a = useGuild((s) => s.agents[id])
  const worker = useGuild((s) => s.worker)
  const phase = useGuild((s) => s.phase)
  const select = useGuild((s) => s.select)
  const ref = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const pos = useRef(new THREE.Vector3(a.home[0], 0, a.home[1]))
  const dust = useRef<THREE.Group>(null)
  const walk = useRef(0)
  const step = useRef({ d: 0, side: 1 })
  const dots = useRef<THREE.Group>(null)
  live[id] = pos.current
  useFrame(({ clock }, dt) => {
    const g = ref.current
    if (!g) return
    const dx = a.target[0] - pos.current.x, dz = a.target[1] - pos.current.z
    const d = Math.hypot(dx, dz)
    const moving = d > 0.08
    if (moving) {
      const sp = Math.min(d, dt * 2.6 * a.speed)
      pos.current.x += (dx / d) * sp
      pos.current.z += (dz / d) * sp
      step.current.d += sp
      if (step.current.d > 0.45) { step.current.d = 0; step.current.side *= -1; stamp(pos.current.x, pos.current.z, Math.atan2(dx, dz), step.current.side, clock.elapsedTime, 1.2) }
      if (a.knockUntil < Date.now()) g.rotation.y = THREE.MathUtils.lerp(g.rotation.y, Math.atan2(dx, dz), 0.2)
    }
    walk.current = moving ? 2.6 * a.speed : 0
    const t = clock.elapsedTime
    g.position.copy(pos.current)
    if (!body.current) return
    const rush = moving && a.speed > 1.8
    body.current.position.y = rush ? Math.abs(Math.sin(t * 14)) * 0.08 : moving ? 0 : a.mood === 'happy' ? Math.abs(Math.sin(t * 6)) * 0.25 : 0
    body.current.rotation.x = THREE.MathUtils.lerp(body.current.rotation.x, rush ? 0.22 : a.mood === 'sulking' ? 0.3 : 0, 0.2)
    const kb = (a.knockUntil - Date.now()) / 1100
    if (kb > 0) { body.current.rotation.x = -kb * Math.PI * 4; body.current.position.y = Math.sin((1 - kb) * Math.PI) * 2.4 }
    body.current.rotation.z = worker === id && !moving ? Math.sin(t * 14) * 0.08 : 0
    const busy = !moving && (worker === id || (id === 'judge' && phase === 'judging'))
    if (dots.current) { dots.current.visible = busy; dots.current.children.forEach((c, i) => { c.position.y = Math.max(0, Math.sin(t * 6 - i * 0.9)) * 0.18 }) }
    dust.current?.children.forEach((c, i) => {
      const k = (t * 3 + i / 4) % 1
      c.visible = rush
      c.position.set(Math.sin(i * 9) * 0.2, 0.12 + k * 0.3, -0.3 - k * 1.5)
      c.scale.setScalar(0.08 + k * 0.2)
    })
  })
  const s = 1.75 + a.level * 0.08
  const hue = LOOK[id].body
  const showBubble = a.bubble && a.bubbleUntil > Date.now()
  return (
    <group ref={ref} onClick={(e) => { e.stopPropagation(); select(id) }} onPointerOver={() => (document.body.style.cursor = 'pointer')} onPointerOut={() => (document.body.style.cursor = 'auto')}>
      {/* the main agents stand on their own colour so they read apart from the crowd */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.066, 0]}><ringGeometry args={[0.62, 0.86, 40]} /><meshBasicMaterial color={hue} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.064, 0]}><ringGeometry args={[0.58, 0.9, 40]} /><meshBasicMaterial color="#111" /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.062, 0]}><circleGeometry args={[0.6, 40]} /><meshBasicMaterial color={hue} transparent opacity={0.28} depthWrite={false} /></mesh>
      <group ref={body} scale={s}><Person {...LOOK[id]} walk={walk} mood={a.mood} id={id} level={a.level} /></group>
      <group ref={dots} position={[0, 2.5 * s, 0]} visible={false}>{[-0.22, 0, 0.22].map((x) => <mesh key={x} position={[x, 0, 0]}><sphereGeometry args={[0.075, 8, 6]} /><Fill c={INK} /></mesh>)}</group>
      <group ref={dust}>{[0, 1, 2, 3].map((i) => (
        <mesh key={i} visible={false}><sphereGeometry args={[1, 10, 8]} /><Fill /><Line t={0.15} /></mesh>
      ))}</group>
      <Html position={[0, 1.75 * s, 0]} center distanceFactor={22} zIndexRange={[20, 10]}>
        {showBubble ? <div className="bubble">{a.bubble}</div> : <div className="name main" style={{ background: hue }}>{a.ens.split('.')[0]}</div>}
      </Html>
    </group>
  )
}

const MUTTER = ['hm', 'mm-hmm', 'exactly', 'as usual', 'ooh', 'who bid?', 'cheap!', 'again?']
const CHEER = ['paid!', 'nice', 'wow', 'legit']
const BOO = ['ouch', 'no sources?', 'yikes']

function Wanderer({ seed }: { seed: number }) {
  const ref = useRef<THREE.Group>(null)
  const inner = useRef<THREE.Group>(null)
  const walk = useRef(0)
  const step = useRef({ d: 0, side: 1 })
  const phase = useGuild((s) => s.phase)
  const tick = useGuild((s) => Math.floor(s.ledger.length / 2))
  const r0 = useMemo(() => ({ a: seed * 2.399, r: 3 + ((seed * 7) % 11), sp: 0.05 + ((seed * 13) % 7) * 0.012, hair: seed % 3 === 0, dark: seed % 5 === 1 }), [seed])
  useFrame(({ clock }, dt) => {
    const g = ref.current
    if (!g) return
    const t = clock.elapsedTime * r0.sp + r0.a
    const live = phase !== 'idle'
    // idle: drift around the square; live: crowd both sides of the track
    const side = seed % 2 ? 1 : -1
    const x = live ? side * (3 + (seed % 6) * 0.75) + Math.sin(t * 3) * 0.3 : Math.cos(t) * r0.r * 0.72 + Math.sin(t * 2.3) * 1.2
    const z = live ? theme.startZ - 1 + ((seed * 5) % 9) * 0.85 : 4 + Math.sin(t * 1.3) * r0.r * 0.6
    const dx = x - g.position.x, dz = z - g.position.z
    const d = Math.hypot(dx, dz)
    const sp = d > 0.12 ? Math.min(live ? 2.4 : 0.95, d * 3) : 0
    walk.current = THREE.MathUtils.lerp(walk.current, sp, 0.1)
    if (sp > 0) g.rotation.y += Math.atan2(Math.sin(Math.atan2(dx, dz) - g.rotation.y), Math.cos(Math.atan2(dx, dz) - g.rotation.y)) * 0.08
    else if (live) g.rotation.y = THREE.MathUtils.lerp(g.rotation.y, -side * Math.PI / 2, 0.1)
    const mv = d > 0 ? walk.current * Math.min(dt, 0.05) / d : 0
    g.position.x += dx * Math.min(1, mv)
    g.position.z += dz * Math.min(1, mv)
    step.current.d += walk.current * Math.min(dt, 0.05)
    if (step.current.d > 0.4) { step.current.d = 0; step.current.side *= -1; stamp(g.position.x, g.position.z, Math.atan2(dx, dz), step.current.side, clock.elapsedTime) }
    if (inner.current) inner.current.position.y = phase === 'paid' ? Math.abs(Math.sin(clock.elapsedTime * 7 + seed)) * 0.35 : 0
  })
  const words = phase === 'paid' ? CHEER : phase === 'rejected' ? BOO : MUTTER
  const talk = (seed + tick * 3) % 9 === 0
  return (
    <group ref={ref} position={[Math.cos(r0.a) * r0.r, 0, 3 + Math.sin(r0.a) * r0.r * 0.6]}>
      <group ref={inner} scale={1.2}><Person body={['#fff', '#fff', INK, '#fff', '#fff'][seed % 5]} hair={seed % 4 !== 0} walk={walk} /></group>
      {talk && <Html position={[0, 1.5, 0]} center distanceFactor={22} zIndexRange={[9, 5]}><div className="bubble small">{words[(seed + tick) % words.length]}</div></Html>}
    </group>
  )
}

// each agent's stall: a desk and terminal that grows a server rack per level
function House({ id }: { id: AgentId }) {
  const a = useGuild((s) => s.agents[id])
  const ref = useRef<THREE.Group>(null)
  const led = useRef<THREE.Group>(null)
  const shown = useRef(a.level)
  const pop = useRef(0)
  useFrame(({ clock }, dt) => {
    if (shown.current !== a.level) { shown.current = a.level; pop.current = 1 }
    pop.current = Math.max(0, pop.current - dt * 1.2)
    const k = 1 + Math.sin(pop.current * Math.PI) * 0.35
    ref.current?.scale.set(k, 1 + Math.sin(pop.current * Math.PI) * 0.6, k)
    led.current?.children.forEach((c, i) => { c.visible = Math.sin(clock.elapsedTime * (3 + (i % 5)) + i * 1.7) > -0.2 })
  })
  const L = a.level
  return (
    <group position={[a.home[0], 0, a.home[1] - 1.8]} ref={ref}>
      <Brick p={[0, 0.45, 0]} size={[1.7, 0.9, 0.8]} cols={2} seed={20} wall={TINT[id]} bare />
      <mesh position={[0, 1.35, -0.1]} castShadow><boxGeometry args={[1.1, 0.75, 0.1]} /><Fill c={INK} /><Line /></mesh>
      {[0.2, 0.05, -0.1].map((y, i) => <mesh key={y} position={[-0.1 - i * 0.08, 1.35 + y, -0.04]}><planeGeometry args={[0.7 - i * 0.16, 0.05]} /><Fill c={CREAM} /></mesh>)}
      {L === 1 && <mesh position={[0, 2.1, -0.1]} castShadow><boxGeometry args={[2.1, 0.12, 1.3]} /><Hatch c={ROOF[id] ?? '#f2b84b'} /><Line /></mesh>}
      {/* level 2: the tent becomes a hut with walls and a pitched roof */}
      {L >= 2 && <>
        <Brick p={[0, 1.05, -0.72]} size={[2.1, 2.1, 0.1]} cols={2} seed={21} wall={TINT[id]} bare />
        {[-1.02, 1.02].map((x) => <Brick key={x} p={[x, 1.05, -0.3]} size={[0.08, 2.1, 0.9]} seed={22} wall={TINT[id]} bare />)}
        <mesh position={[0, 2.55, -0.15]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, 0.75]} castShadow><coneGeometry args={[1.75, 0.95, 4]} /><Hatch c={ROOF[id] ?? '#f2b84b'} /><Line /><Crease /></mesh>
      </>}
      {/* level 3: a workshop wing with its own chimney */}
      {L >= 3 && <group position={[-1.75, 0, -0.25]}>
        <Brick p={[0, 0.75, 0]} size={[1.3, 1.5, 1.2]} seed={23} wall={TINT[id]} trim={ROOF[id]} bare />
        <mesh position={[0, 1.56, 0]} castShadow><boxGeometry args={[1.5, 0.12, 1.4]} /><Hatch c={ROOF[id] ?? '#f2b84b'} /><Line /></mesh>
        <mesh position={[0, 0.8, 0.61]}><planeGeometry args={[0.6, 0.6]} /><Fill c={INK} /></mesh>
        <mesh position={[0.35, 2, -0.3]} castShadow><boxGeometry args={[0.3, 0.8, 0.3]} /><Hatch c="#d98a6a" /><Line /></mesh>
        <Smoke p={[0.35, 2.5, -0.3]} s={0.6} />
      </group>}
      {/* level 4: a tower with the agent's flag */}
      {L >= 4 && <group position={[0, 0, -1.6]}>
        <Brick p={[0, 2.4, 0]} size={[1.3, 4.8, 1.3]} floors={4} seed={24} wall={TINT[id]} trim={ROOF[id]} />
        <mesh position={[0, 5.4, 0]} rotation={[0, Math.PI / 4, 0]} castShadow><coneGeometry args={[1.15, 1.2, 4]} /><Hatch c={ROOF[id] ?? '#f2b84b'} /><Line /><Crease /></mesh>
        <mesh position={[0, 6.5, 0]}><cylinderGeometry args={[0.03, 0.03, 1.2, 6]} /><Fill c={INK} /></mesh>
        <mesh position={[0.35, 6.85, 0]}><planeGeometry args={[0.7, 0.4]} /><meshBasicMaterial color={ROOF[id] ?? '#f2b84b'} side={THREE.DoubleSide} toneMapped={false} /></mesh>
      </group>}
      {[-0.95, 0.95].map((x) => <mesh key={x} position={[x, 1.05, -0.6]}><boxGeometry args={[0.08, 2.1, 0.08]} /><Fill /><Line /></mesh>)}
      <group ref={led}>
        {Array.from({ length: L - 1 }, (_, r) => (
          <group key={r} position={[1.5 + r * 0.85, 0, 0]}>
            <mesh position={[0, 0.9, 0]} castShadow><boxGeometry args={[0.7, 1.8, 0.7]} /><Fill /><Line /><Crease /></mesh>
            {[0.4, 0.75, 1.1, 1.45].map((y) => <mesh key={y} position={[0, y, 0.36]}><planeGeometry args={[0.5, 0.2]} /><Fill c={INK} /></mesh>)}
          </group>
        ))}
        {Array.from({ length: (L - 1) * 4 }, (_, i) => <mesh key={i} position={[1.35 + Math.floor(i / 4) * 0.85, 0.4 + (i % 4) * 0.35, 0.37]}><planeGeometry args={[0.08, 0.08]} /><Fill c={CREAM} /></mesh>)}
      </group>
      <Html position={[0, 2.7, 0]} center distanceFactor={22} zIndexRange={[5, 0]}><div className="tag">{a.role} · {STAGES[L - 1]} · L{L}</div></Html>
    </group>
  )
}

// a wall block drawn like the town's buildings: same pencil brick, windows, doors and ink edge
const TINT: Partial<Record<AgentId, string>> = { scout: '#e3eef8', scribe: '#fde3d6', rival: '#f3e6f7' }
function Brick({ p, size, cols = 1, floors = 1, seed = 0, wall = '#fff6e6', trim = '#e8735a', bare = false }: { p: [number, number, number]; size: [number, number, number]; cols?: number; floors?: number; seed?: number; wall?: string; trim?: string; bare?: boolean }) {
  const tex = useMemo(() => facade(cols, floors, seed + 1, false, { wall, trim }, bare), [cols, floors, seed, wall, trim, bare])
  const side = useMemo(() => facade(cols, floors, seed + 40, false, { wall, trim }, true), [cols, floors, seed, wall, trim])
  return (
    <mesh position={p} castShadow>
      <boxGeometry args={size} />
      {[side, side, null, null, tex, side].map((m, i) => <meshBasicMaterial key={i} attach={`material-${i}`} map={m ?? undefined} color={m ? '#fff' : wall} />)}
      <Edges threshold={50} color={INK} lineWidth={3.2} />
    </mesh>
  )
}

function GuildHall() {
  const HL = useGuild((s) => s.agents.foreman.level)
  return (
    <group position={[-10.5, 0, -1.5]} onClick={(e) => { e.stopPropagation(); sfx.bell() }} {...hover('Ring the guild hall bell')}>
      <Brick p={[0, 1.1, 0]} size={[4.4, 2.2, 3]} cols={3} seed={11} bare />
      <mesh position={[0, 2.95, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, 0.72]} castShadow><coneGeometry args={[3.4, 1.5, 4]} /><Hatch c="#e8735a" /><Line /><Crease /></mesh>
      <mesh position={[0, 0.72, 1.52]}><planeGeometry args={[0.9, 1.44]} /><Fill c={INK} /></mesh>
      <mesh position={[0, 1.5, 1.52]}><circleGeometry args={[0.45, 16, 0, Math.PI]} /><Fill c={INK} /></mesh>
      <mesh position={[0, 0.08, 1.9]} castShadow><boxGeometry args={[1.6, 0.16, 0.7]} /><Fill /><Line /><Crease /></mesh>
      {[-1.4, 1.4].map((x) => (
        <group key={x} position={[x, 1.3, 1.52]}>
          <mesh><planeGeometry args={[0.62, 0.72]} /><Fill c={INK} /></mesh>
          {[-0.14, 0.14].map((dx) => [-0.16, 0.16].map((dy) => (
            <mesh key={`${dx}${dy}`} position={[dx, dy, 0.01]}><planeGeometry args={[0.22, 0.26]} /><Fill c={CREAM} /></mesh>
          )))}
        </group>
      ))}
      <mesh position={[1.3, 3.3, -0.3]} castShadow><boxGeometry args={[0.5, 1.3, 0.5]} /><Hatch c="#d98a6a" /><Line /><Crease /></mesh>
      <mesh position={[-1.2, 4.3, 0]}><cylinderGeometry args={[0.03, 0.03, 2.2, 6]} /><Fill c={INK} /></mesh>
      <mesh position={[-0.75, 5.05, 0]}><planeGeometry args={[0.9, 0.5]} /><meshBasicMaterial color={INK} side={THREE.DoubleSide} toneMapped={false} /><Crease /></mesh>
      <Smoke p={[1.3, 4, -0.3]} />
      {/* the hall grows with the guild: banners, a wing, then a bell tower */}
      {HL >= 2 && [-0.85, 0.85].map((x) => <mesh key={x} position={[x, 1.25, 1.54]}><planeGeometry args={[0.34, 1.1]} /><Fill c="#ffc94d" /><Line /></mesh>)}
      {HL >= 3 && <group position={[3.1, 0, 0.1]}>
        <Brick p={[0, 0.9, 0]} size={[1.8, 1.8, 2.4]} seed={12} bare />
        <mesh position={[0, 1.87, 0]} castShadow><boxGeometry args={[2, 0.14, 2.6]} /><Hatch c="#e8735a" /><Line /></mesh>
        <mesh position={[0, 0.95, 1.21]}><planeGeometry args={[0.62, 0.72]} /><Fill c={INK} /></mesh>
      </group>}
      {HL >= 4 && <group position={[-3, 0, -0.2]}>
        <Brick p={[0, 2.3, 0]} size={[1.2, 4.6, 1.2]} floors={3} seed={13} bare />
        <mesh position={[0, 3.9, 0.61]}><planeGeometry args={[0.6, 0.8]} /><Fill c={INK} /></mesh>
        <mesh position={[0, 3.85, 0.64]}><sphereGeometry args={[0.2, 12, 10]} /><Fill c="#ffc94d" /><Line /></mesh>
        <mesh position={[0, 5.2, 0]} rotation={[0, Math.PI / 4, 0]} castShadow><coneGeometry args={[1.1, 1.2, 4]} /><Hatch c="#e8735a" /><Line /><Crease /></mesh>
      </group>}
      <Html position={[0, 0.1, 3.4]} center distanceFactor={22} zIndexRange={[5, 0]}><div className="tag sign">guildhall.eth · treasury · L{HL}</div></Html>
    </group>
  )
}

// where work arrives: a noticeboard that gets a fresh sheet pinned on every job
function JobBoard() {
  const jobNo = useGuild((s) => s.jobNo)
  const phase = useGuild((s) => s.phase)
  const sheet = useRef<THREE.Mesh>(null)
  const last = useRef(0)
  const at = useRef(-10)
  useFrame(({ clock }) => {
    if (jobNo !== last.current) { last.current = jobNo; at.current = clock.elapsedTime }
    const k = Math.min(1, (clock.elapsedTime - at.current) / 0.5)
    if (sheet.current) { sheet.current.visible = phase !== 'idle'; sheet.current.scale.setScalar(0.2 + k * 0.8 + Math.sin(k * Math.PI) * 0.5) }
  })
  return (
    <group position={[0, 0, -3.2]} onClick={(e) => { e.stopPropagation(); useGuild.getState().openBoard(true) }}>
      {[-1.7, 1.7].map((x) => <mesh key={x} position={[x, 1.3, 0]} castShadow><boxGeometry args={[0.22, 2.6, 0.22]} /><Fill /><Line /></mesh>)}
      <mesh position={[0, 1.9, 0]} castShadow><boxGeometry args={[3.8, 1.9, 0.16]} /><Hatch c="#e3c08f" /><Line /><Crease /></mesh>
      <mesh position={[0, 3.05, 0]} rotation={[0, 0, Math.PI / 4]} scale={[1, 1, 0.5]} castShadow><boxGeometry args={[0.9, 0.9, 1]} /><Fill /><Line /></mesh>
      {[[-1.2, 2.2, 0.1], [-0.4, 1.6, -0.08], [1.25, 2.1, 0.06], [1.1, 1.45, -0.1]].map(([x, y, r], i) => (
        <mesh key={i} position={[x, y, 0.1]} rotation={[0, 0, r]}><planeGeometry args={[0.55, 0.7]} /><Fill /><Crease /></mesh>
      ))}
      <mesh ref={sheet} position={[0.3, 2.05, 0.13]} rotation={[0, 0, -0.06]}><planeGeometry args={[0.8, 1]} /><Fill c={CREAM} /><Crease /></mesh>
      <Html position={[0, 3.9, 0]} center distanceFactor={22} zIndexRange={[5, 0]}><div className="tag sign hot click" onClick={() => useGuild.getState().openBoard(true)}>notice board · top agents</div></Html>
    </group>
  )
}

// agent-to-agent traffic: a thin wire with packets sliding along it
function Wire({ from, to, on, dark }: { from: () => THREE.Vector3; to: () => THREE.Vector3; on: boolean; dark?: boolean }) {
  const g = useRef<THREE.Group>(null)
  const line = useMemo(() => new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#888' })), [])
  useFrame(({ clock }) => {
    if (!g.current) return
    g.current.visible = on
    if (!on) return
    const a = from(), b = to()
    const p = line.geometry.attributes.position as THREE.BufferAttribute
    p.setXYZ(0, a.x, 1, a.z); p.setXYZ(1, b.x, 1, b.z); p.needsUpdate = true
    g.current.children.forEach((c, i) => {
      if (i === 0) return
      const k = (clock.elapsedTime * 1.4 + i / 3) % 1
      c.position.set(a.x + (b.x - a.x) * k, 1 + Math.sin(k * Math.PI) * 0.5, a.z + (b.z - a.z) * k)
    })
  })
  return (
    <group ref={g} visible={false}>
      <primitive object={line} />
      {[0, 1, 2].map((i) => <mesh key={i}><boxGeometry args={[0.16, 0.16, 0.16]} /><Fill c={dark ? INK : '#fff'} /><Line /></mesh>)}
    </group>
  )
}

function Wires() {
  const phase = useGuild((s) => s.phase)
  const worker = useGuild((s) => s.worker)
  const bids = useGuild((s) => s.bids)
  const at = (id: AgentId) => () => live[id]
  const goal = useMemo(() => new THREE.Vector3(theme.goal[0], 0, theme.goal[1]), [])
  const swap = useMemo(() => new THREE.Vector3(8.2, 0, 10), [])
  const last = useRef<AgentId>('scout')
  if (worker) last.current = worker
  const w = last.current
  return (
    <>
      {(['scout', 'scribe', 'rival'] as AgentId[]).map((id) => (
        <Wire key={id} from={at(id)} to={at('foreman')} on={phase === 'bidding' && bids.some((b) => b.agent === id)} />
      ))}
      <Wire from={at(w)} to={at('judge')} on={phase === 'judging' || phase === 'rejected'} dark />
      <Wire from={() => goal} to={at(w)} on={phase === 'paid'} />
      <Wire from={at(w)} to={() => swap} on={phase === 'upgrading'} />
    </>
  )
}

// footprints: a ring buffer of little marks that fade back into the paper
const N_PRINTS = 700
const prints = { i: 0, born: new Float32Array(N_PRINTS).fill(-99), mesh: null as THREE.InstancedMesh | null }
const _m = new THREE.Object3D()
function stamp(x: number, z: number, rot: number, side: number, t: number, size = 1) {
  const m = prints.mesh
  if (!m) return
  const i = prints.i = (prints.i + 1) % N_PRINTS
  _m.position.set(x + Math.cos(rot) * 0.1 * side, 0.012, z - Math.sin(rot) * 0.1 * side)
  _m.rotation.set(-Math.PI / 2, 0, rot)
  _m.scale.set(0.07 * size, 0.13 * size, 1)
  _m.updateMatrix()
  m.setMatrixAt(i, _m.matrix)
  m.instanceMatrix.needsUpdate = true
  prints.born[i] = t
}
function Footprints() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const c0 = useMemo(() => new THREE.Color('#9a968c'), [])
  const c1 = useMemo(() => new THREE.Color('#f3f2ee'), [])
  const c = useMemo(() => new THREE.Color(), [])
  useFrame(({ clock }) => {
    const m = ref.current
    if (!m) return
    prints.mesh = m
    for (let i = 0; i < N_PRINTS; i++) m.setColorAt(i, c.lerpColors(c0, c1, Math.min(1, (clock.elapsedTime - prints.born[i]) / 9)))
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[undefined, undefined, N_PRINTS]} frustumCulled={false}><circleGeometry args={[1, 10]} /><meshBasicMaterial toneMapped={false} transparent premultipliedAlpha depthWrite={false} blending={THREE.MultiplyBlending} /></instancedMesh>
}

const live = {} as Record<AgentId, THREE.Vector3>

const rnd = (i: number) => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x) }

const asphalt = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#cfcdc6'; g.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(17,17,17,${0.05 + rnd(i) * 0.2})`; g.fillRect(rnd(i + 1) * 128, rnd(i + 2) * 128, 1.5, 1.5) }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace
  return t
})()

// routes the market's messages and money take between its buildings
const ROUTES: [number, number][][] = [
  [[0, -3.2], [0, -0.8], [0, theme.startZ]],
  [[0, theme.startZ], [0, theme.checkpoint[1]], [0, theme.goal[1]]],
  [[0, theme.goal[1]], [5, theme.goal[1]], [8.2, 10]],
  [[-10.5, 0.5], [-5, 3], [-2.5, theme.startZ]],
  [[-8.6, 9.6], [-5, 7.5], [-2.5, theme.startZ]],
  [[5.6, -3.4], [3.5, 1], [2.5, theme.startZ]],
  [[-6, -3.8], [-3, -1], [0, -0.8]], [[6, -3.8], [3, -1], [0, -0.8]], [[8.5, 4.2], [5, 5], [2.5, theme.startZ]],
]
const PLAZA: [number, number, number] = [0, 4, 10.6]
// soft dark patch where something meets the ground
const blobTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 4, 64, 64, 64)
  gr.addColorStop(0, 'rgba(20,30,20,0.55)'); gr.addColorStop(0.6, 'rgba(20,30,20,0.22)'); gr.addColorStop(1, 'rgba(20,30,20,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
})()
function Blob({ r, w = 1, y = 0.07 }: { r: number; w?: number; y?: number }) {
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} scale={[w, 1, 1]}><planeGeometry args={[r * 2, r * 2]} /><meshBasicMaterial map={blobTex} transparent depthWrite={false} /></mesh>
}
// the big round square the whole town meets in
function Plaza() {
  const [x, z, r] = PLAZA
  return (
    <group position={[x, 0, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh position={[0, 0, 0.048]}><circleGeometry args={[r + 0.34, 64]} /><meshBasicMaterial color="#111" /></mesh>
      <mesh position={[0, 0, 0.052]}><circleGeometry args={[r + 0.24, 64]} /><meshBasicMaterial color="#e9e6df" /></mesh>
      <mesh position={[0, 0, 0.056]} receiveShadow><circleGeometry args={[r, 64]} /><meshBasicMaterial color="#fdfcf9" /></mesh>
      <mesh position={[0, 0, 0.058]} receiveShadow><circleGeometry args={[r, 64]} /><shadowMaterial transparent opacity={0.2} /></mesh>
    </group>
  )
}

function Routes() {
  const segs = useMemo(() => ROUTES.flatMap((r) => r.slice(1).map((p, i) => ({ a: r[i], b: p }))), [])
  return (
    <>
      {segs.map(({ a, b }, i) => {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1])
        return (
          <group key={i} position={[(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2]} rotation={[0, Math.atan2(b[0] - a[0], b[1] - a[1]), 0]}>
            <mesh position={[0, 0.008, 0]}><boxGeometry args={[2.3, 0.004, l]} /><meshBasicMaterial color="#555" /></mesh>
            <mesh position={[0, 0.018, 0]}><boxGeometry args={[2.18, 0.004, l]} /><meshBasicMaterial color="#fbfaf7" /></mesh>
            <mesh position={[0, 0.036, 0]}><boxGeometry args={[1.3, 0.004, l]} /><meshBasicMaterial map={asphalt} /></mesh>
            {Array.from({ length: Math.floor(l / 0.9) }, (_, k) => <mesh key={k} position={[0, 0.044, -l / 2 + 0.45 + k * 0.9]}><boxGeometry args={[0.06, 0.004, 0.4]} /><meshBasicMaterial color="#fff" /></mesh>)}
            {[0, 1, 2, 3].map((k) => <mesh key={`z${k}`} position={[-0.45 + k * 0.3, 0.046, l / 2 - 1.2]}><boxGeometry args={[0.16, 0.004, 0.7]} /><meshBasicMaterial color="#fff" /></mesh>)}
          </group>
        )
      })}
      {ROUTES.flat().map(([x, z], i) => (
        <group key={i} position={[x, 0, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <mesh position={[0, 0, 0.009]}><circleGeometry args={[1.15, 28]} /><meshBasicMaterial color="#555" /></mesh>
          <mesh position={[0, 0, 0.026]}><circleGeometry args={[1.09, 28]} /><meshBasicMaterial color="#fbfaf7" /></mesh>
          <mesh position={[0, 0, 0.037]}><circleGeometry args={[0.65, 24]} /><meshBasicMaterial map={asphalt} /></mesh>
        </group>
      ))}
    </>
  )
}

function Tree({ p, s = 1, i }: { p: [number, number]; s?: number; i: number }) {
  const top = useRef<THREE.Group>(null)
  const shake = useRef(0)
  useFrame(({ clock }, dt) => {
    shake.current = Math.max(0, shake.current - dt)
    const k = 1 + sky.wind * 3.5 + shake.current * 6
    if (top.current) { top.current.rotation.z = Math.sin(clock.elapsedTime * (1.2 + shake.current * 14) + i) * 0.035 * k - sky.wind * 0.07; top.current.rotation.x = Math.sin(clock.elapsedTime * 0.9 + i * 2) * 0.025 * k }
  })
  return (
    <group position={[p[0], 0, p[1]]} scale={s * 1.25} onClick={(e) => { e.stopPropagation(); shake.current = 1; sfx.rustle() }} {...hover('Shake the tree')}>
      <Blob r={1.5} />
      <mesh position={[0, 1.1, 0]} castShadow><cylinderGeometry args={[0.16, 0.3, 2.2, 8]} /><Hatch c="#b98a5e" /><Line /></mesh>
      <group ref={top} position={[0, 2.2, 0]}>
        {[[0, 0.8, 0, 1.1], [-0.7, 0.35, 0.1, 0.7], [0.7, 0.4, -0.1, 0.75]].map(([x, y, z, r], k) => (
          <mesh key={k} position={[x, y, z]} castShadow><sphereGeometry args={[r, 20, 14]} /><meshBasicMaterial map={leaf} /><Hull t={0.06} /></mesh>
        ))}
      </group>
    </group>
  )
}

// real grass: thousands of swaying blades on the lawns between the streets
const uWind = { value: 0 }
function Grass() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const N = 60000
  const mat = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = uTime
      s.uniforms.uWind = uWind
      s.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position; float tip = uv.y; transformed.x *= 1.0 - tip * 0.85;
        vec4 ip = instanceMatrix[3]; transformed.x += tip * tip * ((sin(uTime * 1.7 + ip.x * 0.6 + ip.z * 0.4) * 0.12 + sin(uTime * 3.1 + ip.x * 1.9) * 0.04) * (1.0 + uWind * 2.2) + uWind * 0.3 * (0.6 + 0.4 * sin(uTime * 2.3 - ip.x * 0.35)));`)
    }
    return m
  }, [])
  useFrame(({ clock }) => { uTime.value = clock.elapsedTime; uWind.value = sky.wind })
  useEffect(() => {
    const o = new THREE.Object3D(), col = new THREE.Color()
    let n = 0
    for (let i = 0; n < N && i < 400000; i++) {
      const x = (rnd(i) - 0.5) * 64, z = 3 + (rnd(i + 0.5) - 0.5) * 46
      // lawns thin out into bare paper in patches
      if (Math.sin(x * 0.35) * Math.cos(z * 0.3) + rnd(i + 0.2) * 0.9 < -0.25) continue
      const onRoad = ROUTES.some((r) => r.slice(1).some((b, j) => {
        const a = r[j], dx = b[0] - a[0], dz = b[1] - a[1]
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)))
        return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < 1.3
      }))
      if (onRoad || Math.hypot(x - PLAZA[0], z - PLAZA[1]) < PLAZA[2] + 0.3) continue
      const h = 0.5 + rnd(i + 9) * 0.9
      o.position.set(x, 0, z)
      o.rotation.set((rnd(i + 3) - 0.5) * 0.5, rnd(i + 4) * Math.PI, (rnd(i + 5) - 0.5) * 0.5)
      o.scale.set(1, h, 1)
      o.updateMatrix(); ref.current!.setMatrixAt(n, o.matrix)
      const g = 0.42 + rnd(i + 7) * 0.5
      ref.current!.setColorAt(n++, col.setRGB(0.22 + g * 0.3, 0.5 + g * 0.3, 0.16 + g * 0.16))
    }
    ref.current!.count = n
    ref.current!.instanceMatrix.needsUpdate = true
    ref.current!.instanceColor!.needsUpdate = true
  }, [])
  return <instancedMesh ref={ref} args={[undefined, undefined, N]} material={mat} frustumCulled={false}><planeGeometry args={[0.07, 0.34, 1, 3]} onUpdate={(g) => g.translate(0, 0.17, 0)} /></instancedMesh>
}
const uTime = { value: 0 }
const leaf = hatchOf('#8fd07a')

// chimney smoke: soft puffs that rise, drift, swell and fade
function Smoke({ p, s = 1 }: { p: [number, number, number]; s?: number }) {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    ref.current?.children.forEach((c, i) => {
      const k = (clock.elapsedTime * 0.16 + i / 6 + Math.abs(p[0]) * 0.13) % 1
      c.position.set(Math.sin(k * 5 + i) * 0.25 + k * (1.3 + sky.wind * 4.5), k * (3.6 - sky.wind * 1.4), k * 0.4)
      c.scale.setScalar((0.22 + k * 0.75) * s)
      ;((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.8
    })
  })
  return <group ref={ref} position={p}>{Array.from({ length: 6 }, (_, i) => <mesh key={i}><sphereGeometry args={[0.5, 12, 10]} /><meshBasicMaterial color="#b4b4b4" transparent depthWrite={false} /></mesh>)}</group>
}

// town blocks: multi-storey buildings with drawn facades, a roof slab and rooftop clutter
const BLOCKS: [number, number, number, number, number, boolean][] = [
  [-22, -11, 3, 3, 0, true], [-14.5, -12, 3, 5, 1, false], [-7, -11.5, 2, 4, 2, true], [0.5, -12.5, 4, 6, 3, false], [9, -11.5, 3, 4, 4, true], [16.5, -12, 2, 5, 5, false], [23, -11, 3, 3, 6, true],
  [-24, -2, 3, 4, 7, true], [-24.5, 7, 2, 3, 8, false], [24, -2, 2, 5, 9, true], [24.5, 7, 3, 3, 10, false],
]
// the protocols this market runs on each get a building in their own colours
const PARTNER: Record<number, { name: string; mark: string; wall: string; trim: string; roof: string; fg: string }> = {
  1: { name: 'Uniswap', mark: '🦄', wall: '#ffd9ec', trim: '#ff007a', roof: '#ff007a', fg: '#fff' },
  3: { name: 'Ethereum', mark: '◆', wall: '#e4e7fb', trim: '#627eea', roof: '#627eea', fg: '#fff' },
  4: { name: 'ENS', mark: '◗', wall: '#dcebff', trim: '#0080bc', roof: '#5298ff', fg: '#fff' },
}
const paneGeo = new THREE.PlaneGeometry(0.86, 0.98)
// a window that lights up after dark
function Pane({ p, seed }: { p: [number, number, number]; seed: number }) {
  const m = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    if (!m.current) return
    const on = sky.night > 0.25 && (seed % 5 !== 0 || Math.sin(clock.elapsedTime * 0.2 + seed) > 0)
    m.current.opacity = on ? sky.night * 0.9 : 0
    m.current.visible = on
  })
  return <mesh position={p} geometry={paneGeo}><meshBasicMaterial ref={m} color={seed % 3 ? '#ffd76a' : '#ffe9a8'} transparent opacity={0} toneMapped={false} /></mesh>
}

// pointer hint + cursor for anything you can touch
const tip = (() => {
  const el = document.createElement('div')
  el.className = 'tip'
  document.body.appendChild(el)
  window.addEventListener('pointermove', (e) => { el.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 16}px)` })
  return el
})()
// text painted on a surface: it turns with the surface and hides when seen from behind
const _n = new THREE.Vector3(), _p = new THREE.Vector3()
function Flat({ p, f, children }: { p: [number, number, number]; f: number; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null)
  const d = useRef<HTMLDivElement>(null)
  useFrame(({ camera }) => {
    if (!g.current || !d.current) return
    g.current.getWorldDirection(_n)
    g.current.getWorldPosition(_p)
    d.current.style.opacity = _n.dot(_p.sub(camera.position)) < 0 ? '1' : '0'
  })
  return <group ref={g} position={p}><Html transform distanceFactor={f} zIndexRange={[5, 0]}><div ref={d} style={{ transition: 'opacity .15s' }}>{children}</div></Html></group>
}
function hover(text: string) {
  return {
    onPointerOver: (e: { stopPropagation: () => void }) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; tip.textContent = text; tip.style.opacity = '1'; sfx.hint() },
    onPointerOut: () => { document.body.style.cursor = ''; tip.style.opacity = '0' },
  }
}

// where the flock is, so the cats know what to chase
const flock = { x: 6, y: 0, z: 8, scare: 0 }

function Pigeons() {
  const ref = useRef<THREE.Group>(null)
  const st = useRef({ fly: 0, from: new THREE.Vector3(6, 0, 8), to: new THREE.Vector3(6, 0, 8), last: 0 })
  const scatter = () => { flock.scare = 1 }
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime, s = st.current
    if (s.fly <= 0 && (flock.scare || t - s.last > 55 + rnd(s.last) * 45)) {
      flock.scare = 0
      s.fly = 0.001; s.last = t
      s.from.copy(s.to)
      const a = rnd(t) * 6.28, r = 5 + rnd(t + 2) * 11
      s.to.set(Math.cos(a) * r * 1.3, 0, 4 + Math.sin(a) * r * 0.8)
      // every other trip or so they settle on a rooftop instead
      if (rnd(t + 5) < 0.5) { const b = BLOCKS[Math.floor(rnd(t + 7) * BLOCKS.length)]; s.to.set(b[0] * 1.08, Math.min(b[3], 4) * 1.9 * 0.78 + 0.16, b[1] < -10 ? b[1] - 2.5 : b[1]) }
      sfx.flutter()
    }
    if (s.fly > 0) { s.fly += dt * 0.22; if (s.fly >= 1) s.fly = 0 }
    const k = s.fly
    const cx = k ? s.from.x + (s.to.x - s.from.x) * k : s.to.x, cz = k ? s.from.z + (s.to.z - s.from.z) * k : s.to.z
    const cy = k ? s.from.y + (s.to.y - s.from.y) * k : s.to.y
    flock.x = cx; flock.z = cz; flock.y = cy
    ref.current?.children.forEach((b, i) => {
      const onRoof = cy > 1 && !k
      const ox = Math.cos(i * 2.4) * (0.5 + (i % 3) * 0.35) * (onRoof ? 1.6 : 1), oz = onRoof ? 0.9 + (i % 2) * 0.3 : Math.sin(i * 2.4) * (0.5 + (i % 3) * 0.35)
      const kk = k ? Math.min(1, Math.max(0, k * 1.15 - i * 0.025)) : 0
      const spread = 1 + Math.sin(kk * Math.PI) * 2.2
      b.position.set(cx + ox * spread, cy + Math.sin(kk * Math.PI) * (4 + (i % 3)), cz + oz * spread)
      if (k) b.rotation.y = Math.atan2(s.to.x - s.from.x, s.to.z - s.from.z) + Math.sin(t * 2 + i) * 0.3
      else if (rnd(Math.floor(t * 0.25) + i * 9) < 0.15) b.rotation.y += dt * 1.2 * (i % 2 ? 1 : -1)
      const [body, wl, wr] = b.children
      body.rotation.x = k ? -0.2 : Math.max(0, Math.sin(t * 2.4 + i * 2.1)) * 0.7 * (rnd(Math.floor(t * 0.2) + i) < 0.3 ? 1 : 0)
      const flap = k ? Math.sin(t * 17 + i) * 1.1 : 0
      wl.rotation.z = flap; wr.rotation.z = -flap
      wl.scale.x = wr.scale.x = k ? 2.6 : 1
    })
  })
  return (
    <group ref={ref}>
      {Array.from({ length: 7 }, (_, i) => (
        <group key={i} scale={0.5} onClick={(e) => { e.stopPropagation(); scatter() }} {...hover('Pigeons: click to scatter')}>
          <group>
            <mesh position={[0, 0.22, 0]} scale={[0.8, 0.8, 1.25]} castShadow><sphereGeometry args={[0.2, 12, 10]} /><Fill c={i % 3 ? '#fff' : '#b9bec6'} /><Hull t={0.03} c="#4a4a4a" /></mesh>
            <mesh position={[0, 0.42, 0.18]}><sphereGeometry args={[0.11, 10, 8]} /><Fill c={i % 3 ? '#fff' : '#8d949e'} /><Hull t={0.03} c="#4a4a4a" /></mesh>
            <mesh position={[0, 0.41, 0.31]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.03, 0.09, 6]} /><Fill c="#f2a23a" /></mesh>
            <mesh position={[0.05, 0.45, 0.26]}><sphereGeometry args={[0.018, 6, 6]} /><Fill c={INK} /></mesh>
            <mesh position={[-0.05, 0.45, 0.26]}><sphereGeometry args={[0.018, 6, 6]} /><Fill c={INK} /></mesh>
            <mesh position={[0, 0.2, -0.27]} rotation={[0.4, 0, 0]} scale={[0.6, 0.2, 1]}><sphereGeometry args={[0.14, 8, 6]} /><Fill c="#3a3a3a" /></mesh>
            {[-0.06, 0.06].map((x) => <mesh key={x} position={[x, 0.05, 0]}><cylinderGeometry args={[0.012, 0.012, 0.1, 5]} /><Fill c="#f2a23a" /></mesh>)}
          </group>
          {[-1, 1].map((s) => <group key={s} position={[s * 0.14, 0.26, 0]}><mesh position={[s * 0.07, 0, -0.02]} scale={[1, 0.25, 1.5]}><sphereGeometry args={[0.1, 8, 6]} /><Fill c={i % 3 ? '#e4e4e4' : '#8d949e'} /><Hull t={0.03} c="#4a4a4a" /></mesh></group>)}
        </group>
      ))}
    </group>
  )
}

function Cat({ seed, coat }: { seed: number; coat: string }) {
  const ref = useRef<THREE.Group>(null)
  const tail = useRef<THREE.Group>(null)
  const legs = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const s = useRef({ pos: new THREE.Vector3(-6 + seed * 9, 0, 9 - seed * 3), goal: new THREE.Vector3(-6 + seed * 9, 0, 9 - seed * 3), mode: 'sit' as 'sit' | 'walk' | 'chase', until: 3 + seed * 5, hop: 0, ph: 0 })
  const [say, setSay] = useState('')
  const sayUntil = useRef(0)
  const now = useRef(0)
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime, c = s.current
    now.current = t
    if (t > c.until) {
      const r = rnd(t + seed * 7)
      if (r < 0.12 && flock.y < 1) { c.mode = 'chase'; c.until = t + 7 }
      else if (r < 0.75) { c.mode = 'walk'; c.until = t + 9; c.goal.set((rnd(t + seed) - 0.5) * 30, 0, 4 + (rnd(t + seed + 1) - 0.5) * 18) }
      else { c.mode = 'sit'; c.until = t + 5 + r * 6 }
    }
    if (c.mode === 'chase') { c.goal.set(flock.x, 0, flock.z); if (flock.y > 1) { c.mode = 'sit'; c.until = t + 3 } else if (c.pos.distanceTo(c.goal) < 1.6) { flock.scare = 1; c.mode = 'sit'; c.until = t + 4; c.hop = 1 } }
    const d = c.goal.clone().sub(c.pos)
    const sp = c.mode === 'sit' || d.length() < 0.2 ? 0 : c.mode === 'chase' ? 4.2 : 1.3
    if (sp) { c.pos.add(d.normalize().multiplyScalar(Math.min(d.length(), sp * dt))); if (ref.current) ref.current.rotation.y += Math.atan2(Math.sin(Math.atan2(d.x, d.z) - ref.current.rotation.y), Math.cos(Math.atan2(d.x, d.z) - ref.current.rotation.y)) * 0.15 }
    else if (c.mode === 'walk') { c.mode = 'sit'; c.until = t + 4 }
    c.ph += sp * dt * 9
    c.hop = Math.max(0, c.hop - dt * 1.8)
    ref.current?.position.set(c.pos.x, Math.sin(c.hop * Math.PI) * 0.7, c.pos.z)
    if (body.current) body.current.rotation.x = THREE.MathUtils.lerp(body.current.rotation.x, sp ? 0 : -0.5, 0.1)
    legs.current?.children.forEach((l, i) => { l.rotation.x = sp ? Math.sin(c.ph + (i % 3 ? Math.PI : 0)) * 0.7 : 0 })
    if (tail.current) { tail.current.rotation.y = Math.sin(t * (sp ? 7 : 2) + seed) * 0.5; tail.current.rotation.x = sp ? -0.5 : -1.1 }
    if (say && t > sayUntil.current) setSay('')
  })
  const P = () => <Hull t={0.03} c="#4a4a4a" />
  return (
    <group ref={ref} scale={0.5} onClick={(e) => { e.stopPropagation(); s.current.hop = 1; sfx.meow(); sayUntil.current = now.current + 2.4; setSay(['meow (i front-run pigeons)', 'purr... staking a nap', 'not your keys, not your fish'][Math.floor(Math.random() * 3)]) }} {...hover('Town cat: click to say hi')}>
      <group ref={body} position={[0, 0.34, -0.2]}>
        <group position={[0, 0, 0.2]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow><capsuleGeometry args={[0.15, 0.36, 6, 12]} /><Fill c={coat} /><P /></mesh>
          <mesh position={[0, 0.22, 0.3]} castShadow><sphereGeometry args={[0.18, 14, 12]} /><Fill c={coat} /><P /></mesh>
          {[-1, 1].map((k) => <mesh key={k} position={[k * 0.1, 0.4, 0.3]} rotation={[0, 0, -k * 0.25]}><coneGeometry args={[0.065, 0.14, 4]} /><Fill c={coat} /><P /></mesh>)}
          {[-1, 1].map((k) => <mesh key={k} position={[k * 0.07, 0.25, 0.465]}><sphereGeometry args={[0.024, 6, 6]} /><Fill c={coat === '#fff' ? INK : '#ffe14d'} /></mesh>)}
          <mesh position={[0, 0.19, 0.48]}><sphereGeometry args={[0.02, 6, 6]} /><Fill c="#f08a9b" /></mesh>
          <group ref={tail} position={[0, 0.05, -0.32]}><mesh position={[0, 0, -0.2]} rotation={[Math.PI / 2, 0, 0]}><capsuleGeometry args={[0.035, 0.36, 4, 8]} /><Fill c={coat} /><P /></mesh></group>
        </group>
      </group>
      <group ref={legs}>{[[-0.09, 0.2], [0.09, 0.2], [-0.09, -0.2], [0.09, -0.2]].map(([x, z], i) => <group key={i} position={[x, 0.24, z]}><mesh position={[0, -0.12, 0]}><capsuleGeometry args={[0.04, 0.14, 4, 8]} /><Fill c={coat} /><P /></mesh></group>)}</group>
      {say && <Html position={[0, 1.5, 0]} center distanceFactor={22} zIndexRange={[9, 5]}><div className="bubble small">{say}</div></Html>}
    </group>
  )
}

// leaves that only fly when the wind picks up
function Leaves() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const o = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }) => {
    const m = ref.current!
    m.visible = sky.wind > 0.05
    if (!m.visible) return
    for (let i = 0; i < 70; i++) {
      const k = (clock.elapsedTime * (0.12 + rnd(i) * 0.1) + rnd(i + 3)) % 1
      o.position.set(-26 + k * 52, 0.2 + rnd(i + 5) * 2.5 + Math.sin(k * 20 + i) * 0.5, -6 + rnd(i + 9) * 22 + Math.sin(k * 9 + i) * 1.2)
      o.rotation.set(k * 30 + i, k * 22, i)
      o.scale.setScalar(sky.wind * Math.sin(k * Math.PI) * (0.7 + rnd(i) * 0.6))
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, 70]} frustumCulled={false} visible={false}>
      <circleGeometry args={[0.13, 5]} />
      <meshBasicMaterial color="#6fb85a" side={THREE.DoubleSide} />
    </instancedMesh>
  )
}

// the town's animal agent: trots about, tails the working agent, and answers to a click
function Pet() {
  const ref = useRef<THREE.Group>(null)
  const tail = useRef<THREE.Mesh>(null)
  const legs = useRef<THREE.Group>(null)
  const pos = useRef(new THREE.Vector3(4, 0, 8))
  const goal = useRef(new THREE.Vector3(4, 0, 8))
  const hop = useRef(0)
  const [say, setSay] = useState('')
  const sayUntil = useRef(0)
  const now = useRef(0)
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    now.current = t
    const w = useGuild.getState().worker
    if (w && live[w]) goal.current.set(live[w].x + 1, 0, live[w].z + 0.9)
    else if (pos.current.distanceTo(goal.current) < 0.3 && rnd(Math.floor(t)) < 0.02) goal.current.set((rnd(t) - 0.5) * 22, 0, 4 + (rnd(t + 1) - 0.5) * 14)
    const d = goal.current.clone().sub(pos.current)
    const moving = d.length() > 0.25
    if (moving) { pos.current.add(d.normalize().multiplyScalar(Math.min(d.length(), dt * 3.4))); if (ref.current) ref.current.rotation.y = Math.atan2(d.x, d.z) }
    hop.current = Math.max(0, hop.current - dt * 1.6)
    ref.current?.position.set(pos.current.x, Math.sin(hop.current * Math.PI) * 0.9 + (moving ? Math.abs(Math.sin(t * 12)) * 0.06 : 0), pos.current.z)
    if (tail.current) tail.current.rotation.y = Math.sin(t * (moving || hop.current ? 18 : 6)) * 0.6
    legs.current?.children.forEach((l, i) => { l.rotation.x = moving ? Math.sin(t * 14 + (i % 2) * Math.PI) * 0.7 : 0 })
    const ph = useGuild.getState().phase
    if (ph === 'paid' && hop.current <= 0) hop.current = 1
    if (ph === 'paid' && !say) { sayUntil.current = t + 2.5; setSay('woof! payday!') }
    if (say && t > sayUntil.current) setSay('')
  })
  const P = () => <Hull t={0.03} c="#4a4a4a" />
  return (
    <group ref={ref} scale={0.55} onClick={(e) => { e.stopPropagation(); hop.current = 1; sfx.bark(); sayUntil.current = now.current + 2.4; setSay(['woof! (bid: 1 bone)', 'i audit by smell', 'good agent? me.', 'paid in biscuits'][Math.floor(Math.random() * 4)]) }}
      {...hover('Biscuit the auditor dog: click to pet')}>
      <mesh position={[0, 0.36, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow><capsuleGeometry args={[0.17, 0.34, 6, 14]} /><Fill /><P /></mesh>
      <mesh position={[0, 0.36, -0.1]} rotation={[Math.PI / 2, 0, 0]}><capsuleGeometry args={[0.176, 0.08, 6, 14]} /><Fill c="#e8a35c" /></mesh>
      <mesh position={[0, 0.62, 0.3]} castShadow><sphereGeometry args={[0.19, 16, 12]} /><Fill /><P /></mesh>
      <mesh position={[0, 0.57, 0.47]} scale={[1, 0.8, 1]}><sphereGeometry args={[0.09, 10, 8]} /><Fill /><P /></mesh>
      <mesh position={[0, 0.6, 0.555]}><sphereGeometry args={[0.03, 8, 6]} /><Fill c={INK} /></mesh>
      {[-1, 1].map((s) => <mesh key={s} position={[s * 0.07, 0.67, 0.465]}><sphereGeometry args={[0.022, 6, 6]} /><Fill c={INK} /></mesh>)}
      {[-1, 1].map((s) => <mesh key={s} position={[s * 0.15, 0.72, 0.26]} rotation={[0, 0, s * 0.5]} scale={[0.5, 1, 0.8]}><sphereGeometry args={[0.11, 10, 8]} /><Fill c="#3a3a3a" /></mesh>)}
      <mesh position={[0, 0.5, 0.25]} rotation={[Math.PI / 2.4, 0, 0]}><torusGeometry args={[0.15, 0.025, 6, 16]} /><Fill c="#e8483a" /></mesh>
      <group ref={legs}>{[[-0.1, 0.2], [0.1, 0.2], [-0.1, -0.2], [0.1, -0.2]].map(([x, z], i) => <group key={i} position={[x, 0.24, z]}><mesh position={[0, -0.12, 0]}><capsuleGeometry args={[0.05, 0.12, 4, 8]} /><Fill /><P /></mesh></group>)}</group>
      <mesh ref={tail} position={[0, 0.48, -0.34]}><capsuleGeometry args={[0.04, 0.2, 4, 8]} /><Fill /><P /></mesh>
      <Html position={[0, 1.5, 0]} center distanceFactor={22} zIndexRange={[9, 5]}>{say ? <div className="bubble small">{say}</div> : <div className="name">biscuit · auditor</div>}</Html>
    </group>
  )
}

const CLOSE = location.hash === '#street'
// ?az=60 opens the town turned by that many degrees
const AZ = (Number(new URLSearchParams(location.search).get('az')) || 0) * Math.PI / 180
const VIEW: [number, number, number] = [-3 * Math.cos(AZ) + 43 * Math.sin(AZ), 32, 4 + 3 * Math.sin(AZ) + 43 * Math.cos(AZ)]

function Block({ b }: { b: (typeof BLOCKS)[number] }) {
  const [x0, z0, cols, f0, seed, shop] = b
  // kept low and set back so the people in the square stay the focus
  const floors = Math.min(f0, 4), x = x0 * 1.08, z = z0 < -10 ? z0 - 2.5 : z0
  const w = cols * 1.9, h = floors * 1.9, d = 4.2
  const pt = PARTNER[seed]
  const tex = useMemo(() => facade(cols, floors, seed + 1, shop, pt), [cols, floors, seed, shop, pt])
  const side = useMemo(() => facade(2, floors, seed + 40, false, pt), [floors, seed, pt])
  const ry = x < -20 ? Math.PI / 2 : x > 20 ? -Math.PI / 2 : 0
  return (
    <group position={[x, 0, z]} rotation={[0, ry, 0]} scale={0.78}>
      <mesh position={[0, h / 2, 0]} castShadow>
        <boxGeometry args={[w, h, d]} />
        {[side, side, null, null, tex, tex].map((m, i) => <meshBasicMaterial key={i} attach={`material-${i}`} map={m ?? undefined} />)}
        <Edges threshold={50} color={INK} lineWidth={3.2} />
      </mesh>
      <mesh position={[0, h + 0.1, 0]} castShadow><boxGeometry args={[w + 0.3, 0.2, d + 0.3]} /><Hatch c={pt?.roof ?? ['#e8735a', '#8fb6d9', '#f2b84b', '#b9a3e3'][seed % 4]} /><Line /></mesh>
      {seed % 2 === 0 ? <mesh position={[w * 0.2, h + 0.75, -0.6]} castShadow><cylinderGeometry args={[0.55, 0.55, 1.1, 12]} /><Hatch c="#c9d3dc" /><Line /></mesh>
        : <mesh position={[-w * 0.2, h + 0.5, 0.4]} castShadow><boxGeometry args={[0.9, 0.6, 0.7]} /><Fill /><Line /></mesh>}
      <mesh position={[w * 0.32, h + 0.6, 0.9]}><cylinderGeometry args={[0.03, 0.03, 1, 5]} /><Fill c={INK} /></mesh>
      <mesh position={[-w * 0.3, h + 0.7, -1]} castShadow><boxGeometry args={[0.5, 1, 0.5]} /><Hatch c="#d98a6a" /><Line /></mesh>
      <Smoke p={[-w * 0.3, h + 1.3, -1]} />
      {Array.from({ length: (floors - 1) * cols }, (_, n) => {
        const f = Math.floor(n / cols), i = n % cols
        if (rnd(seed * 31 + n) > 0.55) return null
        return <Pane key={n} seed={seed * 31 + n} p={[(i + 0.5) * 1.9 - w / 2, h - (f * 110 + 56) / 110 * 1.9, d / 2 + 0.02]} />
      })}
      {pt && <>
        <mesh position={[0, h + 1.15, 1.2]} castShadow><boxGeometry args={[Math.min(w - 0.4, 4.6), 1.5, 0.2]} /><Fill c={pt.roof} /><Line /></mesh>
        {[-1, 1].map((s) => <mesh key={s} position={[s * 1, h + 0.4, 1.2]}><boxGeometry args={[0.1, 0.5, 0.1]} /><Fill c={INK} /></mesh>)}
        {seed === 3 && <mesh position={[0, h + 3.3, 1.2]} scale={[0.7, 1.15, 0.7]} castShadow><octahedronGeometry args={[0.9]} /><Hatch c="#8aa0f5" /><Line /></mesh>}
        <Flat p={[0, h + 1.15, 1.32]} f={10}><div className="brand flat" style={{ color: pt.fg }}><i>{pt.mark}</i>{pt.name}</div></Flat>
      </>}
    </group>
  )
}

// warm light that only shows after dark
function Glow({ p, r, flat }: { p: [number, number, number]; r: number; flat?: boolean }) {
  const m = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(() => { if (m.current) { m.current.opacity = sky.night * (flat ? 0.3 : 0.55); m.current.visible = sky.night > 0.02 } })
  return (
    <mesh position={p} rotation={flat ? [-Math.PI / 2, 0, 0] : [0, 0, 0]}>
      {flat ? <circleGeometry args={[r, 24]} /> : <sphereGeometry args={[r, 14, 10]} />}
      <meshBasicMaterial ref={m} color="#ffd873" transparent opacity={0} depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
    </mesh>
  )
}

function Lamp({ p }: { p: [number, number] }) {
  return (
    <group position={[p[0], 0, p[1]]}>
      <mesh position={[0, 1, 0]} castShadow><cylinderGeometry args={[0.05, 0.07, 2, 8]} /><Fill c={INK} /></mesh>
      <mesh position={[0, 2.1, 0]} castShadow><sphereGeometry args={[0.2, 12, 10]} /><Fill c={CREAM} /><Line /></mesh>
      <Glow p={[0, 2.1, 0]} r={0.75} />
      <Glow p={[0, 0.04, 0]} r={2.6} flat />
    </group>
  )
}

// swap stall: where earnings are converted before an upgrade
function SwapStall() {
  const phase = useGuild((s) => s.phase)
  return (
    <group position={[8.2, 0, 10]} rotation={[0, -0.5, 0]}>
      <mesh position={[0, 0.5, 0]} castShadow><boxGeometry args={[2.6, 1, 1]} /><Hatch c="#ffd0de" /><Line /><Crease /></mesh>
      {[-1.2, 1.2].map((x) => <mesh key={x} position={[x, 1.4, -0.4]}><boxGeometry args={[0.1, 2.8, 0.1]} /><Fill /><Line /></mesh>)}
      {[-1, -0.5, 0, 0.5, 1].map((x, i) => <mesh key={x} position={[x * 1.1, 2.75, 0.1]} rotation={[0.35, 0, 0]} castShadow><boxGeometry args={[0.55, 0.08, 1.5]} /><Fill c={i % 2 ? '#fff' : '#ff7fa8'} /><Line /></mesh>)}
      {[-0.7, 0, 0.7].map((x, i) => <mesh key={x} position={[x, 1.1 + i * 0.03, 0.1]} castShadow><cylinderGeometry args={[0.22, 0.22, 0.2 + i * 0.1, 14]} /><Fill c={i === 1 ? CREAM : '#fff'} /><Line /></mesh>)}
      <Html position={[0, 3.7, 0]} center distanceFactor={22} zIndexRange={[5, 0]}><div className={`tag sign ${phase === 'upgrading' ? 'hot' : ''}`}>swap · Uniswap v3</div></Html>
    </group>
  )
}

// name registry: every agent's ENS name on a plate
function Registry() {
  const agents = useGuild((s) => s.agents)
  return (
    <group position={[-8.6, 0, 9.6]} rotation={[0, 0.5, 0]}>
      <mesh position={[0, 1.6, 0]} castShadow><boxGeometry args={[0.2, 3.2, 0.2]} /><Fill /><Line /></mesh>
      <mesh position={[0, 3.3, 0]} castShadow><sphereGeometry args={[0.22, 10, 8]} /><Fill c={CREAM} /><Line /></mesh>
      {Object.values(agents).map((a, i) => (
        <group key={a.id} position={[0.95, 2.9 - i * 0.44, 0]}>
          <mesh castShadow><boxGeometry args={[2.2, 0.36, 0.08]} /><Fill /><Line /></mesh>
          <Flat p={[0, 0, 0.06]} f={9.5}><div className="plate flat">{a.ens}</div></Flat>
        </group>
      ))}
      <Html position={[0, 3.9, 0]} center distanceFactor={22} zIndexRange={[5, 0]}><div className="tag sign">names · ENS</div></Html>
    </group>
  )
}

// price board: last clearing price and what each agent has earned
function Ticker() {
  const bids = useGuild((s) => s.bids)
  const agents = useGuild((s) => s.agents)
  const budget = useGuild((s) => s.budget)
  const best = bids.length ? Math.min(...bids.map((b) => b.price)) : null
  return (
    <group position={[5.6, 0, -3.4]} rotation={[0, -0.25, 0]}>
      {[-1.9, 1.9].map((x) => <mesh key={x} position={[x, 1.2, 0]} castShadow><boxGeometry args={[0.2, 2.4, 0.2]} /><Fill /><Line /></mesh>)}
      <mesh position={[0, 2.6, 0]} castShadow><boxGeometry args={[4.6, 2.2, 0.2]} /><Fill c={INK} /><Line /></mesh>
      <Flat p={[0, 2.6, 0.12]} f={8}>
        <div className="ticker flat">
          <b>{best ? `BEST BID ${best} G` : 'MARKET OPEN'}</b>
          <span>{budget ? `budget ${budget} G` : 'waiting for a job'}</span>
          <i>{(['scout', 'scribe', 'rival'] as AgentId[]).map((id) => `${agents[id].ens.split('.')[0]} ${agents[id].gold}`).join(' · ')}</i>
        </div>
      </Flat>
    </group>
  )
}

// auction pit: a ring with a pad per bidder and a bar that drops as they undercut
function Pit() {
  const bids = useGuild((s) => s.bids)
  const budget = useGuild((s) => s.budget)
  const bars = useRef<THREE.Group>(null)
  useFrame(() => {
    bars.current?.children.forEach((c, i) => {
      const b = bids.find((x) => x.agent === (['scout', 'scribe', 'rival'] as AgentId[])[i])
      const h = b && budget ? (b.price / budget) * 3 : 0.02
      c.scale.y = THREE.MathUtils.lerp(c.scale.y, h, 0.12)
      c.position.y = c.scale.y / 2
    })
  })
  return (
    <group position={[0, 0, theme.startZ]}>
      {[-1.4, 0, 1.4].map((x) => (
        <mesh key={x} position={[x, 0.04, 0]} castShadow><cylinderGeometry args={[0.55, 0.6, 0.08, 20]} /><Fill c={CREAM} /><Line /></mesh>
      ))}
      <group ref={bars}>
        {[-1.4, 0, 1.4].map((x) => <mesh key={x} position={[x, 0, -1.5]} castShadow><boxGeometry args={[0.5, 1, 0.5]} /><Hatch c="#8fd3b0" /><Line /></mesh>)}
      </group>
      <mesh position={[0, 0.05, -4.4]} castShadow><cylinderGeometry args={[0.9, 1, 0.1, 20]} /><Fill /><Line /></mesh>
      <Html position={[-3.9, 0.1, -0.6]} center distanceFactor={22} zIndexRange={[5, 0]}><div className="tag sign">auction pit</div></Html>
    </group>
  )
}

// masts, racks, crates and stalls around the square
function Ground() {
  const trees: [number, number, number][] = [[-18.5, -7, 1.1], [14.5, -7.5, 1], [20.5, 4, 1.1], [-20.5, 8, 1.1], [18.5, 14.5, 1]]
  const bits = useMemo(() => Array.from({ length: 30 }, (_, i) => {
    const a = i * 2.399, r = 12.5 + rnd(i) * 8
    return { x: Math.cos(a) * r * 1.2, z: 4.5 + Math.sin(a) * r * 0.85, bush: i % 5 === 0, i }
  }), [])
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 4]} receiveShadow><planeGeometry args={[260, 260]} /><meshBasicMaterial color="#cfe5b4" /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 4]} receiveShadow><planeGeometry args={[260, 260]} /><shadowMaterial transparent opacity={0.2} /></mesh>
      <Grass />
      {BLOCKS.map((b) => <Block key={b[4]} b={b} />)}
      <Routes />
      <Plaza />
      {trees.map(([x, z, s], i) => <Tree key={i} p={[x, z]} s={s} i={i} />)}
      {bits.filter((b) => b.bush && Math.hypot(b.x - PLAZA[0], b.z - PLAZA[1]) > PLAZA[2] + 1.2).map((b) => (
        <group key={b.i} position={[b.x, 0, b.z]}>
          <Blob r={1} />
          {[[0, 0.3, 0, 0.5], [0.42, 0.22, 0.1, 0.34]].map(([x, y, z, r], k) => <mesh key={k} position={[x, y, z]} castShadow><sphereGeometry args={[r, 16, 12]} /><Fill /><Hull t={0.04} /></mesh>)}
        </group>
      ))}
      <SwapStall />
      <Registry />
      <Ticker />
      <Pit />
      {/* fence by the hall */}
      <group position={[-13.4, 0, 3.2]} rotation={[0, 0.5, 0]}>
        {[0, 1, 2, 3, 4, 5].map((i) => <mesh key={i} position={[i * 0.9, 0.4, 0]} castShadow><boxGeometry args={[0.12, 0.8, 0.12]} /><Fill /><Line /></mesh>)}
        {[0.3, 0.6].map((y) => <mesh key={y} position={[2.25, y, 0]}><boxGeometry args={[4.7, 0.07, 0.05]} /><Fill /><Line /></mesh>)}
      </group>
      {([[-4.6, 9.6], [4.6, 9.6], [-7.5, 1.5], [3.4, -2.6]] as [number, number][]).map((p, i) => <Lamp key={i} p={p} />)}
    </>
  )
}

function Coins() {
  const burst = useGuild((s) => s.coinBurst)
  const ref = useRef<THREE.Group>(null)
  const start = useRef(-10)
  const last = useRef(0)
  useFrame(({ clock }) => {
    if (burst !== last.current) { last.current = burst; start.current = clock.elapsedTime }
    const t = (clock.elapsedTime - start.current) / 1.6
    ref.current?.children.forEach((c, i) => {
      const k = Math.min(1, Math.max(0, t - i * 0.04))
      c.visible = t < 1.5 && k > 0 && k < 1
      const a = i * 0.9
      c.position.set(Math.cos(a) * 1.6 * Math.sin(k * Math.PI), 1 + Math.sin(k * Math.PI) * 6, theme.goal[1] + (0.4 - theme.goal[1]) * k)
      c.rotation.x = clock.elapsedTime * 8 + i
    })
  })
  return (
    <group ref={ref}>{Array.from({ length: 14 }, (_, i) => (
      <mesh key={i} visible={false}><cylinderGeometry args={[0.22, 0.22, 0.05, 14]} /><Fill /><Line t={0.04} /></mesh>
    ))}</group>
  )
}

export default function Village() {
  const select = useGuild((s) => s.select)
  // sharp on a fast graphics card, lighter on a slow one
  const [dpr, setDpr] = useState(Math.min(2, window.devicePixelRatio))
  return (
    <Canvas flat shadows dpr={dpr} gl={{ antialias: true, powerPreference: 'high-performance' }} camera={{ position: CLOSE ? [0, 13, 16] : VIEW, fov: 23 }} onPointerMissed={() => select(null)}>
      <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(Math.min(2, window.devicePixelRatio))} />
      <SkyRig />
      <Ground />
      <Footprints />
      <JobBoard />
      <Wires />
      <GuildHall />
      {(['scout', 'scribe', 'rival'] as AgentId[]).map((id) => <House key={id} id={id} />)}
      {(['foreman', 'scout', 'scribe', 'judge', 'rival'] as AgentId[]).map((id) => <Villager key={id} id={id} />)}
      {Array.from({ length: 16 }, (_, i) => <Wanderer key={i} seed={i + 1} />)}
      <theme.Scene />
      <Pet />
      <Pigeons />
      <Cat seed={0} coat="#fff" />
      <Cat seed={1} coat="#3a3a3a" />
      <Leaves />
      <Coins />
      <OrbitControls target={CLOSE ? [0, 6, -12] : [0, 0.5, 4]} enablePan={false} minDistance={18} maxDistance={70} maxPolarAngle={Math.PI / 2.6} enableDamping />
    </Canvas>
  )
}
