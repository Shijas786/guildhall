// every amount sent to or returned by the server is a wei string
// The guild's server holds the model key and the treasury key. When it cannot be reached the town falls back to its script.
const BASE = (import.meta.env.VITE_API as string | undefined) ?? ''

async function post<T>(path: string, body: unknown, ms: number): Promise<T | null> {
  try {
    const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(path === '/api/ai' ? { ...(body as object), job } : body), signal: AbortSignal.timeout(ms) })
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  }
}

// the job the town is running: every model call carries it so the server can file the call under that job
let job = ''
export const newJob = () => (job = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
export const currentJob = () => job

export interface Status { ai: boolean; model: string; swap: boolean; treasury: string | null; escrow: string | null; governed?: string | null; judges?: string[] }
export const status = (): Promise<Status | null> =>
  fetch(BASE + '/api/status', { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)

type Text = { text: string; model: string }
export const writeBrief = (agent: string, title: string, feedback?: string) => post<Text>('/api/ai', { kind: 'brief', agent, title, feedback }, 22000)
export const judgeBrief = (title: string, brief: string, of: string) => post<{ score: number; reason: string; model: string }>('/api/ai', { kind: 'judge', title, brief, of }, 22000)
export const findFlaw = (agent: string, title: string, brief: string) => post<Text>('/api/ai', { kind: 'attack', agent, title, brief }, 22000)
export const offerFix = (agent: string, title: string, brief: string) => post<Text>('/api/ai', { kind: 'help', agent, title, brief }, 22000)
export const rule = (type: 'attack' | 'help', brief: string, claim: string, of: string) => post<{ ok: boolean; reason: string; model: string }>('/api/ai', { kind: 'rule', type, brief, claim, of }, 22000)

// what an agent says out loud about what just happened to it, and what it answers when a visitor talks to it
export const speak = (agent: string, event: string, title: string, heard: string[]) => post<Text>('/api/ai', { kind: 'line', agent, event, title, heard }, 4500)
export const talk = (agent: string, text: string, facts: string, ledger: string[], history: { who: string; text: string }[]) =>
  post<Text>('/api/ai', { kind: 'chat', agent, text, facts, ledger, history }, 22000)

export interface SwapTx { hash: string; weth: string; usdc: string; from: string }
export const swapTx = (amount: string) => post<SwapTx>('/api/swap', { amount }, 25000)

export const lockJob = (title: string, budget: string) => post<{ id: string; hash: string; escrow: string }>('/api/escrow/lock', { title, budget }, 25000)
export const settleJob = (id: string, worker: string, workerPay: string, judgeFee: string, rentCut: string, score: number) =>
  post<{ hash: string; worker: string; judge: string }>('/api/escrow/settle', { id, worker, workerPay, judgeFee, rentCut, score }, 45000)
export const fundAgent = (agent: string, amount: string) => post<{ hash: string }>('/api/escrow/fund', { agent, amount }, 25000)

// the guild treasury is a Bloxchain governed Account: the guild master signs a payout, the judge submits it, and the Account refuses anything else
export interface Governed { ok: boolean; refusal: string | null; hash: string | null; usdc: string; account: string }
export const treasuryBonus = (agent: string) => post<Governed>('/api/treasury/bonus', { agent }, 90000)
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
