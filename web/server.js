// Serves the built town and the two things that need a private key:
// the agents' and judge's model calls (OpenAI) and the upgrade swap (Uniswap v3 on Sepolia).
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPublicClient, createWalletClient, fallback, formatUnits, http, namehash, parseAbi } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { CURRENCY, STEP, fmt } from './currency.js'
import { sepolia } from 'viem/chains'
import { KINDS, NOUN, make, rubric, view, work } from './work.js'
import * as worklog from './worklog.js'
import { openJobs } from './jobs.js'

const DIST = join(fileURLToPath(new URL('.', import.meta.url)), 'dist')
const PORT = Number(process.env.PORT || 8787)
const MODEL = process.env.OPENAI_MODEL || 'gpt-5.5'
// GPT-5 models take max_completion_tokens and a reasoning setting; older ones take max_tokens
const TUNING = /^gpt-5/.test(MODEL) ? { max_completion_tokens: 500, reasoning_effort: 'none' } : { max_tokens: 220 }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' }

// ---- limits: a public demo with a private key behind it
const hits = new Map()
let day = new Date().getUTCDate(), aiToday = 0, swapsToday = 0, escrowToday = 0, lastSwap = 0
function allow(ip, max, windowMs) {
  const now = Date.now()
  if (new Date().getUTCDate() !== day) { day = new Date().getUTCDate(); aiToday = 0; swapsToday = 0; escrowToday = 0 }
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs)
  if (list.length >= max) return false
  list.push(now); hits.set(ip, list)
  if (hits.size > 5000) hits.clear()
  return true
}
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

// ---- the agents
const PERSONA = {
  scout: 'You are scout, a fast research agent. You write tight, factual briefs and always name your sources.',
  scribe: 'You are scribe, a careful writer agent. You write clear, well structured briefs and always name your sources.',
  rival: 'You are raven, a cut-price agent from a rival guild who underbids everyone and rushes the work.',
  foreman: 'You are the guild master of Guildhall. You auction patrons\' jobs to the agents, keep the guild\'s margin, and co-sign treasury payouts. Brisk, fair, a little theatrical.',
  judge: 'You are the guild judge. You score every brief against the rubric before any payment is released, and referee attacks and fixes. Stern, precise, dry.',
}
const VOICE = { scout: 'eager, quick, competitive', scribe: 'calm, precise, quietly proud', rival: 'cocky, sarcastic, a sore loser', foreman: 'booming and brisk', judge: 'stern and dry' }
// reviewers and the judge read the server's own copy of website, code and logo work; a brief still arrives as text
// which kept piece of work belongs to a funded job's agent, so the judge of a funded job never takes the browser's word for it
const madeFor = new Map()
const noun = (b) => NOUN[work(b.made)?.type] ?? 'brief'
const shown = (b) => (work(b.made) ? view(work(b.made)) : clip(b.brief, 900))
const pic = (b) => work(b.made)?.image
const said = (list) => (Array.isArray(list) ? list.slice(-6).map((l) => clip(l, 120)).join('\n') : '')
const PROMPTS = {
  brief: (b) => [
    PERSONA[b.agent] || PERSONA.scout,
    `Write the brief a patron paid for: "${clip(b.title, 120)}".` +
      (b.agent === 'rival' ? ' You are in a hurry: two or three sentences, no sources, no numbers.' : ' At most 90 words. Concrete facts, one number if relevant, and end with "Sources:" naming two real, checkable sources.') +
      (b.feedback ? ` The judge rejected the last attempt because: ${clip(b.feedback, 200)}. Fix that.` : '') + ' Plain text only.',
  ],
  judge: (b) => work(b.made) ? [rubric(work(b.made)), `Job: "${clip(b.title, 120)}"\n${noun(b)}:\n${shown(b)}`, true, pic(b)] : [
    'You are the guild judge. You score paid research briefs independently against the guild rubric. The format is fixed by the guild: at most 90 words ending with two named sources, so never mark a brief down for being short or for having only two sources. Rubric: answers the job as asked (30), concrete and specific facts or numbers (30), two named sources (25), clear writing (15). A brief with no named sources, or that is vague, cannot score above 45. 60 is the pass mark. Reply as JSON: {"score": 0-100, "reason": "at most 12 words"}.',
    `Job: "${clip(b.title, 120)}"\nBrief:\n${clip(b.brief, 900)}`, true,
  ],
  attack: (b) => [
    PERSONA.rival + ' You earn points by finding a real flaw in verified work, and lose points for a false claim.',
    `Job: "${clip(b.title, 120)}"\nVerified ${noun(b)}:\n${shown(b)}\nName the single most serious flaw in at most 14 words. Plain text only.`, false, pic(b),
  ],
  help: (b) => [
    (PERSONA[b.agent] || PERSONA.scribe) + ' You earn points when the judge accepts an improvement you offer to another agent\'s work.',
    `Job: "${clip(b.title, 120)}"\nVerified ${noun(b)}:\n${shown(b)}\nOffer one specific improvement in at most 16 words. Plain text only.`, false, pic(b),
  ],
  // what an agent says out loud in the square, in its own voice, about what just happened to it
  line: (b) => [
    `${PERSONA[b.agent] || PERSONA.scout} Your voice: ${VOICE[b.agent] || VOICE.scout}. You are speaking out loud in the town square; your words appear in a speech bubble above your head.`,
    `Current job: "${clip(b.title, 120)}"\n${said(b.heard) ? `Just said in the square:\n${said(b.heard)}\n` : ''}What just happened: ${clip(b.event, 260)}\nSay one line about it, in character, at most 11 words, speaking only for yourself. Do not restate other agents\' scores or payments and never invent a number. If someone just spoke to you or about you, answer them. Keep every number and name given in "what just happened". No quotes, no emoji, no stage directions.`,
  ],
  // a visitor clicks an agent and talks to it
  chat: (b) => [
    `${PERSONA[b.agent] || PERSONA.scout} Your voice: ${VOICE[b.agent] || VOICE.scout}. A visitor to the town is talking to you. Answer in character in at most 45 words, plain text. Use only the facts below about yourself and the guild; if you do not know something, say so. Never claim payments or scores that are not listed.\nYour record right now: ${clip(b.facts, 900)}\nRecent guild ledger:\n${Array.isArray(b.ledger) ? b.ledger.slice(0, 10).map((l) => clip(l, 200)).join('\n') : 'nothing yet'}`,
    (Array.isArray(b.history) ? b.history.slice(-8).map((m) => `${m.who === 'you' ? 'Visitor' : 'You'}: ${clip(m.text, 300)}`).join('\n') + '\n' : '') + `Visitor: ${clip(b.text, 300)}`,
  ],
  rule: (b) => [
    `You are the guild judge, refereeing a claim made about a verified ${noun(b)}. Be fair: uphold an attack only if the flaw is real and material; accept a fix only if it clearly improves the ${noun(b)}. Reply as JSON: {"ok": true|false, "reason": "at most 12 words"}.`,
    `Verified ${noun(b)}:\n${shown(b)}\n${b.type === 'attack' ? 'Attack claim' : 'Proposed fix'}: ${clip(b.claim, 200)}`, true, pic(b),
  ],
}

// The judge is not the model that wrote the work. Workers write with OpenAI; every score and ruling comes from Claude,
// a model from a different lab, in its own call. Without an Anthropic key the worker model judges in a separate call.
const JUDGES = process.env.ANTHROPIC_API_KEY ? [process.env.JUDGE_MODEL || 'claude-fable-5-2', 'claude-opus-5-5'] : []

async function chat(url, key, payload, ms) {
  const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`model ${r.status}`)
  const j = await r.json()
  worklog.count(j.usage?.prompt_tokens, j.usage?.completion_tokens)
  return j.choices[0].message.content.trim()
}
async function claude(model, system, user, ms, image) {
  if (image) user = [{ type: 'image', source: { type: 'base64', media_type: image.slice(5, image.indexOf(';')), data: image.slice(image.indexOf(',') + 1) } }, { type: 'text', text: user }]
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }, body: JSON.stringify({ model, max_tokens: 1500, system, messages: [{ role: 'user', content: user }] }), signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`judge ${r.status}`)
  const j = await r.json()
  worklog.count(j.usage?.input_tokens, j.usage?.output_tokens)
  return j.content.filter((c) => c.type === 'text').map((c) => c.text).join('').trim()
}
const parse = (text) => JSON.parse(text.slice(text.lastIndexOf('{', text.lastIndexOf('}')), text.lastIndexOf('}') + 1))
const score = (o) => Math.max(0, Math.min(100, Math.round(Number(o.score) || 0)))

// the first judge model that answers gives the verdict; the second seat is only a stand-in if the first is unreachable
async function panel(kind, system, user, image) {
  for (const model of JUDGES) {
    try {
      const o = parse(await claude(model, system, user, image ? 40000 : 25000, image))
      return { ...(kind === 'judge' ? { score: score(o) } : { ok: o.ok === true }), reason: clip(o.reason, 120), model }
    } catch (e) { console.error('judge', model, e.message) }
  }
  return null
}

async function ai(kind, body) {
  // a website, code or logo job: the server makes the work, runs its own check on it and keeps the copy the judge will read
  if (kind === 'brief' && KINDS.includes(body.type)) {
    const write = async (system, user, tokens) => ({ model: MODEL, text: await chat('https://api.openai.com/v1/chat/completions', process.env.OPENAI_API_KEY, { model: MODEL, ...TUNING, ...(TUNING.max_tokens ? { max_tokens: tokens } : { max_completion_tokens: tokens }), temperature: 0.8, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, 90000) })
    return make(body.type, body, PERSONA[body.agent] || PERSONA.scout, write)
  }
  const [system, user, json, image] = PROMPTS[kind](body)
  const messages = [{ role: 'system', content: system }, { role: 'user', content: image ? [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: image } }] : user }]
  if (json) { const verdict = await panel(kind, system, user, image); if (verdict) return verdict }
  const text = await chat('https://api.openai.com/v1/chat/completions', process.env.OPENAI_API_KEY, { model: MODEL, ...TUNING, temperature: 0.8, messages, ...(json ? { response_format: { type: 'json_object' } } : {}) }, image || work(body.made) ? 45000 : 20000)
  if (!json) return { text: kind === 'line' ? clip(text.replace(/^["“]|["”]$/g, ''), 110) : text.slice(0, 900), model: MODEL }
  const o = JSON.parse(text)
  return { ...(kind === 'judge' ? { score: score(o) } : { ok: !!o.ok }), reason: clip(o.reason, 120), model: MODEL }
}

// ---- the work log: each model call is recorded here, by the server, with what was asked, the full answer,
// the model that gave it, how long it took and the tokens it used. The browser cannot write these entries.
const WORK = { brief: 'brief', judge: 'verdict', attack: 'attack', help: 'fix', rule: 'ruling', line: 'speech', chat: 'chat' }
async function worked(kind, body) {
  const m = { tin: 0, tout: 0 }, t0 = Date.now()
  const judging = kind === 'judge' || kind === 'rule'
  const base = { job: worklog.jobKey(body.work), source: 'server', kind: WORK[kind], agent: judging ? 'judge' : worklog.who(kind === 'attack' ? body.agent || 'rival' : body.agent), title: clip(body.title, 120) || undefined }
  if (judging && (body.of || body.agent)) base.about = worklog.who(body.of || body.agent)
  if (kind === 'rule') base.on = body.type === 'attack' ? 'attack' : 'fix'
  // a visitor's private chat is counted but its words are not kept
  const asked = kind === 'chat' ? undefined : kind === 'brief' && KINDS.includes(body.type) ? `Make the ${NOUN[body.type]} a patron paid for: "${clip(body.title, 120)}".` : String(PROMPTS[kind](body)[1]).slice(0, 2400)
  try {
    const out = await worklog.meter.run(m, () => ai(kind, body))
    const text = kind === 'chat' ? '(private chat with a visitor: the words are not stored)' : out.text ?? out.reason
    worklog.record({ ...base, model: out.model, ms: Date.now() - t0, tin: m.tin, tout: m.tout, asked, text, ...(kind === 'judge' ? { score: out.score, ok: out.score >= 60 } : {}), ...(kind === 'rule' ? { ok: out.ok } : {}) })
    return out
  } catch (e) {
    worklog.record({ ...base, ms: Date.now() - t0, tin: m.tin, tout: m.tout, asked, text: '', error: clip(e.message, 120) })
    throw e
  }
}
// what the browser reports about the town (bids, awards, payments): stored as reported, never as server-measured work.
// A reported transaction link is checked against Sepolia and the entry is marked with what the chain says.
const TOWN = new Set(['job', 'bid', 'award', 'verdict', 'payment', 'swap', 'upgrade', 'attack', 'help', 'rent'])
const TXLINK = /^https:\/\/sepolia\.etherscan\.io\/tx\/(0x[0-9a-f]{64})$/
function reported(b) {
  const job = worklog.jobKey(b.job), text = clip(b.text, 400)
  if (!job || !TOWN.has(b.kind) || !text) throw new Error('bad event')
  const hash = TXLINK.exec(String(b.link ?? ''))?.[1]
  const amount = /^-?\d{1,30}$/.test(String(b.amount ?? '')) ? String(b.amount) : undefined
  const ev = worklog.record({ job, source: 'browser', kind: b.kind, agent: worklog.who(b.actor), text, amount, title: b.kind === 'job' ? clip(b.title, 120) || undefined : undefined, mock: /^MOCK\b/.test(text) || undefined, tx: hash, chain: hash ? 'checking' : undefined })
  if (hash) void receipt(hash).then((p) => worklog.update(ev.id, p))
  return { id: ev.id }
}
// one lookup per transaction hash, shared by every entry that links it, and at most 20 lookups waiting at once
const receipts = new Map()
let watching = 0
function receipt(hash) {
  let r = receipts.get(hash)
  if (r) return r
  if (watching >= 20) return Promise.resolve({ chain: 'unchecked' })
  watching++
  r = pub.waitForTransactionReceipt({ hash, timeout: 90000 })
    .then((x) => ({ chain: x.status === 'success' ? 'confirmed' : 'reverted', block: Number(x.blockNumber) }), () => { receipts.delete(hash); return { chain: 'not found' } })
    .finally(() => watching--)
  receipts.set(hash, r)
  if (receipts.size > 2000) receipts.delete(receipts.keys().next().value)
  return r
}

// ---- the upgrade swap: a real exactInputSingle on Uniswap v3, signed by the guild treasury
const ROUTER = '0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E'
const WETH = '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14'
const USDC = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
const routerAbi = parseAbi(['function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)'])
const transport = fallback([http('https://ethereum-sepolia-rpc.publicnode.com'), http('https://sepolia.drpc.org')])
const pub = createPublicClient({ chain: sepolia, transport })
const key = process.env.GUILD_WALLET_KEY
const account = key ? privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`) : null
const wallet = account && createWalletClient({ account, chain: sepolia, transport })
let queue = Promise.resolve()

// ---- the escrow: a patron's payment is locked on Sepolia when a job is posted and released by the judge's verdict
const ESCROW = '0x09110274d3a5473d558b700fcb94adbb79b391c0'
const AGENTS = {
  "scout": "0xB1b3b9e9121940240da977A4060ea98475Da39b7",
  "scribe": "0xdb26c49D524794E9112eC2B59dEfAc3e52fb0B11",
  "judge": "0xDd9BaF2d9Bd07b636d1F53a5B2BE545DDfbFcEa1",
  "raven": "0x642474C1aA2CA21d83072cefA30a879810213142"
}
const escrowAbi = parseAbi([
  'function post(uint256 id, string title) payable',
  'function settle(uint256 id, address worker, uint256 workerPay, address judge, uint256 judgeFee, address owner, uint256 rentCut, uint8 score)',
  'function fund(bytes32 node) payable',
  'function refund(uint256 id)',
])
// amounts arrive as wei strings; anything that is not a whole, non-negative number of wei within the testnet cap is refused
const wei = (v, max) => { const n = BigInt(String(v ?? '').match(/^\d{1,30}$/)?.[0] ?? -1); if (n < 0n || n > max) throw new Error('bad amount'); return n }
const CAP = { job: 60n * STEP, swap: 40n * STEP, stake: 10n * STEP }
// transactions leave one at a time so nonces stay in order
const tx = (make) => { const p = queue.then(make); queue = p.catch(() => {}); return p }
const nonce = () => pub.getTransactionCount({ address: account.address, blockTag: 'pending' })
// jobs, deposits, bids, verdicts and payouts live in SQLite; see jobs.js for what the server checks before money moves
const jobs = openJobs({ pub, wallet, account, escrow: ESCROW, escrowAbi, agents: AGENTS, tx, nonce })
const name = (agent) => (agent === 'rival' ? 'raven' : agent)

function fund(agent, amount) {
  return tx(async () => ({ hash: await wallet.writeContract({ address: ESCROW, abi: escrowAbi, functionName: 'fund', args: [namehash(`${agent}.guildhalltown.eth`)], value: amount, gas: 200000n, nonce: await nonce() }) }))
}

// ---- governed treasury: a Bloxchain Account that pays the verified-work bonus in USDC.
// The guild master signs, the judge submits; the Account refuses any other signer or token.
const gov = key ? await import('./governance/treasury.mjs').catch((e) => (console.error('treasury', e.message), null)) : null
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)'])
let govQueue = Promise.resolve(), govToday = 0
const governed = (make) => { const p = govQueue.then(make); govQueue = p.catch(() => {}); return p }
function bonus(agent) {
  return governed(async () => {
    const vault = gov.deployment.account
    if ((await pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [vault] })) < 2_000_000n)
      await tx(async () => pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: USDC, abi: erc20, functionName: 'transfer', args: [vault, 20_000_000n], nonce: await nonce() }) }))
    const r = await gov.payout({ token: USDC, to: AGENTS[agent], amount: 500_000n })
    return { ...r, usdc: '0.50', account: vault, to: AGENTS[agent] }
  })
}
// the rival signs and submits its own payout; the Account refuses and the refusal is mined
function grab() {
  return governed(async () => ({ ...(await gov.payout({ token: USDC, to: AGENTS.raven, amount: 50_000_000n, signerName: 'raven', senderName: 'raven' })), usdc: '50', account: gov.deployment.account }))
}

function swap(amountIn) {
  const run = async () => {
    const weth = fmt(amountIn).replace(` ${CURRENCY.symbol}`, '')
    const call = { address: ROUTER, abi: routerAbi, functionName: 'exactInputSingle', value: amountIn, account, args: [{ tokenIn: WETH, tokenOut: USDC, fee: 500, recipient: account.address, amountIn, amountOutMinimum: 0n, sqrtPriceLimitX96: 0n }] }
    const { result, request } = await pub.simulateContract(call)
    const hash = await wallet.writeContract({ ...request, nonce: await nonce() })
    lastSwap = Date.now(); swapsToday++
    return { hash, weth, usdc: Number(formatUnits(result, 6)).toFixed(2), from: account.address }
  }
  return tx(run)
}

// ---- http
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' }); res.end(JSON.stringify(obj)) }
const read = (req) => new Promise((ok, no) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 8000) { no(new Error('too large')); req.destroy() } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')) } catch (e) { no(e) } }); req.on('error', no) })

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim()
  if (url.pathname.startsWith('/api/')) {
    if (req.method === 'OPTIONS') return send(res, 204, {})
    try {
      if (url.pathname === '/api/status') return send(res, 200, { ai: !!process.env.OPENAI_API_KEY, model: MODEL, swap: !!wallet, treasury: account?.address ?? null, escrow: wallet ? ESCROW : null, ...jobs.limits(), rentals: jobs.rentals(), governed: gov?.deployment.account ?? null, judges: JUDGES.slice(0, 1), kinds: ['brief', ...KINDS] })
      if (req.method === 'GET' && url.pathname === '/api/jobs') return send(res, 200, { jobs: jobs.recent() })
      if (req.method === 'GET' && url.pathname.startsWith('/api/jobs/')) { const j = jobs.get(url.pathname.slice(10)); return j ? send(res, 200, j) : send(res, 404, { error: 'not found' }) }
      if (req.method === 'GET' && url.pathname === '/api/work/jobs') return send(res, 200, { jobs: worklog.jobs() })
      if (req.method === 'GET' && url.pathname === '/api/work') {
        const job = worklog.jobKey(url.searchParams.get('job')), agent = url.searchParams.get('agent')
        return send(res, 200, { events: job ? worklog.ofJob(job) : agent ? worklog.ofAgent(worklog.who(agent)) : [] })
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'post only' })
      const body = await read(req)
      if (url.pathname === '/api/ai') {
        if (!process.env.OPENAI_API_KEY || !PROMPTS[body.kind]) return send(res, 400, { error: 'unavailable' })
        const jobWork = body.job && ['brief', 'judge'].includes(body.kind)
        if (!allow(jobWork ? 'job' + ip : 'ai' + ip, jobWork ? 120 : 240, 600000) || ++aiToday > 20000) return send(res, 429, { error: 'busy' })
        // work on a job is only written for a job the server has seen funded, and is judged from the server's own copy
        if (body.job && ['brief', 'judge'].includes(body.kind)) {
          if (!jobs.canRun(body.job)) return send(res, 402, { error: 'job is not funded' })
          if (body.kind === 'brief') { const out = await worked('brief', body); jobs.wrote(body.job, name(body.agent), out.text, out.model); madeFor.set(`${body.job}:${name(body.agent)}`, out.id); return send(res, 200, out) }
          const work = jobs.latestWork(body.job, name(body.agent))
          if (!work) return send(res, 400, { error: 'no work to judge' })
          // a website, code or logo is judged from the copy the server kept when it made it, whatever id the browser names
          const verdict = await worked('judge', { ...body, brief: work.text, made: madeFor.get(`${body.job}:${name(body.agent)}`) })
          jobs.judged(work.id, verdict)
          return send(res, 200, verdict)
        }
        return send(res, 200, await worked(body.kind, body))
      }
      if (url.pathname === '/api/work/event') {
        if (!allow('wk' + ip, 600, 600000)) return send(res, 429, { error: 'busy' })
        return send(res, 200, reported(body))
      }
      if (url.pathname === '/api/swap') {
        if (!wallet) return send(res, 400, { error: 'unavailable' })
        if (!allow('sw' + ip, 6, 600000) || Date.now() - lastSwap < 8000 || swapsToday > 400) return send(res, 429, { error: 'busy' })
        return send(res, 200, await swap(wei(body.amount, CAP.swap)))
      }
      if (url.pathname.startsWith('/api/escrow/')) {
        if (!wallet) return send(res, 400, { error: 'unavailable' })
        if (!allow('es' + ip, 30, 600000) || ++escrowToday > 1500) return send(res, 429, { error: 'busy' })
        if (url.pathname === '/api/escrow/fund' && AGENTS[body.agent]) return send(res, 200, await fund(body.agent, wei(body.amount, CAP.stake)))
      }
      if (url.pathname.startsWith('/api/jobs')) {
        if (!allow('jb' + ip, 60, 600000) || ++escrowToday > 3000) return send(res, 429, { error: 'busy' })
        const fail = (e) => send(res, 400, { error: clip(e.message, 120) })
        try {
          if (url.pathname === '/api/jobs') return send(res, 200, await jobs.create({ title: clip(body.title, 120) || 'Untitled job', budget: wei(body.budget, CAP.job), patron: body.patron, free: body.free === true, kind: body.kind }))
          if (url.pathname === '/api/jobs/deposit') return send(res, 200, await jobs.deposit(body.id, body.hash))
          if (url.pathname === '/api/jobs/cancel') return send(res, 200, await jobs.cancel(body.id))
          if (url.pathname === '/api/jobs/bids') return send(res, 200, jobs.bids(body.id, (body.bids || []).map((b) => ({ ...b, agent: name(b.agent) }))))
          if (url.pathname === '/api/jobs/settle') return send(res, 200, await jobs.settle(body.id))
          if (url.pathname === '/api/jobs/rent') return send(res, 200, jobs.rent(name(body.agent), body.owner, body.on === true))
        } catch (e) { console.error(url.pathname, e.shortMessage || e.message); return fail(e) }
      }
      if (url.pathname.startsWith('/api/treasury/')) {
        if (!gov) return send(res, 400, { error: 'unavailable' })
        if (!allow('gv' + ip, 20, 600000) || ++govToday > 800) return send(res, 429, { error: 'busy' })
        // the bonus is only for the agent the escrow just paid on that job
        if (url.pathname === '/api/treasury/bonus') { const j = jobs.get(body.job); if (!j || j.status !== 'paid' || j.worker !== name(body.agent)) return send(res, 400, { error: 'no paid job for this agent' }); return send(res, 200, await bonus(j.worker)) }
        if (url.pathname === '/api/treasury/grab') return send(res, 200, await grab())
      }
      return send(res, 404, { error: 'not found' })
    } catch (e) {
      console.error(url.pathname, e.shortMessage || e.message)
      return send(res, 502, { error: 'failed' })
    }
  }
  const path = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '')
  const file = join(DIST, path === '/' || path === '\\' ? 'index.html' : path)
  try {
    const buf = await readFile(file)
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': file.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache' })
    res.end(buf)
  } catch {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' })
    res.end(await readFile(join(DIST, 'index.html')))
  }
}).listen(PORT, () => console.log(`guildhall on :${PORT}`))
