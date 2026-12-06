// Runs one agent-written script and prints what it logged. Started by work.js as its own process with
// --permission (no files, no child processes, no workers) and an empty environment, so the script sees no keys.
import vm from 'node:vm'

let code = ''
for await (const chunk of process.stdin) code += chunk
const out = []
const emit = (s) => { if (out.length < 200 && typeof s === 'string') out.push(s.slice(0, 400)) }
// the script's world holds nothing from this process: its console is built inside the context and only hands back strings
const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } })
vm.runInContext(`(emit) => {
  const show = (x) => { if (typeof x === 'string') return x; try { const j = JSON.stringify(x); return j === undefined ? String(x) : j } catch { return String(x) } }
  const log = (...a) => { emit(a.map(show).join(' ')) }
  globalThis.console = Object.freeze({ log, info: log, warn: log, error: log })
}`, context)(emit)
try {
  new vm.Script(code, { filename: 'work.js' }).runInContext(context, { timeout: 2000 })
} catch (e) {
  let m = 'error'
  try { m = String(e && e.message ? e.message : e) } catch { /* keep the default */ }
  out.push(`ERROR: ${m}`)
}
process.stdout.write(out.join('\n').slice(0, 4000))
process.exit(0)
