// The kinds of job the town takes besides a research brief: a website, code (a tested script or a Solidity contract) and a logo.
// The server makes the work, checks it itself (runs the tests, compiles the contract) and keeps it; the browser only gets a copy to show.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const KINDS = ['website', 'code', 'logo']
export const NOUN = { brief: 'brief', website: 'website', code: 'code', logo: 'logo' }
const SANDBOX = fileURLToPath(new URL('./sandbox.mjs', import.meta.url))
const IMAGE_MODEL = process.env.LOGO_MODEL || 'gpt-image-2.6-flare'
const one = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const unfence = (t) => { const m = String(t).match(/```[a-zA-Z]*\n([\s\S]*?)```/); return (m ? m[1] : String(t)).trim() }
// a code job is a contract when the patron asks for one, otherwise a script with its own tests
export const lang = (title) => (/\b(contract|solidity|erc-?\d+|token|nft|on-?chain|vault|escrow|dao|staking)\b/i.test(title) ? 'solidity' : 'javascript')

// ---- what each agent is asked to make
export function ask(type, b, persona) {
  const title = one(b.title, 120), hurry = b.agent === 'rival'
  const redo = b.feedback ? ` The judge rejected the last attempt because: ${one(b.feedback, 200)}. Fix that.` : ''
  if (type === 'website') return { tokens: 4000, system: persona, user:
    `Build the website a patron paid for: "${title}".` +
    (hurry ? ' You are in a hurry: a bare page with one heading and one short paragraph, no styling.' : ' One page with a clear hero, at least three sections of real copy (no lorem ipsum) and a footer. Responsive layout, a deliberate colour palette, good type and spacing. At most 140 lines.') +
    ' Reply with one complete HTML file and nothing else, from <!doctype html> to </html>. All CSS goes in one <style> tag. No JavaScript, no external files, fonts or images: draw visuals with CSS, inline SVG or emoji.' + redo }
  if (type === 'code' && lang(title) === 'solidity') return { tokens: 2500, system: persona, user:
    `Write the smart contract a patron paid for: "${title}".` +
    (hurry ? ' You are in a hurry: the bare minimum, no comments, no events, no input checks.' : ' Check inputs with custom errors or require, emit an event on every state change, and give every external function a one-line NatSpec comment.') +
    ' Reply with one Solidity file and nothing else: an SPDX line, `pragma solidity ^0.8.24;`, exactly one contract, no imports, and a constructor that takes no arguments (the patron deploys it to Sepolia from their own wallet). At most 90 lines.' + redo }
  if (type === 'code') return { tokens: 2500, system: persona, user:
    `Write the code a patron paid for: "${title}".` +
    (hurry ? ' You are in a hurry: just the function, no tests.' : ' After the code, test it: at least four cases including an edge case. For each case print `PASS: <name>` or `FAIL: <name>: <detail>` with console.log, and finish by printing `<passed>/<total> passed`.') +
    ' Reply with one self-contained JavaScript file and nothing else. No imports, no require, no network, no files, no timers: it runs once in a locked sandbox with only console.log. At most 90 lines.' + redo }
  return null
}

// ---- checks the server runs itself, so the judge reads real output and not the agent's word for it
function runScript(code) {
  return new Promise((done) => {
    let out = '', err = ''
    const p = spawn(process.execPath, ['--permission', `--allow-fs-read=${SANDBOX}`, '--max-old-space-size=64', SANDBOX], { env: {}, timeout: 6000, stdio: ['pipe', 'pipe', 'pipe'] })
    p.stdout.on('data', (c) => { if (out.length < 8000) out += c })
    p.stderr.on('data', (c) => { if (err.length < 2000) err += c })
    p.on('error', () => done({ ok: false, output: 'The sandbox could not start, so the script was not run.' }))
    p.on('close', (status, signal) => {
      if (signal) return done({ ok: false, output: `${out}\nERROR: stopped after 6 seconds`.trim() })
      if (status !== 0) return done({ ok: false, output: `The sandbox could not run the script.\n${err.slice(0, 400)}`.trim() })
      const text = out.trim() || '(the script printed nothing)'
      done({ ok: /PASS/.test(text) && !/\bFAIL\b|ERROR:/.test(text), output: text })
    })
    p.stdin.on('error', () => {})
    p.stdin.end(code)
  })
}

let solc
async function compile(source) {
  solc ??= (await import('solc')).default
  const input = { language: 'Solidity', sources: { 'Work.sol': { content: source } }, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } } }
  // no import callback: a contract that imports anything fails to compile
  const res = JSON.parse(solc.compile(JSON.stringify(input)))
  const notes = (res.errors ?? []).map((e) => one(e.formattedMessage, 300))
  const errors = (res.errors ?? []).filter((e) => e.severity === 'error')
  const version = `solc ${solc.version().split('+')[0]}`
  const found = Object.entries(res.contracts?.['Work.sol'] ?? {}).filter(([, c]) => c.evm.bytecode.object)
  if (errors.length || !found.length) return { ok: false, output: `${version}: does not compile\n${notes.join('\n') || 'no deployable contract in the file'}`.slice(0, 4000) }
  const [name, c] = found[found.length - 1]
  const ctor = c.abi.find((x) => x.type === 'constructor')
  const fns = c.abi.filter((x) => x.type === 'function').map((x) => `${x.name}(${x.inputs.map((i) => i.type).join(',')})`)
  const deployable = !ctor?.inputs?.length
  return {
    ok: deployable, name, abi: c.abi, bytecode: deployable ? `0x${c.evm.bytecode.object}` : undefined,
    output: [`${version}: compiled ${name} with ${notes.length} warning${notes.length === 1 ? '' : 's'}`, `bytecode ${c.evm.bytecode.object.length / 2} bytes (limit 24576)`, `functions: ${fns.join(', ') || 'none'}`, deployable ? 'constructor takes no arguments: ready to deploy' : 'constructor takes arguments: cannot be deployed with one button', ...notes].join('\n').slice(0, 4000),
  }
}

async function image(title, hurry) {
  const prompt = hurry
    ? `A rushed logo for "${title}": one rough grey pencil scribble on white paper, unfinished, no colour.`
    : `A logo for "${title}". One bold, simple mark centred on a plain light background, flat vector style, strong silhouette, at most three colours, generous margin. No mockup, no photograph, no small text.`
  const r = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: '1024x1024', quality: hurry ? 'low' : 'medium', output_format: 'webp', output_compression: 80, n: 1 }), signal: AbortSignal.timeout(90000) })
  if (!r.ok) throw new Error(`image ${r.status}`)
  return { text: prompt, image: `data:image/webp;base64,${(await r.json()).data[0].b64_json}`, model: IMAGE_MODEL }
}

// ---- the server keeps every piece of work it made; the judge and the reviewers read this copy, never one sent back by a browser
const kept = new Map()
let n = 0
export const work = (id) => kept.get(String(id))
function keep(w) {
  const id = `${Date.now().toString(36)}${(++n).toString(36)}`
  kept.set(id, { ...w, at: Date.now() })
  for (const [k, v] of kept) if (Date.now() - v.at > 3600000 || kept.size > 300) kept.delete(k); else break
  return { id, ...w }
}

// write(system, user, tokens) is the worker model; returns the work with the result of the server's own check
export async function make(type, b, persona, write) {
  const title = one(b.title, 120)
  if (type === 'logo') return keep({ type, ...(await image(title, b.agent === 'rival')) })
  const q = ask(type, b, persona)
  const { text: raw, model } = await write(q.system, q.user, q.tokens)
  const text = unfence(raw).slice(0, 24000)
  if (type === 'website') return keep({ type, lang: 'html', text, model })
  const l = lang(title)
  const check = l === 'solidity' ? await compile(text) : await runScript(text)
  return keep({ type, lang: l, text, model, ...check })
}

// ---- how the judge and the reviewers see a piece of work
export const view = (w) => w.type === 'logo'
  ? `The logo image is attached. It was generated from this prompt: ${w.text}`
  : `${w.text.slice(0, 14000)}${w.output ? `\n\n${w.lang === 'solidity' ? 'Compiler output' : 'Test output'} (produced by the guild server, not by the agent):\n${w.output}` : ''}`
const REPLY = ' 60 is the pass mark. Reply as JSON: {"score": 0-100, "reason": "at most 12 words"}.'
export const RUBRIC = {
  website: 'You are the guild judge. You score a paid one-page website, delivered as a single HTML file with inline CSS and no JavaScript (that format is fixed by the guild, never mark it down). Rubric: does what the job asked, with real specific copy (30); structure: hero, at least three sections, footer (25); visual design: palette, type, spacing, responsive rules (30); valid, complete HTML (15). A bare unstyled page or one with almost no content cannot score above 45.' + REPLY,
  javascript: 'You are the guild judge. You score paid code: one JavaScript file that carries its own tests. The guild server ran the file in a sandbox and the real output is given below the code; trust that output over any claim in the code. Rubric: solves the job as asked (35); the tests ran and passed, at least four cases including an edge case (35); correct handling of bad input (15); readable code (15). Code with no tests, with a failing test or with a runtime error cannot score above 45.' + REPLY,
  solidity: 'You are the guild judge. You score a paid Solidity contract. The guild server compiled it and the real compiler output is given below the code; trust that output. The format is fixed by the guild: one file, no imports, a constructor with no arguments. Rubric: does what the job asked (35); compiles and is ready to deploy (25); safety: access control, input checks, no obvious reentrancy or overflow traps (25); events and NatSpec comments (15). A contract that does not compile, or that has no input checks and no events, cannot score above 45.' + REPLY,
  logo: 'You are the guild judge. You score a paid logo; the image is attached. Rubric: fits the job as asked (30); a clear, simple mark that would still read at small size (30); finished, deliberate craft and colour (25); no clutter or stray text (15). A rough, unfinished or scribbled sketch cannot score above 45.' + REPLY,
}
export const rubric = (w) => RUBRIC[w.type === 'code' ? w.lang : w.type]
