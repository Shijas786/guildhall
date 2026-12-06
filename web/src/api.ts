// every amount sent to or returned by the server is a wei string
// The guild's server holds the model key and the treasury key. When it cannot be reached the town falls back to its script.
const BASE = (import.meta.env.VITE_API as string | undefined) ?? ''

async function post<T>(path: string, body: unknown, ms: number): Promise<T | null> {
  try {
    const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(path === '/api/ai' ? { ...(body as object), work: job } : body), signal: AbortSignal.timeout(ms) })
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  }
}

// the work-log key of the job the town is running: every model call carries it as `work` so the server can file the call under it
let job = ''
export const newJob = () => (job = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
export const currentJob = () => job

export interface Status { ai: boolean; model: string; swap: boolean; treasury: string | null; escrow: string | null; governed?: string | null; judges?: string[]; minBounty?: string; maxBounty?: string; judgeFee?: string; rentals?: { agent: string; owner: string }[]; kinds?: JobType[] }
export const status = (): Promise<Status | null> =>
  fetch(BASE + '/api/status', { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)

type Text = { text: string; model: string }
// the kinds of job the town takes. Anything but a brief is made, checked and kept by the server, which hands back its id
export type JobType = 'brief' | 'website' | 'code' | 'logo'
export interface Made extends Text { id?: string; type?: JobType; lang?: string; output?: string; ok?: boolean; name?: string; abi?: unknown[]; bytecode?: `0x${string}`; image?: string }
// for a kept piece of work only its id travels back; a brief is short enough to send as text
const ref = (brief: string, made?: string) => (made ? { made } : { brief })
export const writeBrief = (agent: string, title: string, feedback?: string, job?: string, type: JobType = 'brief') => post<Made>('/api/ai', { kind: 'brief', agent, title, feedback, job, type }, type === 'brief' ? 22000 : 110000)
export const judgeBrief = (title: string, brief: string, job?: string, agent?: string, made?: string) => post<{ score: number; reason: string; model: string }>('/api/ai', { kind: 'judge', title, ...ref(brief, made), job, agent }, made ? 95000 : 55000)
export const findFlaw = (agent: string, title: string, brief: string, made?: string) => post<Text>('/api/ai', { kind: 'attack', agent, title, ...ref(brief, made) }, made ? 50000 : 22000)
export const offerFix = (agent: string, title: string, brief: string, made?: string) => post<Text>('/api/ai', { kind: 'help', agent, title, ...ref(brief, made) }, made ? 50000 : 22000)
export const rule = (type: 'attack' | 'help', brief: string, claim: string, of: string, made?: string) => post<{ ok: boolean; reason: string; model: string }>('/api/ai', { kind: 'rule', type, claim, of, ...ref(brief, made) }, made ? 95000 : 55000)

// what an agent says out loud about what just happened to it, and what it answers when a visitor talks to it
export const speak = (agent: string, event: string, title: string, heard: string[]) => post<Text>('/api/ai', { kind: 'line', agent, event, title, heard }, 4500)
export const talk = (agent: string, text: string, facts: string, ledger: string[], history: { who: string; text: string }[]) =>
  post<Text>('/api/ai', { kind: 'chat', agent, text, facts, ledger, history }, 22000)

export interface SwapTx { hash: string; weth: string; usdc: string; from: string }
export const swapTx = (amount: string) => post<SwapTx>('/api/swap', { amount }, 25000)

// A job's money. The server creates the job, checks the deposit on Sepolia itself, records the bids and the judge's score,
// and works out the payout from its own records: the browser only names the job.
export interface JobTicket { id: string; status: string; escrow: string; budget: string; free?: boolean; hash?: string }
export const createJob = (title: string, budget: string, patron: string | null, free: boolean, kind: JobType = 'brief') => post<JobTicket>('/api/jobs', { title, budget, patron, free, kind }, 30000)
export const confirmDeposit = (id: string, hash: string) => post<{ id: string; status: string; hash: string }>('/api/jobs/deposit', { id, hash }, 70000)
export const cancelJob = (id: string) => post<{ id: string; status: string; hash?: string; to?: string }>('/api/jobs/cancel', { id }, 70000)
export const closeBids = (id: string, bids: { agent: string; price: string; eta: number }[]) => post<{ id: string; status: string }>('/api/jobs/bids', { id, bids }, 10000)
export interface Payout { hash: string; agent: string; worker: string; judge: string; workerPay: string; judgeFee: string; rentCut: string; owner: string | null; score: number }
export const settleJob = (id: string) => post<Payout>('/api/jobs/settle', { id }, 70000)
export const listForRent = (agent: string, owner: string, on: boolean) => post<{ agent: string; owner: string | null }>('/api/jobs/rent', { agent, owner, on }, 10000)
export interface JobRow { id: string; title: string; patron: string; budget: string; free: boolean; status: string; deposit_tx: string | null; settle_tx: string | null; refund_tx: string | null; worker: string | null; worker_pay: string | null; judge_fee: string | null; rent_cut: string | null; rent_owner: string | null; margin: string | null; score: number | null; created_at: number }
export const recentJobs = (): Promise<JobRow[]> => fetch(BASE + '/api/jobs', { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : { jobs: [] })).then((r) => r.jobs).catch(() => [])
export const fundAgent = (agent: string, amount: string) => post<{ hash: string }>('/api/escrow/fund', { agent, amount }, 25000)

// the guild treasury is a Bloxchain governed Account: the guild master signs a payout, the judge submits it, and the Account refuses anything else
export interface Governed { ok: boolean; refusal: string | null; hash: string | null; usdc: string; account: string }
export const treasuryBonus = (agent: string, job: string) => post<Governed>('/api/treasury/bonus', { agent, job }, 90000)
export const treasuryGrab = () => post<Governed>('/api/treasury/grab', {}, 90000)

// ---- the work log, kept by the server: what every agent did in a job, with time, model, duration and full text
export interface WorkEvent {
  id: number; t: number; job: string; source: 'server' | 'browser'; kind: string; agent: string; about?: string; on?: string; title?: string
  model?: string; ms?: number; tin?: number; tout?: number; asked?: string; text: string; score?: number; ok?: boolean; error?: string
  amount?: string; mock?: boolean; tx?: string; chain?: string; block?: number
}
export interface WorkJob { job: string; title: string; t0: number; t1: number; events: number; calls: number }
const get = <T>(path: string): Promise<T | null> => fetch(BASE + path, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
export const workJobs = () => get<{ jobs: WorkJob[] }>('/api/work/jobs').then((r) => r?.jobs ?? null)
export const workOf = (q: { job: string } | { agent: string }) => get<{ events: WorkEvent[] }>(`/api/work?${new URLSearchParams(q)}`).then((r) => r?.events ?? null)
export const reportEvent = (e: { job: string; kind: string; actor: string; text: string; amount?: string; link?: string; title?: string }) => void post('/api/work/event', e, 8000)
