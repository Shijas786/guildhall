import { useEffect, useState } from 'react'
import Village from './Village'
import Hud from './Hud'
import Proof from './Proof'

export default function App() {
  const [proof, setProof] = useState(location.hash === '#/proof')
  useEffect(() => { history.replaceState(null, '', proof ? '#/proof' : location.pathname) }, [proof])
  // floating labels never sit on top of each other: the less important one fades until there is room
  useEffect(() => {
    const rank = (e: Element) => e.classList.contains('bubble') ? 5 : e.classList.contains('main') ? 4 : e.classList.contains('hot') ? 3 : e.classList.contains('sign') ? 2 : 1
    const id = setInterval(() => {
      const els = [...document.querySelectorAll('.tag, .name, .bubble')].map((e) => ({ e: e as HTMLElement, r: e.getBoundingClientRect(), k: rank(e) })).filter((x) => x.r.width > 0).sort((p, q) => q.k - p.k)
      const kept: DOMRect[] = []
      for (const { e, r } of els) {
        const hit = kept.some((o) => r.left < o.right + 4 && r.right > o.left - 4 && r.top < o.bottom + 3 && r.bottom > o.top - 3)
        e.classList.toggle('dodge', hit)
        if (!hit) kept.push(r)
      }
    }, 140)
    return () => clearInterval(id)
  }, [])
  return (
    <>
      <Village />
      <Hud onProof={() => setProof(true)} />
      {proof && <Proof onClose={() => setProof(false)} />}
    </>
  )
}
