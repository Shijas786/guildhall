// every amount sent to or returned by the server is a wei string
// The guild's server holds the model key and the treasury key. When it cannot be reached the town falls back to its script.
const BASE = (import.meta.env.VITE_API as string | undefined) ?? ''

async function post<T>(path: string, body: unknown, ms: number): Promise<T | null> {
  try {
    const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  }
}

export interface Status { ai: boolean; model: string; swap: boolean; treasury: string | null; escrow: string | null; governed?: string | null; judges?: string[]; kinds?: JobType[] }
export const status = (): Promise<Status | null> =>
  fetch(BASE + '/api/status', { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)

type Text = { text: string; model: string }
// the kinds of job the town takes. Anything but a brief is made, checked and kept by the server, which hands back its id
export type JobType = 'brief' | 'website' | 'code' | 'logo'
export interface Made extends Text { id?: string; type?: JobType; lang?: string; output?: string; ok?: boolean; name?: string; abi?: unknown[]; bytecode?: `0x${string}`; image?: string }
// for a kept piece of work only its id travels back; a brief is short enough to send as text
const ref = (brief: string, work?: string) => (work ? { work } : { brief })
export const writeBrief = (agent: string, title: string, feedback?: string, type: JobType = 'brief') => post<Made>('/api/ai', { kind: 'brief', agent, title, feedback, type }, type === 'brief' ? 22000 : 110000)
export const judgeBrief = (title: string, brief: string, work?: string) => post<{ score: number; reason: string; model: string }>('/api/ai', { kind: 'judge', title, ...ref(brief, work) }, work ? 95000 : 55000)
export const findFlaw = (title: string, brief: string, work?: string) => post<Text>('/api/ai', { kind: 'attack', title, ...ref(brief, work) }, work ? 50000 : 22000)
export const offerFix = (agent: string, title: string, brief: string, work?: string) => post<Text>('/api/ai', { kind: 'help', agent, title, ...ref(brief, work) }, work ? 50000 : 22000)
export const rule = (type: 'attack' | 'help', brief: string, claim: string, work?: string) => post<{ ok: boolean; reason: string; model: string }>('/api/ai', { kind: 'rule', type, claim, ...ref(brief, work) }, work ? 95000 : 55000)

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
