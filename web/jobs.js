// Jobs, their money and their history. The browser asks; this file decides.
// A paid job only becomes "funded" after the deposit's receipt has been read from Sepolia, and the payout split
// is computed here from the bids and the judge's score that the server itself recorded.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { decodeEventLog, getAddress, isAddress, parseAbi } from 'viem'
import { CURRENCY, STEP } from './currency.js'

const held = parseAbi(['function jobs(uint256) view returns (address patron, uint96 amount, bool settled)'])
export const CHAINS = [CURRENCY.chainId] // the allowlist: Sepolia only
export const LIMITS = {
  min: BigInt(process.env.MIN_BOUNTY_WEI || 20n * STEP),
  max: BigInt(process.env.MAX_BOUNTY_WEI || 60n * STEP),
  judgeFee: BigInt(process.env.JUDGE_FEE_WEI || 2n * STEP),
  rentShare: 20n, // percent of the worker's pay that goes to the wallet that listed the agent for rent
  pass: 60,
}
const events = parseAbi([
  'event JobLocked(uint256 indexed id, address indexed patron, uint256 amount, string title)',
])
const WORKERS = ['scout', 'scribe', 'raven']

// additive migrations only: each entry runs once, in order, and none ever drops or rewrites a table
const MIGRATIONS = [
  `CREATE TABLE jobs (id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'brief', patron TEXT NOT NULL, budget TEXT NOT NULL, free INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL, deposit_tx TEXT, settle_tx TEXT, refund_tx TEXT, worker TEXT, worker_pay TEXT, judge_fee TEXT, rent_cut TEXT, rent_owner TEXT, margin TEXT, score INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
   CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL);
   CREATE INDEX events_job ON events (job_id, id);
   CREATE TABLE bids (job_id TEXT NOT NULL, agent TEXT NOT NULL, price TEXT NOT NULL, eta INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (job_id, agent));
   CREATE TABLE works (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, agent TEXT NOT NULL, text TEXT NOT NULL, score INTEGER, passed INTEGER, reason TEXT, model TEXT, at INTEGER NOT NULL);
   CREATE INDEX works_job ON works (job_id, id);
   CREATE TABLE rentals (agent TEXT PRIMARY KEY, owner TEXT NOT NULL, at INTEGER NOT NULL);`,
]

export function openJobs({ pub, wallet, account, escrow, escrowAbi, agents, tx, nonce }) {
  const file = process.env.DB_PATH || './data/guildhall.db'
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS migrations (n INTEGER PRIMARY KEY, at INTEGER NOT NULL)')
  const done = db.prepare('SELECT COALESCE(MAX(n), 0) AS n FROM migrations').get().n
  MIGRATIONS.slice(done).forEach((sql, i) => { db.exec(sql); db.prepare('INSERT INTO migrations (n, at) VALUES (?, ?)').run(done + i + 1, Date.now()) })

  const now = () => Date.now()
  const get = (id) => db.prepare('SELECT * FROM jobs WHERE id = ?').get(String(id))
  const emit = (id, type, data = {}) => db.prepare('INSERT INTO events (job_id, type, data, at) VALUES (?, ?, ?, ?)').run(String(id), type, JSON.stringify(data), now())
  const set = (id, fields) => {
    const keys = Object.keys(fields)
    db.prepare(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => fields[k]), now(), String(id))
  }
  const need = (id, ...status) => { const j = get(id); if (!j || !status.includes(j.status)) throw new Error(`job is ${j?.status ?? 'unknown'}`); return j }
  const view = (j) => j && {
    ...j, free: !!j.free,
    events: db.prepare('SELECT type, data, at FROM events WHERE job_id = ? ORDER BY id').all(j.id).map((e) => ({ ...e, data: JSON.parse(e.data) })),
    bids: db.prepare('SELECT agent, price, eta FROM bids WHERE job_id = ?').all(j.id),
    works: db.prepare('SELECT agent, text, score, passed, reason, model, at FROM works WHERE job_id = ? ORDER BY id').all(j.id),
  }
  const newId = () => String(BigInt(now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)))
  const confirmed = async (hash) => {
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 60000 })
    if (receipt.status !== 'success') throw new Error('transaction reverted')
    return receipt
  }

  // Send a transaction and wait for it, riding out a flaky RPC. It is sent once; if the node drops the answer we look at the
  // escrow itself before trying again, so a job is never paid or refunded twice.
  const sent = async (id, make) => {
    let hash, last
    for (let i = 0; i < 4; i++) {
      try {
        if (!hash) {
          if (i > 0 && (await pub.readContract({ address: escrow, abi: held, functionName: 'jobs', args: [BigInt(id)] }))[2]) throw new Error('the escrow already closed this job')
          hash = await tx(make)
        }
        await confirmed(hash)
        return hash
      } catch (e) { last = e; if (/reverted|already closed/.test(e.message)) break; await new Promise((r) => setTimeout(r, 2500)) }
    }
    throw last
  }

  return {
    limits: () => ({ chainId: CURRENCY.chainId, chains: CHAINS, escrow, minBounty: String(LIMITS.min), maxBounty: String(LIMITS.max), judgeFee: String(LIMITS.judgeFee) }),
    get: (id) => view(get(id)),
    recent: () => db.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT 20').all().map((j) => ({ ...j, free: !!j.free })),

    // step 1: the form. A paid job waits for the visitor's own deposit; a free job is locked from the guild's pool and says so.
    async create({ title, budget, patron, free, kind }) {
      if (budget < LIMITS.min || budget > LIMITS.max) throw new Error('bounty outside the limits')
      const id = newId()
      const row = { id, title, kind: /^[a-z]{1,20}$/.test(kind || '') ? kind : 'brief', budget: String(budget), at: now() }
      const insert = (who, isFree, status) => db.prepare('INSERT INTO jobs (id, title, kind, patron, budget, free, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, title, row.kind, who, row.budget, isFree, status, row.at, row.at)
      if (!free) {
        if (!isAddress(patron || '')) throw new Error('connect a wallet')
        insert(getAddress(patron), 0, 'awaiting_funding')
        emit(id, 'job_awaiting_funding', { patron: getAddress(patron), budget: row.budget })
        return { id, status: 'awaiting_funding', escrow, chainId: CURRENCY.chainId, budget: row.budget }
      }
      if (!wallet) throw new Error('no guild pool')
      const hash = await tx(async () => wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'post', args: [BigInt(id), title], value: budget, gas: 300000n, nonce: await nonce() }))
      insert(account.address, 1, 'funded')
      set(id, { deposit_tx: hash })
      emit(id, 'job_funded', { free: true, pool: account.address, tx: hash, budget: row.budget })
      emit(id, 'payout_held', { amount: row.budget })
      return { id, status: 'funded', free: true, hash, escrow, budget: row.budget }
    },

    // step 2: the visitor says "I paid". Nothing they say is believed: the receipt is read from Sepolia and every field is checked.
    async deposit(id, hash) {
      const job = need(id, 'awaiting_funding')
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) throw new Error('bad hash')
      if (!CHAINS.includes(await pub.getChainId())) throw new Error('wrong chain')
      const receipt = await confirmed(hash)
      const sent = await pub.getTransaction({ hash })
      const fail = (why) => { emit(id, 'deposit_rejected', { tx: hash, why }); throw new Error(`deposit refused: ${why}`) }
      if (sent.chainId !== undefined && !CHAINS.includes(sent.chainId)) fail('wrong chain')
      if (receipt.to?.toLowerCase() !== escrow.toLowerCase()) fail('not sent to the escrow')
      if (receipt.from.toLowerCase() !== job.patron.toLowerCase()) fail('sender is not the patron')
      const log = receipt.logs.filter((l) => l.address.toLowerCase() === escrow.toLowerCase()).map((l) => { try { return decodeEventLog({ abi: events, data: l.data, topics: l.topics }) } catch { return null } }).find((l) => l?.eventName === 'JobLocked')
      if (!log) fail('no lock in this transaction')
      if (String(log.args.id) !== job.id) fail('lock is for another job')
      if (log.args.patron.toLowerCase() !== job.patron.toLowerCase()) fail('locked by another wallet')
      if (String(log.args.amount) !== job.budget || String(sent.value) !== job.budget) fail('amount does not match the bounty')
      emit(id, 'deposit_detected', { tx: hash, from: receipt.from, amount: job.budget, block: String(receipt.blockNumber) })
      set(id, { status: 'funded', deposit_tx: hash })
      emit(id, 'job_funded', { tx: hash, budget: job.budget })
      emit(id, 'payout_held', { amount: job.budget })
      return { id, status: 'funded', hash }
    },

    // cancel before work starts: the escrow sends the whole bounty back to the wallet that locked it
    async cancel(id) {
      const job = need(id, 'awaiting_funding', 'funded')
      if (job.status === 'awaiting_funding') {
        // a deposit the server refused (wrong amount, wrong sender) may still sit in the escrow under this id: send it back
        const [holder, , settled] = await pub.readContract({ address: escrow, abi: held, functionName: 'jobs', args: [BigInt(id)] })
        if (/^0x0{40}$/.test(holder) || settled) { set(id, { status: 'cancelled' }); emit(id, 'job_cancelled'); return { id, status: 'cancelled' } }
        job.patron = holder
      }
      set(id, { status: 'refunding' })
      try {
        const hash = await sent(id, async () => wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'refund', args: [BigInt(id)], gas: 200000n, nonce: await nonce() }))
        set(id, { status: 'refunded', refund_tx: hash })
        emit(id, 'job_refunded', { tx: hash, to: job.patron, amount: job.budget })
        return { id, status: 'refunded', hash, to: job.patron }
      } catch (e) { set(id, { status: 'funded' }); throw e }
    },

    // the auction closes: bids are written down before any work exists, and cannot change afterwards
    bids(id, list) {
      const job = need(id, 'funded')
      const seen = new Set()
      const rows = (Array.isArray(list) ? list : []).filter((b) => WORKERS.includes(b.agent) && !seen.has(b.agent) && seen.add(b.agent)).map((b) => ({ agent: b.agent, price: BigInt(String(b.price).match(/^\d{1,30}$/)?.[0] ?? -1), eta: Math.max(0, Math.min(60, Number(b.eta) || 0)) }))
      if (!rows.length || rows.some((b) => b.price <= 0n || b.price + LIMITS.judgeFee > BigInt(job.budget))) throw new Error('bad bids')
      for (const b of rows) db.prepare('INSERT INTO bids (job_id, agent, price, eta, at) VALUES (?, ?, ?, ?, ?)').run(job.id, b.agent, String(b.price), b.eta, now())
      set(id, { status: 'working' })
      emit(id, 'bids_closed', { bids: rows.map((b) => ({ agent: b.agent, price: String(b.price) })) })
      return { id, status: 'working' }
    },

    // the server keeps the work it wrote and the score its judge gave, so neither can be swapped in by the browser
    canRun: (id) => ['funded', 'working'].includes(get(id)?.status),
    wrote(id, agent, text, model) { if (get(id)?.status === 'working' && WORKERS.includes(agent)) { db.prepare('INSERT INTO works (job_id, agent, text, model, at) VALUES (?, ?, ?, ?, ?)').run(String(id), agent, text, model, now()); emit(id, 'work_submitted', { agent, model }) } },
    latestWork: (id, agent) => db.prepare('SELECT * FROM works WHERE job_id = ? AND agent = ? ORDER BY id DESC LIMIT 1').get(String(id), agent),
    judged(workId, verdict) {
      const w = db.prepare('SELECT * FROM works WHERE id = ?').get(workId)
      if (!w || w.score !== null) return
      db.prepare('UPDATE works SET score = ?, passed = ?, reason = ?, model = ? WHERE id = ?').run(verdict.score, verdict.score >= LIMITS.pass ? 1 : 0, verdict.reason, verdict.model, workId)
      emit(w.job_id, 'verdict', { agent: w.agent, score: verdict.score, passed: verdict.score >= LIMITS.pass, model: verdict.model })
    },

    rent(agent, owner, on) {
      if (!WORKERS.includes(agent) || !isAddress(owner || '')) throw new Error('bad rental')
      if (on) db.prepare('INSERT INTO rentals (agent, owner, at) VALUES (?, ?, ?) ON CONFLICT(agent) DO UPDATE SET owner = excluded.owner, at = excluded.at').run(agent, getAddress(owner), now())
      else db.prepare('DELETE FROM rentals WHERE agent = ?').run(agent)
      return { agent, owner: on ? getAddress(owner) : null }
    },
    rentals: () => db.prepare('SELECT agent, owner FROM rentals').all(),

    // the verdict releases the escrow. Who is paid and how much comes from this database, not from the request.
    async settle(id) {
      const job = need(id, 'working')
      const work = db.prepare('SELECT * FROM works WHERE job_id = ? AND passed = 1 ORDER BY id DESC LIMIT 1').get(job.id)
      const bid = work && db.prepare('SELECT * FROM bids WHERE job_id = ? AND agent = ?').get(job.id, work.agent)
      if (!bid) throw new Error('no verified work to pay for')
      const budget = BigInt(job.budget), pay = BigInt(bid.price), fee = LIMITS.judgeFee
      const owner = db.prepare('SELECT owner FROM rentals WHERE agent = ?').get(work.agent)?.owner
      // rounded to the market's 0.0001 ETH step, the same way the town shows it
      let rent = owner ? (((pay * LIMITS.rentShare) / 100n + STEP / 2n) / STEP) * STEP : 0n
      if (rent > budget - pay - fee) rent = budget - pay - fee
      set(id, { status: 'settling' })
      try {
        const hash = await sent(id, async () => wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'settle', args: [BigInt(id), agents[work.agent], pay, agents.judge, fee, owner || account.address, rent, work.score], gas: 400000n, nonce: await nonce() }))
        const margin = budget - pay - fee - rent
        set(id, { status: 'paid', settle_tx: hash, worker: work.agent, worker_pay: String(pay), judge_fee: String(fee), rent_cut: String(rent), rent_owner: owner || null, margin: String(margin), score: work.score })
        emit(id, 'payout_released', { tx: hash, worker: work.agent, to: agents[work.agent], workerPay: String(pay), judge: agents.judge, judgeFee: String(fee), owner: owner || null, rentCut: String(rent), margin: String(margin), score: work.score })
        return { hash, agent: work.agent, worker: agents[work.agent], judge: agents.judge, workerPay: String(pay), judgeFee: String(fee), rentCut: String(rent), owner: owner || null, score: work.score }
      } catch (e) { set(id, { status: 'working' }); throw e }
    },
  }
}
