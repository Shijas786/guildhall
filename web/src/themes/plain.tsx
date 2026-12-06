import { eth } from '../../currency.js'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { CREAM, Fill, Hatch, INK, Line } from '../ink'
import { useGuild } from '../store'
import type { Theme } from './types'

const CHECK: [number, number] = [0, 7.8]
const GOAL: [number, number] = [0, 11.2]

function Payout() {
  const phase = useGuild((s) => s.phase)
  const budget = useGuild((s) => s.budget)
  const door = useRef<THREE.Group>(null)
  const wheel = useRef<THREE.Mesh>(null)
  const open = phase === 'paid' || phase === 'upgrading'
  useFrame(({ clock }) => {
    if (door.current) door.current.rotation.y = THREE.MathUtils.lerp(door.current.rotation.y, open ? -1.9 : 0, 0.08)
    if (wheel.current) wheel.current.rotation.z = phase === 'idle' ? 0 : clock.elapsedTime * (open ? 4 : 0.6)
  })
  return (
    <group position={[GOAL[0], 0, GOAL[1] + 0.6]} onClick={(e) => { e.stopPropagation(); useGuild.getState().openInfo('ethereum') }}>
      <mesh position={[0, 1, 0]} castShadow><boxGeometry args={[2.6, 2, 1.6]} /><Hatch c="#ffd98a" /><Line /></mesh>
      <mesh position={[0, 1, 0.81]}><circleGeometry args={[0.8, 24]} /><Fill c={INK} /></mesh>
      {[0, 1, 2].map((i) => <mesh key={i} position={[-0.3 + i * 0.3, 0.45 + i * 0.05, 0.6]}><cylinderGeometry args={[0.2, 0.2, 0.3, 12]} /><Fill c={CREAM} /></mesh>)}
      <group ref={door} position={[-0.8, 1, 0.84]}>
        <mesh position={[0.8, 0, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.85, 0.85, 0.12, 24]} /><Fill /><Line /></mesh>
        <mesh ref={wheel} position={[0.8, 0, 0.1]}><torusGeometry args={[0.35, 0.05, 6, 6]} /><Fill c={INK} /></mesh>
      </group>
      <Html position={[0, 2.7, 0]} center distanceFactor={22} zIndexRange={[5, 0]}>
        <div className={`tag sign click ${open ? 'hot' : ''}`} onClick={() => useGuild.getState().openInfo('ethereum')}>{phase === 'idle' ? 'escrow · Ethereum Sepolia' : open ? `escrow · ${eth(budget)} released` : `escrow · ${eth(budget)} locked`}</div>
      </Html>
    </group>
  )
}

function Desk() {
  const gate = useGuild((s) => s.gate)
  const JL = useGuild((s) => s.agents.judge.level)
  const bar = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (!bar.current) return
    bar.current.position.y = THREE.MathUtils.lerp(bar.current.position.y, gate === 'open' ? 2.1 : 0.8, 0.12)
    bar.current.position.x = gate === 'rejected' ? Math.sin(clock.elapsedTime * 40) * 0.08 : 0
  })
  const eye = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (eye.current) eye.current.rotation.y = gate === 'checking' ? Math.sin(clock.elapsedTime * 5) * 0.5 + 0.9 : clock.elapsedTime * 0.5
    if (beam.current) { beam.current.visible = gate === 'checking'; beam.current.position.y = 0.3 + (Math.sin(clock.elapsedTime * 6) * 0.5 + 0.5) * 1.6 }
  })
  return (
    <group position={[CHECK[0], 0, CHECK[1]]}>
      <group position={[-3.6, 0, 0.3]} scale={0.75}>
        <mesh position={[0, 1.6, 0]} castShadow><cylinderGeometry args={[0.55, 0.75, 3.2, 8]} /><Hatch c="#c9b8f0" /><Line /></mesh>
        <mesh position={[0, 3.3, 0]} castShadow><cylinderGeometry args={[0.9, 0.7, 0.3, 8]} /><Fill /><Line /></mesh>
        {/* the judge's tower earns a gold balcony, a seal, then a banner */}
        {JL >= 2 && <mesh position={[0, 2.3, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.72, 0.07, 8, 24]} /><Fill c="#ffc94d" /><Line /></mesh>}
        {JL >= 3 && <mesh position={[0, 1.3, 0.72]} rotation={[-0.06, 0, 0]}><circleGeometry args={[0.32, 20]} /><Fill c="#ffc94d" /><Line /></mesh>}
        {JL >= 4 && <><mesh position={[0, 5, 0]}><cylinderGeometry args={[0.03, 0.03, 1.6, 6]} /><Fill c={INK} /></mesh><mesh position={[0.4, 5.5, 0]}><planeGeometry args={[0.8, 0.45]} /><meshBasicMaterial color="#c9b8f0" side={THREE.DoubleSide} toneMapped={false} /></mesh></>}
        <group ref={eye} position={[0, 3.85, 0]}>
          <mesh castShadow><sphereGeometry args={[0.42, 14, 10]} /><Fill /><Line /></mesh>
          <mesh position={[0, 0, 0.4]}><circleGeometry args={[0.2, 14]} /><Fill c="#111" /></mesh>
        </group>
      </group>
      <mesh ref={beam} position={[0, 1, -0.9]} visible={false}><boxGeometry args={[2.6, 0.05, 0.05]} /><Fill c="#111" /></mesh>
      {[-1.5, 1.5].map((x) => (
        <mesh key={x} position={[x, 1.2, 0]} castShadow><boxGeometry args={[0.3, 2.4, 0.3]} /><Fill /><Line /></mesh>
      ))}
      <mesh position={[0, 2.5, 0]} castShadow><boxGeometry args={[3.5, 0.3, 0.4]} /><Fill /><Line /></mesh>
      <mesh ref={bar} position={[0, 0.8, 0]}><boxGeometry args={[2.7, 0.16, 0.12]} /><Fill c={gate === 'open' ? '#fff' : '#111'} /><Line /></mesh>
      <Html position={[0, 3.2, 0]} center distanceFactor={22} zIndexRange={[5, 0]}>
        <div className={`tag sign ${gate === 'rejected' ? 'bad' : gate === 'open' ? 'hot' : ''}`}>{gate === 'rejected' ? 'rejected' : gate === 'open' ? 'verified' : gate === 'checking' ? 'scanning work' : 'judge gate'}</div>
      </Html>
    </group>
  )
}

export const plain: Theme = {
  name: 'Plain',
  startZ: 3.6,
  checkpoint: CHECK,
  goal: GOAL,
  Scene: () => (<><Payout /><Desk /></>),
  text: {
    posted: 'Job posted. They run for it',
    working: 'Writing the brief',
    judging: 'The Judge is checking',
    rejected: 'Rejected. Sent back',
    paid: 'Verified. Payment settled',
    start: 'New job! Go!',
    racing: 'Running for the job.',
    win: 'Paid!',
  },
}
