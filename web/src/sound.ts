let ctx: AudioContext | null = null
let master: GainNode | null = null
let musicOn = false
let musicTimer: number | undefined

function ac() {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0.5
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.2, delay = 0, slideTo?: number) {
  const c = ac()
  const t = c.currentTime + delay
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(master!)
  o.start(t)
  o.stop(t + dur + 0.05)
}

function noise(dur: number, vol: number, delay = 0, freq = 2000, swell = false) {
  const c = ac()
  const t = c.currentTime + delay
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = c.createBufferSource()
  src.buffer = buf
  const f = c.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.setValueAtTime(freq, t)
  if (swell) { f.frequency.linearRampToValueAtTime(freq * 2.2, t + dur * 0.45); f.frequency.linearRampToValueAtTime(freq, t + dur) }
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(vol, t + (swell ? dur * 0.4 : 0.01))
  g.gain.linearRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(master!)
  src.start(t)
}

export const sfx = {
  coin: () => { tone(988, 0.08, 'square', 0.12); tone(1319, 0.3, 'square', 0.12, 0.08) },
  bid: () => tone(520 + Math.random() * 240, 0.12, 'triangle', 0.18),
  post: () => { tone(392, 0.15, 'triangle', 0.2); tone(523, 0.15, 'triangle', 0.2, 0.12); tone(659, 0.25, 'triangle', 0.2, 0.24) },
  reject: () => { tone(160, 0.35, 'sawtooth', 0.22, 0, 90); tone(120, 0.4, 'square', 0.12, 0.05, 70) },
  approve: () => { tone(659, 0.12, 'sine', 0.2); tone(880, 0.3, 'sine', 0.2, 0.1) },
  upgrade: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.25, 'triangle', 0.18, i * 0.09)),
  taunt: () => { tone(300, 0.15, 'sawtooth', 0.12, 0, 220); tone(260, 0.2, 'sawtooth', 0.12, 0.16, 180) },
  click: () => tone(700, 0.05, 'sine', 0.1),
  hint: () => { if (ctx) tone(1200 + Math.random() * 500, 0.04, 'sine', 0.035) },
  bark: () => { tone(420, 0.09, 'square', 0.16, 0, 240); tone(460, 0.11, 'square', 0.16, 0.14, 230) },
  meow: () => { tone(620, 0.22, 'triangle', 0.16, 0, 980); tone(980, 0.3, 'triangle', 0.14, 0.2, 520) },
  flutter: () => { if (ctx) for (let i = 0; i < 6; i++) noise(0.05, 0.022, i * 0.07, 2200) },
  rustle: () => { for (let i = 0; i < 5; i++) noise(0.09, 0.07, i * 0.07, 4200) },
  bell: () => { [880, 1108, 1320, 1760].forEach((f, i) => tone(f, 1.6, 'sine', 0.12 / (i + 1))); tone(880, 1.4, 'sine', 0.1, 0.5) },
  wind: () => { if (ctx) noise(5, 0.09, 0, 500, true) },
}

const SCALE = [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3]
const PROG = [[0, 2, 4], [3, 5, 7], [4, 6, 1], [3, 5, 0]]

export function toggleMusic(): boolean {
  musicOn = !musicOn
  if (!musicOn) { window.clearInterval(musicTimer); return false }
  ac()
  let step = 0
  const play = () => {
    const chord = PROG[Math.floor(step / 8) % PROG.length]
    const n = chord[step % 3]
    tone(SCALE[n] * (step % 4 === 3 ? 2 : 1), 0.5, 'sine', 0.06)
    if (step % 8 === 0) tone(SCALE[chord[0]] / 2, 1.6, 'triangle', 0.07)
    step++
  }
  play()
  musicTimer = window.setInterval(play, 300)
  return true
}
