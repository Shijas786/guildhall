// Runs one agent-written script and prints what it logged. Started by work.js as its own process with
// --permission (no files, no child processes, no workers) and an empty environment, so the script sees no keys.
import vm from 'node:vm'

let code = ''
for await (const chunk of process.stdin) code += chunk
// the script's world holds nothing from this process: its console is built inside the context, keeps the log there and
// hands back one string at the end. It captures what it needs up front, so the script cannot swap those out from under it.
// Promises the script awaits are drained inside the same 2 second limit.
const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate' })
const dump = vm.runInContext(`(() => {
  'use strict'
  const S = String, J = JSON.stringify
  let buf = '', lines = 0, cut = false
  const show = (x) => { if (typeof x === 'string') return x; try { const j = J(x); return j === undefined ? S(x) : j } catch (e) { try { return S(x) } catch (e2) { return '?' } } }
  const log = (...a) => {
    let line = ''
    for (let i = 0; i < a.length && i < 20; i++) line += (i ? ' ' : '') + show(a[i])
    if (lines >= 200 || buf.length + line.length > 3800) { cut = true; return }
    lines++; buf += line + '\\n'
  }
  globalThis.console = Object.freeze({ log, info: log, warn: log, error: log })
  // a run that logged more than fits is not a clean pass: say so instead of dropping what came after
  return () => buf + (cut ? 'ERROR: the script printed more than the sandbox keeps (200 lines), so later results are missing\\n' : '')
})()`, context)
let failed = ''
try {
  new vm.Script(code, { filename: 'work.js' }).runInContext(context, { timeout: 2000 })
} catch (e) {
  let m = 'error'
  try { m = String(e && e.message ? e.message : e) } catch { /* keep the default */ }
  failed = `ERROR: ${m}`
}
let text = ''
try { text = dump() } catch { /* nothing logged */ }
process.stdout.write((typeof text === 'string' ? text : '') + failed)
process.exit(0)
