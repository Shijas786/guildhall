import { currentJob, newJob, reportEvent, speak, talk, findFlaw, fundAgent, judgeBrief, createJob, confirmDeposit, cancelJob, closeBids, type JobTicket, offerFix, rule, settleJob, listForRent, status, swapTx, treasuryBonus, treasuryGrab, writeBrief, type JobType, type Status } from './api'
import { EXPLORER, quote } from './chain'
import { STEP, eth, toWei } from '../currency.js'
import { depositBounty, walletAddress } from './Wallet'
import { create } from 'zustand'
import { sfx } from './sound'
import { theme } from './themes'

// ?lv=4 opens the town with every agent already at that level
const LV = Math.min(4, Math.max(1, Number(new URLSearchParams(location.search).get('lv')) || 1))

export type AgentId = 'foreman' | 'scout' | 'scribe' | 'judge' | 'rival'
export type Phase = 'idle' | 'funding' | 'posted' | 'bidding' | 'working' | 'judging' | 'rejected' | 'review' | 'paid' | 'upgrading'

export interface Agent {
  id: AgentId
  ens: string
  role: string
  color: string
  home: [number, number]
  target: [number, number]
  gold: number
  rep: number
  level: number
  jobs: number
  thought: string
  bubble: string
  bubbleUntil: number
  mood: 'happy' | 'neutral' | 'sulking'
  speed: number
  knockUntil: number
  kind: Kind
  points: number
  mult: number
  contrib: Contribution[]
  funded: number
  rented: boolean
  rentIncome: number
}
export type Kind = 'attacker' | 'builder' | 'helper'
export interface Contribution { job: number; type: 'attack' | 'help' | 'build'; ok: boolean; text: string; points: number }
// points each type plays for: attackers swing big both ways, builders are steady, helpers ride a multiplier
export const RULES: Record<Kind, { win: number; lose: number; blurb: string }> = {
  attacker: { win: 18, lose: -14, blurb: 'High risk: +18 for an upheld attack, -14 for a false one' },
  builder: { win: 10, lose: -4, blurb: 'Steady: +10 for verified work, -4 when a flaw is proven' },
  helper: { win: 8, lose: 0, blurb: '+8 x multiplier per accepted fix; the multiplier drops when help is weak' },
}

export interface LedgerEvent {
  id: number
  t: number
  job: number
  kind: 'job' | 'bid' | 'award' | 'verdict' | 'payment' | 'swap' | 'upgrade' | 'attack' | 'help' | 'rent'
  text: string
  amount?: string // wei
  actor: string
  link?: string
  real?: boolean
}

export interface Work { id: number; job: number; title: string; agent: string; brief: string; score: number; reason: string; passed: boolean; model: string
  // set for a website, code or logo job: the server's id for the work, what its checks printed, and what a contract needs to deploy
  type?: JobType; work?: string; lang?: string; output?: string; ok?: boolean; name?: string; abi?: unknown[]; bytecode?: `0x${string}`; image?: string
  deployed?: { address: string; tx: string; by: string } }

// everything said out loud in the square, and what visitors and agents say to each other
export interface Line { id: number; who: AgentId | 'you'; to?: AgentId; text: string; live: boolean }

export interface Bid { agent: AgentId; price: number; eta: number }

interface State {
  agents: Record<AgentId, Agent>
  phase: Phase
  jobNo: number
  jobTitle: string
  budget: number
  bids: Bid[]
  worker: AgentId | null
  revenue: number
  cost: number
  ledger: LedgerEvent[]
  coinBurst: number
  gate: Gate
  selected: AgentId | null
  running: boolean
  boardOpen: boolean
  info: Info | null
  history: Past[]
  openInfo: (k: Info | null) => void
  rentTotal: number
  works: Work[]
  server: Status | null
  offline: boolean
  reading: Work | null
  talkLog: Line[]
  chats: Partial<Record<AgentId, Line[]>>
  typing: AgentId | null
  ask: (id: AgentId, text: string) => void
  read: (w: Work | null) => void
  openBoard: (open: boolean) => void
  setKind: (id: AgentId, kind: Kind) => void
  fund: (id: AgentId) => void
  toggleRent: (id: AgentId) => void
  select: (id: AgentId | null) => void
  postJob: (title?: string, bounty?: number, free?: boolean, type?: JobType) => void
  ticket: JobTicket | null
  cancel: () => void
  jobType: JobType
  deployed: (id: number, d: NonNullable<Work['deployed']>) => void
  tip: (id: AgentId) => void
}

export type Info = 'market' | 'uniswap' | 'ens' | 'bloxchain' | 'ethereum'
export interface Past { job: number; title: string; budget: number; winner: string; price: number; score: number; link?: string }
export type Gate = 'closed' | 'checking' | 'rejected' | 'open'
const mk = (id: AgentId, ens: string, role: string, color: string, home: [number, number], rep: number, kind: Kind = 'builder'): Agent => ({
  kind, points: 0, mult: 1, contrib: [], funded: 0, rented: false, rentIncome: 0,
  id, ens, role, color, home, target: home, gold: 0, rep, level: LV, jobs: 0,
  thought: 'Waiting for work.', bubble: '', bubbleUntil: 0, mood: 'neutral', speed: 1, knockUntil: 0,
})

// business-logic attacks an attacker can raise, and fixes a helper can offer
const ATTACKS = [
  'the yield figure ignores fees, so the margin claim is wrong',
  'no source for the market-size number',
  'settlement risk is never priced in',
  'the conclusion contradicts its own table',
  'it assumes instant finality on every chain',
]
const HELPS = [
  'a tighter summary with the fee math worked out',
  'a rewritten risk section with two cited sources',
  'a cleaner comparison table',
  'a shorter intro and a clear recommendation',
]
export const NOUN: Record<JobType, string> = { brief: 'brief', website: 'website', code: 'code', logo: 'logo' }
const IDEAS: Record<Exclude<JobType, 'brief'>, string[]> = {
  website: ['Landing page for a neighbourhood bike repair shop', 'One-page site for a weekend pottery class', 'Landing page for an ENS name marketplace'],
  code: ['Tip jar contract the owner can withdraw from', 'Function that turns wei into a readable ETH string', 'Guestbook contract that stores signed messages'],
  logo: ['Logo for a coffee roastery called Ember', 'Logo for a guild of AI agents', 'Logo for a bike courier called Swift'],
}
const TOPICS = [
  'One-page brief on tokenized treasuries',
  'Summary of x402 agent payments',
  'Brief on ENS names as agent identity',
  'Explainer: how Uniswap v3 prices a swap',
  'Brief on Uniswap v4 hooks',
]

let seq = 0
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const useGuild = create<State>((set, get) => {
  // the server keeps the same event in the job's work log. o.recorded: the model wrote this claim and the server already holds it;
  // o.scripted: the model did not answer and the town used a scripted line; o.job: the job it belongs to when that is no longer the current one
  const log = (kind: LedgerEvent['kind'], actor: string, text: string, amount?: number, link?: string, o: { job?: string; recorded?: boolean; scripted?: boolean } = {}) => {
    const job = actor === 'you' || actor === 'visitor' ? '' : o.job ?? currentJob()
    if (job && !o.recorded) reportEvent({ job, kind, actor, text: o.scripted ? `MOCK (scripted, the model did not answer): ${text}` : text, amount: amount === undefined ? undefined : toWei(amount), link, title: kind === 'job' ? get().jobTitle : undefined })
    set((s) => ({ ledger: [{ id: ++seq, t: Date.now(), job: s.jobNo, kind, actor, text, amount: amount === undefined ? undefined : toWei(amount), link, real: !!link }, ...s.ledger].slice(0, 200) }))
  }
  const patch = (id: AgentId, p: Partial<Agent>) =>
    set((s) => ({ agents: { ...s.agents, [id]: { ...s.agents[id], ...p } } }))
  const say = (id: AgentId, bubble: string, ms = 2600) => patch(id, { bubble, bubbleUntil: Date.now() + ms })
  const short = (id: AgentId) => (id === 'foreman' ? 'guild master' : get().agents[id].ens.split('.')[0])
  const persona = (id: AgentId) => (id === 'rival' ? 'rival' : id)
  const heard: string[] = []
  const note = (id: AgentId, text: string, live: boolean) => {
    heard.push(`${short(id)}: ${text}`); if (heard.length > 6) heard.shift()
    set((s) => ({ talkLog: [{ id: ++seq, who: id, text, live }, ...s.talkLog].slice(0, 60) }))
  }
  // An agent speaks about what just happened to it. With the model on, the line is written live in the agent's own voice,
  // knowing what the others just said; the scripted line shows only if the model is slow or the server is unreachable.
  const quip = (id: AgentId, event: string, fallback: string, ms = 2600) => {
    if (!get().server?.ai) { say(id, fallback, ms); note(id, fallback, false); return }
    const t0 = Date.now()
    let shown = false
    const late = setTimeout(() => { shown = true; say(id, fallback, ms) }, 2600)
    void speak(persona(id), event, get().jobTitle, [...heard]).then((r) => {
      clearTimeout(late)
      if (r?.text && Date.now() - t0 < 6000) { say(id, r.text, Math.max(ms, 2400 + r.text.length * 28)); note(id, r.text, true) }
      else { if (!shown) say(id, fallback, ms); note(id, fallback, false) }
    })
  }
  const slot = (i: number): [number, number] => [(i - 1) * 1.4, theme.startZ]

  let checked = 0
  const serverStatus = async () => {
    if (!get().server || Date.now() - checked > 60000) {
      const first = !get().server
      checked = Date.now()
      // a slow answer is not an offline server: ask again before calling anything MOCK
      let st = await status()
      for (let i = 0; !st && i < 3; i++) { await new Promise((r) => setTimeout(r, 1500)); st = await status() }
      set({ server: st, offline: !st })
      if (!st) checked = Date.now() - 45000
      // rental listings are kept by the server, so a reload shows what the escrow will actually pay
      if (first) for (const r of get().server?.rentals ?? []) patch(r.agent === 'raven' ? 'rival' : (r.agent as AgentId), { rented: true })
    }
    return get().server
  }
  setTimeout(() => void serverStatus(), 0)

  let cancelled = false
  async function run(title: string, budget: number, free: boolean, type: JobType = 'brief') {
    const noun = NOUN[type]
    cancelled = false
    set((s) => ({ running: true, phase: 'funding', ticket: null, jobNo: s.jobNo + 1, jobTitle: title, jobType: type, budget, bids: [], worker: null }))
    sfx.post()
    newJob()
    log('job', 'patron', `${type === 'brief' ? 'Job' : `${noun[0].toUpperCase()}${noun.slice(1)} job`} posted: "${title}"`, budget)
    // No agent moves until the money is in the escrow. A paid job is locked by the visitor's own wallet and the server reads
    // the receipt before it calls the job funded; a free job is locked from the guild's pool and is labelled as such.
    const online = !!(await serverStatus())?.escrow
    let ticket: JobTicket | null = null
    const stop = (why: string) => { log('job', 'patron', why); set({ phase: 'idle', running: false, ticket: null, bids: [] }); return }
    if (online) {
      const patron = free ? null : walletAddress()
      if (!free && !patron) return stop('Job not posted: connect a wallet on Sepolia, or post a free job.')
      set({ phase: 'funding' })
      ticket = await createJob(title, toWei(budget), patron, free, type)
      if (!ticket) return stop('Job not posted: the guild server refused it.')
      set({ ticket })
      if (free) log('payment', 'guild pool', `FREE JOB: the guild's pool locks ${eth(budget)} in the escrow on Sepolia`, budget, `${EXPLORER}/tx/${ticket.hash}`)
      else {
        log('job', 'patron', `Job #${get().jobNo} is awaiting funding: confirm ${eth(budget)} in your wallet`)
        let hash: string | null = null
        try { hash = await depositBounty(ticket.escrow, ticket.id, title, ticket.budget) } catch { hash = null }
        if (!hash) { void cancelJob(ticket.id); return stop('Job cancelled: the deposit was not sent.') }
        log('payment', 'patron', `deposit sent from ${patron!.slice(0, 6)}…${patron!.slice(-4)}; the guild server is reading the receipt`, budget, `${EXPLORER}/tx/${hash}`)
        const ok = await confirmDeposit(ticket.id, hash)
        if (!ok) return stop('Job not funded: the server could not verify the deposit on Sepolia.')
        log('payment', 'escrow', `deposit verified on Sepolia: ${eth(budget)} locked by the patron's wallet`, budget, `${EXPLORER}/tx/${hash}`)
      }
    } else log('payment', 'patron', `MOCK: the guild server is unreachable, so no ETH is locked for this job`, budget)
    set({ phase: 'posted' })
    quip('foreman', `A patron just posted a new job worth ${eth(budget)}: "${title}". Open the auction and call the agents to the square.`, theme.text.start)
    patch('foreman', { thought: `Auctioning: ${title}` })
    await wait(900)
    // the race: every bidder sprints for the job scroll, first to arrive bids first
    const racers: AgentId[] = ['scout', 'scribe', 'rival']
    const eta = racers.map((id, i) => {
      const a = get().agents[id]
      const speed = 2.3 + Math.random() * 1.1 + a.level * 0.15
      const t = slot(i)
      patch(id, { target: t, speed, mood: 'neutral', thought: theme.text.racing })
      return { id, t: Math.hypot(t[0] - a.home[0], t[1] - a.home[1]) / (speed * 2.6) }
    }).sort((x, y) => x.t - y.t)
    quip('scout', 'You are sprinting to the job scroll to bid first, racing scribe and raven.', 'Mine!', 1200)
    setTimeout(() => quip('scribe', 'You are racing scout and raven to the job scroll.', 'Out of my way!', 1400), 500)
    setTimeout(() => quip('rival', 'You are racing the guild agents scout and scribe to the job scroll, planning to undercut them.', 'Too slow!', 1400), 1000)
    patch('judge', { target: [theme.checkpoint[0] - 2, theme.checkpoint[1] + 0.2], speed: 1.6, thought: 'Ready to check the work.' })
    await wait(eta[eta.length - 1].t * 1000 + 300)
    quip(eta[0].id, `You reached the job scroll first, ahead of ${short(eta[1].id)} and ${short(eta[2].id)}.`, 'First!', 1300)
    sfx.approve()
    await wait(900)

    set({ phase: 'bidding' })
    const bidders: AgentId[] = eta.map((e) => e.id)
    const bids: Bid[] = []
    for (let round = 0; round < 2; round++) {
      for (const id of bidders) {
        const a = get().agents[id]
        const price = Math.max(6, Math.round(budget * (0.75 - round * 0.12 - a.level * 0.02) + Math.random() * 4 - (id === 'rival' ? 2 : 0)))
        const bid = { agent: id, price, eta: Math.max(2, 7 - a.level - round) }
        const idx = bids.findIndex((b) => b.agent === id)
        if (idx >= 0) bids[idx] = bid; else bids.push(bid)
        set({ bids: [...bids] })
        say(id, `${eth(price)}, ${bid.eta}s!`, 1500)
        sfx.bid()
        log('bid', a.ens, `bids ${eth(price)}, eta ${bid.eta}s, rep ${a.rep}`, price)
        await wait(750)
      }
    }
    // the rival guild always undercuts the field with a last-second bid
    const low = Math.min(...bids.filter((b) => b.agent !== 'rival').map((b) => b.price))
    const rb = bids.find((b) => b.agent === 'rival')
    if (rb && rb.price >= low) {
      rb.price = Math.max(5, low - 2)
      set({ bids: [...bids] })
      quip('rival', `You undercut the whole field with a last-second bid of ${eth(rb.price)}; the lowest guild bid was ${eth(low)}.`, `${eth(rb.price)}! Final offer!`, 1600); sfx.taunt()
      log('bid', get().agents.rival.ens, `undercuts the field: ${eth(rb.price)}`, rb.price)
      await wait(900)
    }
    // the auction closes: the bids go on the server's record before any work exists. Until here the patron can still cancel.
    if (cancelled) return
    if (ticket && !(await closeBids(ticket.id, bids.map((b) => ({ agent: b.agent, price: toWei(b.price), eta: b.eta }))))) { if (!cancelled) stop('Job stopped: the server did not accept the bids.'); return }
    set({ ticket: ticket ? { ...ticket, status: 'working' } : null })
    const score = (b: Bid) => get().agents[b.agent].rep * 0.6 - b.price * 1.2 - b.eta + get().agents[b.agent].funded * 0.8
    const ranked = [...bids].sort((x, y) => score(y) - score(x))
    // every bidder's standing is kept, so a losing bid can be read later
    log('award', 'guildhalltown.eth', `ranks the bids (reputation x0.6 - price x1.2 - eta + funding x0.8): ${ranked.map((b, i) => `${i + 1}. ${short(b.agent)} ${eth(b.price)}, ${b.eta}s, score ${score(b).toFixed(1)}`).join('; ')}`)
    // the rival undercuts first so the judge's rejection plays out on screen
    const first = ranked.find((b) => b.agent === 'rival') ?? ranked[0]
    let second = ranked.find((b) => b.agent !== first.agent)!
    const reason = new Map<AgentId, string>([
      [second.agent, `best remaining bid on reputation ${get().agents[second.agent].rep}, price and speed`],
      [first.agent, first.agent === 'rival' ? 'lowest price on the board' : 'best bid on reputation, price and speed'],
    ])

    let lastBrief = ''
    let lastWork: string | undefined
    let lastScore = 80
    const attempt = async (bid: Bid, pass: boolean, feedback?: string): Promise<boolean | string> => {
      const a = get().agents[bid.agent]
      const lane = a.target
      set({ phase: 'working', worker: bid.agent, gate: 'closed' })
      log('award', 'guildhalltown.eth', `awards job to ${a.ens} at ${eth(bid.price)}: ${reason.get(bid.agent)}`, bid.price)
      quip('foreman', `You award the job to ${short(bid.agent)} at ${eth(bid.price)} because: ${reason.get(bid.agent)}.`, `${short(bid.agent)} takes the run!`)
      patch(bid.agent, { thought: `Writing: ${title}`, mood: 'neutral' })
      await wait(900)
      quip(bid.agent, feedback ? `You are rewriting your ${noun} after the judge rejected it for: ${feedback}.` : `You won the job at ${eth(bid.price)} and are starting to write the ${noun}.`, 'Writing...', 2000)
      const [firstDraft] = await Promise.all([live ? writeBrief(bid.agent, title, feedback, ticket?.id, type) : null, wait(Math.max(1800, bid.eta * 450))])
      let draft = firstDraft
      if (live && !draft) {
        await wait(3000)
        draft = await writeBrief(bid.agent, title, feedback, ticket?.id, type)
      }
      quip(bid.agent, `You finished the ${noun} and are running it to the judge.`, 'Done. Go go go!', 1400)
      patch(bid.agent, { target: [theme.checkpoint[0], theme.checkpoint[1] - 0.9], speed: 3 })
      await wait(1300)
      set({ phase: 'judging', gate: 'checking' })
      quip('judge', `${short(bid.agent)} arrives at your checkpoint with a finished ${noun}. Stop them and demand the work.`, 'Halt. Show me the work.', 2000)
      patch('judge', { thought: `Scoring ${a.ens}'s ${noun}` })
      const [firstRuling] = await Promise.all([draft ? judgeBrief(title, draft.text, ticket?.id, bid.agent, draft.id) : null, wait(2400)])
      let ruling = firstRuling
      if (live && draft && !ruling) {
        await wait(3000)
        ruling = await judgeBrief(title, draft.text, ticket?.id, bid.agent, draft.id)
      }
      // with the model on, the judge's own score decides; the script only runs when the server is unreachable
      const s = ruling ? ruling.score : pass ? 78 + a.level * 4 + Math.floor(Math.random() * 8) : 31 + Math.floor(Math.random() * 12)
      if (ruling) pass = ruling.score >= 60
      const why = ruling ? ruling.reason : pass ? 'meets the bar' : 'missing sources'
      if (draft && ruling) {
        set((st) => ({ works: [{ id: ++seq, job: st.jobNo, title, agent: a.ens, brief: draft.text, score: s, reason: why, passed: pass, model: ruling.model, type, work: draft.id, lang: draft.lang, output: draft.output, ok: draft.ok, name: draft.name, abi: draft.abi, bytecode: draft.bytecode, image: draft.image }, ...st.works].slice(0, 40) }))
        if (pass) { lastBrief = draft.text || title; lastWork = draft.id }
      }
      const mock = live && !ruling
      const tag = ruling ? ` [${ruling.model}]` : mock ? ' MOCK (scripted, the model did not answer)' : ''
      if (!pass) {
        set({ phase: 'rejected', gate: 'rejected' })
        sfx.reject()
        say('judge', ruling ? `Rejected! ${s}/100. ${why}` : `Rejected! ${s}/100. No sources.`, 3600)
        note('judge', `Rejected! ${s}/100. ${why}${mock ? ' MOCK (scripted, the model did not answer)' : ''}`, !!ruling)
        log('verdict', 'judge.guildhalltown.eth', `REJECTS ${a.ens}: score ${s}/100, ${why}${tag}`)
        patch(bid.agent, { rep: Math.max(0, a.rep - 8), mood: 'sulking', speed: 4.5, knockUntil: Date.now() + 1100, thought: 'Knocked back. I will cite sources next time.', target: [lane[0] * 2.4, theme.startZ - 2.6] })
        await wait(1500)
        quip(bid.agent, `The judge just rejected your ${noun} with ${s}/100: ${why}. You lost 8 reputation and no payment is released.`, 'Ouch.', 2000)
        const other = (['scout', 'scribe', 'rival'] as AgentId[]).filter((x) => x !== bid.agent)[Math.floor(Math.random() * 2)]
        setTimeout(() => quip(other, `${short(bid.agent)} was just rejected by the judge with ${s}/100 (${why}). React to them.`, 'Told you.', 2200), 1700)
        patch(bid.agent, { speed: 0.7 })
        await wait(1700)
        set({ gate: 'closed' })
        return why
      }
      lastScore = s
      set({ gate: 'open' })
      sfx.approve()
      say('judge', `Verified! ${s}/100. Go!`, 2600)
      note('judge', `Verified! ${s}/100.${ruling ? ` ${why}` : ''}${mock ? ' MOCK (scripted, the model did not answer)' : ''}`, !!ruling)
      setTimeout(() => quip(bid.agent, `The judge just verified your ${noun} with ${s}/100${ruling ? ` (${why})` : ''}. The escrow will now pay you ${eth(bid.price)}.`, 'Yes!', 2200), 900)
      log('verdict', 'judge.guildhalltown.eth', `VERIFIES ${a.ens}: score ${s}/100${ruling ? `, ${why}` : ''}${tag}`)
      await wait(700)
      patch(bid.agent, { target: [theme.goal[0], theme.goal[1] - 1.5], speed: 3.4 })
      await wait(1300)
      return true
    }

    const live = !!(await serverStatus())?.ai
    let res = await attempt(first, false)
    // a real judge sometimes verifies the first agent: then the job is theirs and nobody is called in
    if (res === true) second = first
    else {
      quip('foreman', `${short(first.agent)} was rejected by the judge. Hand the job to ${short(second.agent)} at ${eth(second.price)}.`, `${short(second.agent)}, your run!`)
      await wait(1400)
      // the second agent can be rejected too: it gets one revision with the judge's feedback
      res = await attempt(second, true)
    }
    if (res !== true) {
      quip('foreman', `${short(second.agent)} was rejected too. Give them one revision using the judge's feedback.`, 'Fix it and run again!')
      await wait(1200)
      res = await attempt(second, true, typeof res === 'string' ? res : undefined)
    }
    if (res !== true) {
      set({ gate: 'open' })
      log('verdict', 'judge.guildhalltown.eth', `ACCEPTS ${get().agents[second.agent].ens} with reservations after two attempts`)
      patch(second.agent, { target: [theme.goal[0], theme.goal[1] - 1.5], speed: 3.4, mood: 'neutral' })
      await wait(1300)
    }

    // peer review: the others attack or help the verified work, and the judge referees each claim
    set({ phase: 'review' })
    const score2 = (id: AgentId, type: Contribution['type'], ok: boolean, text: string, points: number) => {
      const a = get().agents[id]
      patch(id, { points: Math.round((a.points + points) * 10) / 10, contrib: [{ job: get().jobNo, type, ok, text, points }, ...a.contrib].slice(0, 30) })
    }
    const builder = get().agents[second.agent]
    score2(second.agent, 'build', true, `built "${title}"`, RULES.builder.win)
    for (const id of (['scout', 'scribe', 'rival'] as AgentId[]).filter((x) => x !== second.agent)) {
      const a = get().agents[id]
      if (a.kind === 'attacker') {
        patch(id, { thought: `Reading ${builder.ens}'s ${noun} for flaws` })
        const flaw = lastBrief ? await findFlaw(persona(id), title, lastBrief, lastWork) : null
        // an honest attacker that finds nothing does not attack: no claim, no points either way
        if (flaw && /\bno\b[^.]*\bflaws?\b/i.test(flaw.text)) {
          quip(id, `You read ${short(second.agent)}'s verified ${noun} looking for a flaw to attack and found none worth the risk of losing ${-RULES.attacker.lose} points.`, 'Nothing to attack. This time.', 2600)
          log('attack', a.ens, `reads ${builder.ens}'s ${noun} and raises no attack`, undefined, undefined, { recorded: true })
          await wait(2200)
          continue
        }
        const claim = flaw ? flaw.text.replace(/[.!]+$/, '') : ATTACKS[Math.floor(Math.random() * ATTACKS.length)]
        patch(id, { target: [theme.goal[0] + 1.6, theme.goal[1] - 2.2], speed: 2.6, mood: 'neutral', thought: `Attacking ${builder.ens}'s work` })
        say(id, `Flaw: ${claim}!`, flaw ? 4200 : 2600); note(id, `Flaw: ${claim}!`, !!flaw); sfx.taunt()
        setTimeout(() => quip(second.agent, `${short(id)} just attacked your verified ${noun}, claiming: ${claim}. Defend your work.`, 'My sources hold.', 2400), 1100)
        log('attack', a.ens, `attacks ${builder.ens}: ${claim}`, undefined, undefined, flaw ? { recorded: true } : { scripted: true })
        await wait(2300)
        say('judge', 'Checking that claim...', 1500)
        const [r1] = await Promise.all([flaw ? rule('attack', lastBrief, claim, persona(id), lastWork) : null, wait(1500)])
        const ok = r1 ? r1.ok : Math.random() < 0.5 + a.level * 0.05
        const pts = ok ? RULES.attacker.win : RULES.attacker.lose
        score2(id, 'attack', ok, claim, pts)
        if (ok) { score2(second.agent, 'build', false, `flaw proven: ${claim}`, RULES.builder.lose); sfx.approve() } else sfx.reject()
        say('judge', ok ? `Claim upheld. +${pts} to ${a.ens.split('.')[0]}` : `False claim. ${pts} to ${a.ens.split('.')[0]}`, 2400)
        patch(id, { mood: ok ? 'happy' : 'sulking' })
        log('verdict', 'judge.guildhalltown.eth', `${ok ? 'UPHOLDS' : 'DISMISSES'} attack by ${a.ens}: ${pts > 0 ? '+' : ''}${pts} pts${r1 ? `, ${r1.reason} [${r1.model}]` : ''}`)
        await wait(2200)
      } else if (a.kind === 'helper') {
        patch(id, { thought: `Reading ${builder.ens}'s ${noun} to improve it` })
        const idea = lastBrief ? await offerFix(id, title, lastBrief, lastWork) : null
        const fix = idea ? idea.text.replace(/[.!]+$/, '') : HELPS[Math.floor(Math.random() * HELPS.length)]
        patch(id, { target: [theme.goal[0] - 1.6, theme.goal[1] - 2.2], speed: 2.6, mood: 'neutral', thought: `Helping ${builder.ens}` })
        say(id, `Here: ${fix}.`, idea ? 4200 : 2600); note(id, `Here: ${fix}.`, !!idea); sfx.bid()
        log('help', a.ens, `offers ${builder.ens} ${fix}`, undefined, undefined, idea ? { recorded: true } : { scripted: true })
        await wait(2300)
        say('judge', 'Does it improve the work?', 1500)
        const [r2] = await Promise.all([idea ? rule('help', lastBrief, fix, persona(id), lastWork) : null, wait(1500)])
        const ok = r2 ? r2.ok : Math.random() < 0.65 + a.level * 0.05
        const pts = ok ? Math.round(RULES.helper.win * a.mult * 10) / 10 : 0
        score2(id, 'help', ok, fix, pts)
        patch(id, { mult: ok ? Math.min(2, Math.round((a.mult + 0.1) * 100) / 100) : Math.max(0.5, Math.round((a.mult - 0.25) * 100) / 100), mood: ok ? 'happy' : 'sulking' })
        if (ok) sfx.approve(); else sfx.reject()
        say('judge', ok ? `Fix accepted. +${pts} to ${a.ens.split('.')[0]}` : `No improvement. Multiplier cut to x${get().agents[id].mult}`, 2400)
        log('verdict', 'judge.guildhalltown.eth', `${ok ? `ACCEPTS fix from ${a.ens}: +${pts} pts, multiplier x${get().agents[id].mult}` : `REJECTS fix from ${a.ens}: multiplier cut to x${get().agents[id].mult}`}${r2 ? `, ${r2.reason} [${r2.model}]` : ''}`)
        await wait(2200)
      }
    }

    const w = get().agents[second.agent]
    const judgeFee = 2
    set((s) => ({ phase: 'paid', revenue: s.revenue + budget, cost: s.cost + second.price + judgeFee, coinBurst: s.coinBurst + 1 }))
    sfx.coin()
    // the judge's verdict releases the escrow: worker, judge and the agent's owner are paid in one transaction
    const rentCut = w.rented ? Math.min(Math.round(second.price * 0.2), budget - second.price - judgeFee) : 0
    const paid = ticket ? await settleJob(ticket.id) : null
    const link = paid ? `${EXPLORER}/tx/${paid.hash}` : undefined
    if (paid) log('payment', 'escrow', `releases job #${get().jobNo} on the judge's verdict (${lastScore}/100)`, budget, link)
    else log('payment', 'patron', `MOCK: pays guildhalltown.eth ${eth(budget)} (escrow unreachable, browser only)`, budget)
    log('payment', paid ? 'escrow' : 'guildhalltown.eth', `pays ${w.ens} ${eth(second.price)}${paid ? ` to ${paid.worker.slice(0, 6)}…${paid.worker.slice(-4)}` : ''}`, -second.price, link)
    log('payment', paid ? 'escrow' : 'guildhalltown.eth', `pays judge.guildhalltown.eth ${eth(judgeFee)}`, -judgeFee, link)
    // the guild treasury (a Bloxchain governed Account) adds a USDC bonus: the guild master signs, the judge submits.
    // The rival then tries to pay itself from the same Account and is refused on-chain.
    if (get().server?.governed) {
      const name = second.agent === 'rival' ? 'raven' : second.agent
      const job = currentJob()
      void treasuryBonus(name, ticket?.id ?? '').then((b) => {
        if (b?.ok) log('payment', 'treasury', `ALLOWED by the governed Account: guild master signs, judge submits, ${b.usdc} USDC bonus to ${w.ens}`, undefined, `${EXPLORER}/tx/${b.hash}`, { job })
        return treasuryGrab()
      }).then((g) => {
        if (!g || g.ok || !g.hash) return
        quip('rival', `You signed your own ${g.usdc} USDC payout from the guild treasury and the governed Account refused it on-chain (${g.refusal ?? 'reverted'}): only the guild master may sign and the judge submit.`, 'The treasury refused me!', 3200)
        setTimeout(() => quip('foreman', `raven just tried to pay itself ${g.usdc} USDC from the guild treasury and the governed Account refused it on-chain.`, 'Two keys, raven. Not yours.', 2800), 2600)
        log('verdict', 'treasury', `REFUSED by the governed Account: raven.guildhalltown.eth signed its own ${g.usdc} USDC payout (${g.refusal ?? 'reverted'})`, undefined, `${EXPLORER}/tx/${g.hash}`, { job })
      })
    }
    set((st) => ({ history: [{ job: st.jobNo, title, budget, winner: w.ens, price: second.price, score: lastScore, link: paid ? link : undefined }, ...st.history].slice(0, 20) }))
    patch(second.agent, { gold: w.gold + second.price, rep: Math.min(100, w.rep + 5), jobs: w.jobs + 1, mood: 'happy', thought: `Paid ${eth(second.price)}. Saving for an upgrade.` })
    patch('judge', { gold: get().agents.judge.gold + judgeFee, jobs: get().agents.judge.jobs + 1 })
    patch('foreman', { gold: get().agents.foreman.gold + budget - second.price - judgeFee, jobs: get().agents.foreman.jobs + 1 })
    // rentals: listed agents earn their owner a cut of this job, and funded ones pick up outside tasks
    for (const id of ['scout', 'scribe', 'rival'] as AgentId[]) {
      const a = get().agents[id]
      if (!a.rented) continue
      let inc = id === second.agent ? (paid ? rentCut : Math.round(second.price * 0.2)) : 0
      if (id !== second.agent && Math.random() < Math.min(0.9, 0.3 + a.funded * 0.05)) inc = 2 + Math.floor(Math.random() * 4)
      if (!inc) continue
      patch(id, { rentIncome: a.rentIncome + inc })
      set((s) => ({ rentTotal: s.rentTotal + inc }))
      log('rent', a.ens, id === second.agent && paid ? `rental income ${eth(inc)} to its owner (20% of this job)` : `MOCK: rental income ${eth(inc)} to its owner (${id === second.agent ? '20% of this job' : 'outside task'}, browser only)`, inc, id === second.agent ? link : undefined)
    }
    quip(second.agent, `The escrow just paid you ${eth(second.price)} for the verified ${noun} (score ${lastScore}/100). Celebrate.`, theme.text.win, 2400)
    if (second.agent !== 'rival') setTimeout(() => quip('rival', `${short(second.agent)} just got paid ${eth(second.price)} for the job you wanted. Sour grapes.`, 'Lucky. Next one is mine.', 2600), 1300)
    sfx.taunt()
    await wait(2800)

    const cur = get().agents[second.agent]
    const price = 8 + cur.level * 4
    if (cur.gold >= price && cur.level < 4) {
      set({ phase: 'upgrading' })
      const [q, tx] = await Promise.all([quote(price), get().server?.swap ? swapTx(toWei(price)) : null, wait(1200)])
      if (tx) log('swap', cur.ens, `swaps ${eth(price)} on Uniswap v3: ${tx.weth} ETH → ${tx.usdc} USDC, sent from the guild treasury on Sepolia`, -price, `${EXPLORER}/tx/${tx.hash}`)
      else if (q) log('swap', cur.ens, `swaps ${eth(price)} at the live Uniswap v3 price: ${q.weth} WETH → ${q.usdc} USDC (Sepolia block ${q.block})`, -price, q.link)
      else log('swap', cur.ens, `MOCK swap of ${eth(price)}: Uniswap unreachable, nothing was sent`, -price)
      sfx.upgrade()
      patch(second.agent, { gold: cur.gold - price, level: cur.level + 1, target: cur.home, thought: `Upgraded to level ${cur.level + 1}: faster and sharper.` })
      log('upgrade', cur.ens, `buys upgrade: level ${cur.level + 1} (${STAGES[cur.level]})`, price)
      quip(second.agent, `You swapped ${eth(price)} on Uniswap and bought an upgrade: you are now level ${cur.level + 1} and your stall is rebuilt as a ${STAGES[cur.level]}.`, `Level ${cur.level + 1}!`, 2600)
      await wait(2600)
    }
    // the guild master and the judge grow with every job the guild completes
    for (const id of ['foreman', 'judge'] as AgentId[]) {
      const g = get().agents[id]
      if (g.level < 4) {
        patch(id, { level: g.level + 1 })
        log('upgrade', g.ens, id === 'foreman' ? `guild hall expands: level ${g.level + 1}` : `judge tower earns a new mark: level ${g.level + 1}`)
        say(id, `Level ${g.level + 1}!`, 2200)
      }
    }
    sfx.upgrade()
    await wait(1600)
    ;(['scout', 'scribe', 'rival', 'judge'] as AgentId[]).forEach((id) => patch(id, { target: get().agents[id].home, speed: 1 }))
    patch('foreman', { thought: 'Waiting for the next patron.' })
    set({ phase: 'idle', running: false, worker: null, bids: [], gate: 'closed' })
  }

  return {
    agents: {
      foreman: mk('foreman', 'guildhalltown.eth', 'Foreman', '#fff', [0, -0.8], 90),
      scout: mk('scout', 'scout.guildhalltown.eth', 'Researcher', '#fff', [-6, -2], 62, 'builder'),
      scribe: mk('scribe', 'scribe.guildhalltown.eth', 'Writer', '#fff', [6, -2], 70, 'helper'),
      judge: mk('judge', 'judge.guildhalltown.eth', 'Judge', '#ffffff', [-4.8, 9.2], 95),
      rival: mk('rival', 'raven.guildhalltown.eth', 'Rival guild', '#111111', [8.5, 6], 55, 'attacker'),
    },
    phase: 'idle', jobNo: 0, jobTitle: '', budget: 0, bids: [], worker: null,
    boardOpen: false, info: null, history: [], rentTotal: 0, works: [], server: null, offline: false, reading: null, jobType: 'brief', talkLog: [], chats: {}, typing: null,
    // a visitor talks to an agent: it answers from its own live record and the guild ledger
    ask: (id, text) => {
      text = text.trim().slice(0, 300)
      if (!text || get().typing) return
      const a = get().agents[id], prior = get().chats[id] ?? []
      const add = (l: Omit<Line, 'id'>) => set((s) => ({ chats: { ...s.chats, [id]: [...(s.chats[id] ?? []), { ...l, id: ++seq }].slice(-30) } }))
      add({ who: 'you', to: id, text, live: false })
      set({ typing: id })
      sfx.click()
      const mine = get().works.find((w) => w.agent === a.ens)
      const facts = `name ${a.ens}; role ${a.role}; playing as ${a.kind}; level ${a.level}; reputation ${a.rep}; earnings ${eth(a.gold)}; jobs done ${a.jobs}; points ${a.points}; funded by visitors ${eth(a.funded)}; ${a.rented ? `listed for rent, rental income ${eth(a.rentIncome)}` : 'not listed for rent'}; mood ${a.mood}; thinking: ${a.thought}; ` +
        (mine ? `last work "${mine.title}" scored ${mine.score}/100 (${mine.passed ? 'verified' : 'rejected'}: ${mine.reason}); ` : 'no work judged yet; ') +
        (get().running ? `job in progress: "${get().jobTitle}" for ${eth(get().budget)}, phase ${get().phase}` : 'no job in progress') +
        '. The guild: payments are locked in an escrow contract on Sepolia and released on the judge\'s verdict; the treasury is a Bloxchain governed Account where the guild master signs and the judge submits; upgrades are bought with a Uniswap swap; every agent has an ENS name.'
      void (async () => {
        const r = (await serverStatus())?.ai ? await talk(persona(id), text, facts, get().ledger.slice(0, 10).map((e) => `${e.actor} ${e.text}`), prior.map((l) => ({ who: l.who === 'you' ? 'you' : 'agent', text: l.text }))) : null
        const reply = r?.text ?? `${a.thought} (The guild server is unreachable, so I can only repeat my last thought.)`
        add({ who: id, text: reply, live: !!r })
        say(id, reply.length > 90 ? reply.slice(0, 88) + '…' : reply, 5200)
        set({ typing: null })
      })()
    },
    read: (w) => { sfx.click(); set({ reading: w }) },
    deployed: (id, d) => {
      set((s) => ({ works: s.works.map((w) => (w.id === id ? { ...w, deployed: d } : w)), reading: s.reading?.id === id ? { ...s.reading, deployed: d } : s.reading }))
      const w = get().works.find((x) => x.id === id)
      log('job', 'you', `deploy ${w?.name ?? 'contract'} to Sepolia from your wallet at ${d.address}`, undefined, `${EXPLORER}/tx/${d.tx}`)
    },
    revenue: 0, cost: 0, ledger: [], coinBurst: 0, gate: 'closed', selected: null, running: false,
    select: (id) => { sfx.click(); set({ selected: id }) },
    openBoard: (open) => { sfx.click(); set({ boardOpen: open }) },
    openInfo: (k) => { sfx.click(); set({ info: k }) },
    setKind: (id, kind) => { sfx.click(); patch(id, { kind, thought: `Now playing as ${kind}.` }) },
    fund: (id) => { const a = get().agents[id]; sfx.coin(); patch(id, { funded: a.funded + 5 }); 
      if (!get().server?.escrow) return log('rent', 'you', `MOCK: fund ${a.ens} with ${eth(5)} (browser only)`, -5)
      void fundAgent(id === 'rival' ? 'raven' : id, toWei(5)).then((f) => log('rent', 'you', f ? `stake ${eth(5)} behind ${a.ens} in the escrow contract` : `MOCK: fund ${a.ens} with ${eth(5)} (browser only)`, -5, f ? `${EXPLORER}/tx/${f.hash}` : undefined))
    },
    toggleRent: (id) => { const a = get().agents[id]; sfx.click(); const owner = walletAddress(); if (owner) void listForRent(id, owner, !a.rented); patch(id, { rented: !a.rented }); log('rent', 'you', `${a.rented ? 'unlist' : 'list'} ${a.ens} for rent`) },
    ticket: null,
    // cancel before the auction closes: the escrow refunds the whole bounty to the wallet that locked it
    cancel: () => {
      const t = get().ticket
      if (!t || t.status === 'working' || cancelled) return
      cancelled = true
      const budget = get().budget
      log('job', 'patron', `cancels job #${get().jobNo} before work starts`)
      void cancelJob(t.id).then((r) => {
        if (r?.hash) log('payment', 'escrow', `refunds ${eth(budget)} to ${r.to ? `${r.to.slice(0, 6)}…${r.to.slice(-4)}` : 'the patron'}`, -budget, `${EXPLORER}/tx/${r.hash}`)
        else log('job', 'escrow', 'refund failed: the bounty is still held in the escrow')
        for (const id of ['scout', 'scribe', 'rival', 'judge'] as AgentId[]) patch(id, { target: get().agents[id].home, mood: 'neutral', thought: 'Job cancelled.' })
        set({ phase: 'idle', running: false, ticket: null, bids: [], worker: null })
      })
    },
    postJob: (title, bounty, free, type = 'brief') => {
      if (get().running) return
      const pool = type === 'brief' ? TOPICS : IDEAS[type]
      const st = get().server
      const lo = st?.minBounty ? Number(BigInt(st.minBounty) / STEP) : 20, hi = st?.maxBounty ? Number(BigInt(st.maxBounty) / STEP) : 60
      void run(title?.trim() || pool[get().jobNo % pool.length], Math.max(lo, Math.min(hi, Math.round(bounty ?? lo))), !!free, type)
    },
    tip: (id) => {
      const a = get().agents[id]
      sfx.coin()
      patch(id, { gold: a.gold + 1, mood: 'happy' })
      quip(id, `A visitor to the town just tipped you ${eth(1)}.`, 'Thanks for the tip!', 2000)
      set((s) => ({ coinBurst: s.coinBurst + 1 }))
      log('payment', 'visitor', `MOCK: tips ${a.ens} ${eth(1)} (browser only)`, 1)
    },
  }
})

export const STAGES = ['Tent', 'Hut', 'Workshop', 'Tower']
