import { findFlaw, fundAgent, judgeBrief, lockJob, offerFix, rule, settleJob, status, swapTx, treasuryBonus, treasuryGrab, writeBrief, type Status } from './api'
import { EXPLORER, quote } from './chain'
import { create } from 'zustand'
import { sfx } from './sound'
import { theme } from './themes'

// ?lv=4 opens the town with every agent already at that level
const LV = Math.min(4, Math.max(1, Number(new URLSearchParams(location.search).get('lv')) || 1))

export type AgentId = 'foreman' | 'scout' | 'scribe' | 'judge' | 'rival'
export type Phase = 'idle' | 'posted' | 'bidding' | 'working' | 'judging' | 'rejected' | 'review' | 'paid' | 'upgrading'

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
  amount?: number
  actor: string
  link?: string
  real?: boolean
}

export interface Work { id: number; job: number; title: string; agent: string; brief: string; score: number; reason: string; passed: boolean; model: string }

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
  rentTotal: number
  works: Work[]
  server: Status | null
  reading: Work | null
  read: (w: Work | null) => void
  openBoard: (open: boolean) => void
  setKind: (id: AgentId, kind: Kind) => void
  fund: (id: AgentId) => void
  toggleRent: (id: AgentId) => void
  select: (id: AgentId | null) => void
  postJob: (title?: string) => void
  tip: (id: AgentId) => void
}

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
  const log = (kind: LedgerEvent['kind'], actor: string, text: string, amount?: number, link?: string) =>
    set((s) => ({ ledger: [{ id: ++seq, t: Date.now(), job: s.jobNo, kind, actor, text, amount, link, real: !!link }, ...s.ledger].slice(0, 200) }))
  const patch = (id: AgentId, p: Partial<Agent>) =>
    set((s) => ({ agents: { ...s.agents, [id]: { ...s.agents[id], ...p } } }))
  const say = (id: AgentId, bubble: string, ms = 2600) => patch(id, { bubble, bubbleUntil: Date.now() + ms })
  const slot = (i: number): [number, number] => [(i - 1) * 1.4, theme.startZ]

  let checked = 0
  const serverStatus = async () => {
    if (!get().server || Date.now() - checked > 60000) { checked = Date.now(); set({ server: await status() }) }
    return get().server
  }
  setTimeout(() => void serverStatus(), 0)

  async function run(title: string) {
    const budget = 20 + Math.floor(Math.random() * 11)
    set((s) => ({ running: true, phase: 'posted', jobNo: s.jobNo + 1, jobTitle: title, budget, bids: [], worker: null }))
    sfx.post()
    log('job', 'patron', `Job posted: "${title}"`, budget)
    // the payment is locked in the escrow contract before any agent moves
    const locking = (await serverStatus())?.escrow ? lockJob(title, budget) : null
    void locking?.then((l) => l && log('payment', 'patron', `locks ${budget} G (${l.eth} ETH) in the escrow contract on Sepolia`, budget, `${EXPLORER}/tx/${l.hash}`))
    say('foreman', theme.text.start)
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
    say('scout', 'Mine!', 1200); say('scribe', 'Out of my way!', 1400); say('rival', 'Too slow!', 1400)
    patch('judge', { target: [theme.checkpoint[0] - 2, theme.checkpoint[1] + 0.2], speed: 1.6, thought: 'Ready to check the work.' })
    await wait(eta[eta.length - 1].t * 1000 + 300)
    say(eta[0].id, 'First!', 1300)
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
        say(id, `${price} G, ${bid.eta}s!`, 1500)
        sfx.bid()
        log('bid', a.ens, `bids ${price} G, eta ${bid.eta}s, rep ${a.rep}`, price)
        await wait(750)
      }
    }
    // the rival guild always undercuts the field with a last-second bid
    const low = Math.min(...bids.filter((b) => b.agent !== 'rival').map((b) => b.price))
    const rb = bids.find((b) => b.agent === 'rival')
    if (rb && rb.price >= low) {
      rb.price = Math.max(5, low - 2)
      set({ bids: [...bids] })
      say('rival', `${rb.price} G! Final offer!`, 1600); sfx.taunt()
      log('bid', get().agents.rival.ens, `undercuts the field: ${rb.price} G`, rb.price)
      await wait(900)
    }
    const score = (b: Bid) => get().agents[b.agent].rep * 0.6 - b.price * 1.2 - b.eta + get().agents[b.agent].funded * 0.8
    const ranked = [...bids].sort((x, y) => score(y) - score(x))
    // the rival undercuts first so the judge's rejection plays out on screen
    const first = ranked.find((b) => b.agent === 'rival') ?? ranked[0]
    let second = ranked.find((b) => b.agent !== first.agent)!
    const reason = new Map<AgentId, string>([
      [second.agent, `best remaining bid on reputation ${get().agents[second.agent].rep}, price and speed`],
      [first.agent, first.agent === 'rival' ? 'lowest price on the board' : 'best bid on reputation, price and speed'],
    ])

    let lastBrief = ''
    let lastScore = 80
    const attempt = async (bid: Bid, pass: boolean, feedback?: string): Promise<boolean | string> => {
      const a = get().agents[bid.agent]
      const lane = a.target
      set({ phase: 'working', worker: bid.agent, gate: 'closed' })
      log('award', 'guildhalltown.eth', `awards job to ${a.ens} at ${bid.price} G: ${reason.get(bid.agent)}`, bid.price)
      say('foreman', `${a.ens.split('.')[0]} takes the run!`)
      patch(bid.agent, { thought: `Writing: ${title}`, mood: 'neutral' })
      await wait(900)
      say(bid.agent, 'Writing...', 2000)
      const [draft] = await Promise.all([live ? writeBrief(bid.agent, title, feedback) : null, wait(Math.max(1800, bid.eta * 450))])
      say(bid.agent, 'Done. Go go go!', 1400)
      patch(bid.agent, { target: [theme.checkpoint[0], theme.checkpoint[1] - 0.9], speed: 3 })
      await wait(1300)
      set({ phase: 'judging', gate: 'checking' })
      say('judge', 'Halt. Show me the work.', 2000)
      patch('judge', { thought: `Scoring ${a.ens}'s brief` })
      const [ruling] = await Promise.all([draft ? judgeBrief(title, draft.text) : null, wait(2400)])
      // with the model on, the judge's own score decides; the script only runs when the server is unreachable
      const s = ruling ? ruling.score : pass ? 78 + a.level * 4 + Math.floor(Math.random() * 8) : 31 + Math.floor(Math.random() * 12)
      if (ruling) pass = ruling.score >= 60
      const why = ruling ? ruling.reason : pass ? 'meets the bar' : 'missing sources'
      if (draft && ruling) {
        set((st) => ({ works: [{ id: ++seq, job: st.jobNo, title, agent: a.ens, brief: draft.text, score: s, reason: why, passed: pass, model: ruling.model }, ...st.works].slice(0, 40) }))
        if (pass) lastBrief = draft.text
      }
      const tag = ruling ? ` [${ruling.model}]` : ''
      if (!pass) {
        set({ phase: 'rejected', gate: 'rejected' })
        sfx.reject()
        say('judge', ruling ? `Rejected! ${s}/100. ${why}` : `Rejected! ${s}/100. No sources.`, 3600)
        log('verdict', 'judge.guildhalltown.eth', `REJECTS ${a.ens}: score ${s}/100, ${why}${tag}`, 0)
        patch(bid.agent, { rep: Math.max(0, a.rep - 8), mood: 'sulking', speed: 4.5, knockUntil: Date.now() + 1100, thought: 'Knocked back. I will cite sources next time.', target: [lane[0] * 2.4, theme.startZ - 2.6] })
        await wait(1500)
        say(bid.agent, 'Ouch.', 2000)
        patch(bid.agent, { speed: 0.7 })
        await wait(1700)
        set({ gate: 'closed' })
        return why
      }
      lastScore = s
      set({ gate: 'open' })
      sfx.approve()
      say('judge', `Verified! ${s}/100. Go!`, 2600)
      log('verdict', 'judge.guildhalltown.eth', `VERIFIES ${a.ens}: score ${s}/100${ruling ? `, ${why}` : ''}${tag}`, s)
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
      say('foreman', `${get().agents[second.agent].ens.split('.')[0]}, your run!`)
      await wait(1400)
      // the second agent can be rejected too: it gets one revision with the judge's feedback
      res = await attempt(second, true)
    }
    if (res !== true) {
      say('foreman', 'Fix it and run again!')
      await wait(1200)
      res = await attempt(second, true, typeof res === 'string' ? res : undefined)
    }
    if (res !== true) {
      set({ gate: 'open' })
      log('verdict', 'judge.guildhalltown.eth', `ACCEPTS ${get().agents[second.agent].ens} with reservations after two attempts`, 0)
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
        patch(id, { thought: `Reading ${builder.ens}'s brief for flaws` })
        const flaw = lastBrief ? await findFlaw(title, lastBrief) : null
        const claim = flaw ? flaw.text.replace(/[.!]+$/, '') : ATTACKS[Math.floor(Math.random() * ATTACKS.length)]
        patch(id, { target: [theme.goal[0] + 1.6, theme.goal[1] - 2.2], speed: 2.6, mood: 'neutral', thought: `Attacking ${builder.ens}'s work` })
        say(id, `Flaw: ${claim}!`, flaw ? 4200 : 2600); sfx.taunt()
        log('attack', a.ens, `attacks ${builder.ens}: ${claim}`)
        await wait(2300)
        say('judge', 'Checking that claim...', 1500)
        const [r1] = await Promise.all([flaw ? rule('attack', lastBrief, claim) : null, wait(1500)])
        const ok = r1 ? r1.ok : Math.random() < 0.5 + a.level * 0.05
        const pts = ok ? RULES.attacker.win : RULES.attacker.lose
        score2(id, 'attack', ok, claim, pts)
        if (ok) { score2(second.agent, 'build', false, `flaw proven: ${claim}`, RULES.builder.lose); sfx.approve() } else sfx.reject()
        say('judge', ok ? `Claim upheld. +${pts} to ${a.ens.split('.')[0]}` : `False claim. ${pts} to ${a.ens.split('.')[0]}`, 2400)
        patch(id, { mood: ok ? 'happy' : 'sulking' })
        log('verdict', 'judge.guildhalltown.eth', `${ok ? 'UPHOLDS' : 'DISMISSES'} attack by ${a.ens}: ${pts > 0 ? '+' : ''}${pts} pts${r1 ? `, ${r1.reason} [${r1.model}]` : ''}`, pts)
        await wait(2200)
      } else if (a.kind === 'helper') {
        patch(id, { thought: `Reading ${builder.ens}'s brief to improve it` })
        const idea = lastBrief ? await offerFix(id, title, lastBrief) : null
        const fix = idea ? idea.text.replace(/[.!]+$/, '') : HELPS[Math.floor(Math.random() * HELPS.length)]
        patch(id, { target: [theme.goal[0] - 1.6, theme.goal[1] - 2.2], speed: 2.6, mood: 'neutral', thought: `Helping ${builder.ens}` })
        say(id, `Here: ${fix}.`, idea ? 4200 : 2600); sfx.bid()
        log('help', a.ens, `offers ${builder.ens} ${fix}`)
        await wait(2300)
        say('judge', 'Does it improve the work?', 1500)
        const [r2] = await Promise.all([idea ? rule('help', lastBrief, fix) : null, wait(1500)])
        const ok = r2 ? r2.ok : Math.random() < 0.65 + a.level * 0.05
        const pts = ok ? Math.round(RULES.helper.win * a.mult * 10) / 10 : 0
        score2(id, 'help', ok, fix, pts)
        patch(id, { mult: ok ? Math.min(2, Math.round((a.mult + 0.1) * 100) / 100) : Math.max(0.5, Math.round((a.mult - 0.25) * 100) / 100), mood: ok ? 'happy' : 'sulking' })
        if (ok) sfx.approve(); else sfx.reject()
        say('judge', ok ? `Fix accepted. +${pts} to ${a.ens.split('.')[0]}` : `No improvement. Multiplier cut to x${get().agents[id].mult}`, 2400)
        log('verdict', 'judge.guildhalltown.eth', `${ok ? `ACCEPTS fix from ${a.ens}: +${pts} pts, multiplier x${get().agents[id].mult}` : `REJECTS fix from ${a.ens}: multiplier cut to x${get().agents[id].mult}`}${r2 ? `, ${r2.reason} [${r2.model}]` : ''}`, pts)
        await wait(2200)
      }
    }

    const w = get().agents[second.agent]
    const judgeFee = 2
    set((s) => ({ phase: 'paid', revenue: s.revenue + budget, cost: s.cost + second.price + judgeFee, coinBurst: s.coinBurst + 1 }))
    sfx.coin()
    // the judge's verdict releases the escrow: worker, judge and the agent's owner are paid in one transaction
    const locked = await locking
    const rentCut = w.rented ? Math.min(Math.round(second.price * 0.2), budget - second.price - judgeFee) : 0
    const paid = locked ? await settleJob(locked.id, second.agent === 'rival' ? 'raven' : second.agent, second.price, judgeFee, rentCut, lastScore) : null
    const link = paid ? `${EXPLORER}/tx/${paid.hash}` : undefined
    if (paid) log('payment', 'escrow', `releases job #${get().jobNo} on the judge's verdict (${lastScore}/100)`, budget, link)
    else log('payment', 'patron', `pays guildhalltown.eth ${budget} G`, budget)
    log('payment', paid ? 'escrow' : 'guildhalltown.eth', `pays ${w.ens} ${second.price} G${paid ? ` to ${paid.worker.slice(0, 6)}…${paid.worker.slice(-4)}` : ''}`, -second.price, link)
    log('payment', paid ? 'escrow' : 'guildhalltown.eth', `pays judge.guildhalltown.eth ${judgeFee} G`, -judgeFee, link)
    // the guild treasury (a Bloxchain governed Account) adds a USDC bonus: the guild master signs, the judge submits.
    // The rival then tries to pay itself from the same Account and is refused on-chain.
    if (get().server?.governed) {
      const name = second.agent === 'rival' ? 'raven' : second.agent
      void treasuryBonus(name).then((b) => {
        if (b?.ok) log('payment', 'treasury', `ALLOWED by the governed Account: guild master signs, judge submits, ${b.usdc} USDC bonus to ${w.ens}`, undefined, `${EXPLORER}/tx/${b.hash}`)
        return treasuryGrab()
      }).then((g) => {
        if (!g || g.ok || !g.hash) return
        say('rival', 'The treasury refused me!', 2600)
        log('verdict', 'treasury', `REFUSED by the governed Account: raven.guildhalltown.eth signed its own ${g.usdc} USDC payout (${g.refusal ?? 'reverted'})`, undefined, `${EXPLORER}/tx/${g.hash}`)
      })
    }
    patch(second.agent, { gold: w.gold + second.price, rep: Math.min(100, w.rep + 5), jobs: w.jobs + 1, mood: 'happy', thought: `Paid ${second.price} G. Saving for an upgrade.` })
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
      log('rent', a.ens, `rental income ${inc} G to its owner (${id === second.agent ? '20% of this job' : 'outside task'})`, inc, id === second.agent ? link : undefined)
    }
    say(second.agent, theme.text.win, 2400)
    say('rival', 'Lucky. Next one is mine.', 2600)
    sfx.taunt()
    await wait(2800)

    const cur = get().agents[second.agent]
    const price = 8 + cur.level * 4
    if (cur.gold >= price && cur.level < 4) {
      set({ phase: 'upgrading' })
      const [q, tx] = await Promise.all([quote(price), get().server?.swap ? swapTx(price) : null, wait(1200)])
      if (tx) log('swap', cur.ens, `swaps ${price} G on Uniswap v3: ${tx.weth} ETH → ${tx.usdc} USDC, sent from the guild treasury on Sepolia`, -price, `${EXPLORER}/tx/${tx.hash}`)
      else if (q) log('swap', cur.ens, `swaps ${price} G at the live Uniswap v3 price: ${q.weth} WETH → ${q.usdc} USDC (Sepolia block ${q.block})`, -price, q.link)
      else log('swap', cur.ens, `swaps ${price} G for ${(price * 0.98).toFixed(2)} GUILD (Uniswap unreachable, simulated quote)`, -price)
      sfx.upgrade()
      patch(second.agent, { gold: cur.gold - price, level: cur.level + 1, target: cur.home, thought: `Upgraded to level ${cur.level + 1}: faster and sharper.` })
      log('upgrade', cur.ens, `buys upgrade: level ${cur.level + 1} (${STAGES[cur.level]})`, price)
      say(second.agent, `Level ${cur.level + 1}!`, 2600)
      await wait(2600)
    }
    // the guild master and the judge grow with every job the guild completes
    for (const id of ['foreman', 'judge'] as AgentId[]) {
      const g = get().agents[id]
      if (g.level < 4) {
        patch(id, { level: g.level + 1 })
        log('upgrade', g.ens, id === 'foreman' ? `guild hall expands: level ${g.level + 1}` : `judge tower earns a new mark: level ${g.level + 1}`, 0)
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
    boardOpen: false, rentTotal: 0, works: [], server: null, reading: null,
    read: (w) => { sfx.click(); set({ reading: w }) },
    revenue: 0, cost: 0, ledger: [], coinBurst: 0, gate: 'closed', selected: null, running: false,
    select: (id) => { sfx.click(); set({ selected: id }) },
    openBoard: (open) => { sfx.click(); set({ boardOpen: open }) },
    setKind: (id, kind) => { sfx.click(); patch(id, { kind, thought: `Now playing as ${kind}.` }) },
    fund: (id) => { const a = get().agents[id]; sfx.coin(); patch(id, { funded: a.funded + 5 }); 
      if (!get().server?.escrow) return log('rent', 'you', `fund ${a.ens} with 5 G`, -5)
      void fundAgent(id === 'rival' ? 'raven' : id).then((f) => log('rent', 'you', f ? `stake 5 G (0.0005 ETH) behind ${a.ens} in the escrow contract` : `fund ${a.ens} with 5 G`, -5, f ? `${EXPLORER}/tx/${f.hash}` : undefined))
    },
    toggleRent: (id) => { const a = get().agents[id]; sfx.click(); patch(id, { rented: !a.rented }); log('rent', 'you', `${a.rented ? 'unlist' : 'list'} ${a.ens} for rent`) },
    postJob: (title) => {
      if (get().running) return
      void run(title?.trim() || TOPICS[get().jobNo % TOPICS.length])
    },
    tip: (id) => {
      const a = get().agents[id]
      sfx.coin()
      patch(id, { gold: a.gold + 1, mood: 'happy' })
      say(id, 'Thanks for the tip!', 2000)
      set((s) => ({ coinBurst: s.coinBurst + 1 }))
      log('payment', 'visitor', `tips ${a.ens} 1 G`, 1)
    },
  }
})

export const STAGES = ['Tent', 'Hut', 'Workshop', 'Tower']
