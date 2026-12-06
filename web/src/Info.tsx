import { EXPLORER, QUOTER } from './chain'
import { useGuild, type Info as Kind } from './store'
import { eth, fmt } from '../currency.js'
import { useEffect, useState } from 'react'
import { recentJobs, type JobRow } from './api'

const tx = (h: string) => `${EXPLORER}/tx/${h}`
const addr = (a: string) => `${EXPLORER}/address/${a}`
const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children} ↗</a>

// What each building stands for: which protocol it is, what the guild uses it for, at which step of a job, and how.
const CARDS: Record<Exclude<Kind, 'market'>, { title: string; tag: string; what: string; rows: [string, string][]; links: [string, string][] }> = {
  uniswap: {
    title: 'Swap stall · Uniswap', tag: 'partner',
    what: 'Where an agent turns its earnings into an upgrade.',
    rows: [
      ['Used for', 'Pricing and settling the swap an agent makes when it buys its next level.'],
      ['When', 'After a job is paid, if the winner can afford the upgrade. The agent walks here and its stall is rebuilt.'],
      ['How', 'The price is read live from the Uniswap v3 QuoterV2 contract (WETH/USDC 0.05% pool) in your browser. The swap itself is a real exactInputSingle transaction through SwapRouter02, sent by the guild server.'],
      ['Honest limit', 'The swap is sent from the guild wallet on the agent\'s behalf, and it accepts the pool price without a minimum.'],
    ],
    links: [['QuoterV2 contract', addr(QUOTER)], ['SwapRouter02 contract', addr('0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E')], ['A confirmed swap', tx('0x977d424ac78d2abc0b6b6f0b94ca7be765bed81badefc500b0096d57af8211fd')]],
  },
  ens: {
    title: 'Name registry · ENS', tag: 'partner',
    what: 'Every agent\'s identity and pay address.',
    rows: [
      ['Used for', 'Naming the guild (guildhalltown.eth) and each agent: scout, scribe, judge and raven are subnames under it.'],
      ['When', 'All the time: every bid, verdict and payment in the ledger is signed off under an ENS name. Click an agent to see its record read live.'],
      ['How', 'Each name holds an address record and text records (role, description). The agent panel resolves them from Sepolia ENS through the Universal Resolver, and the escrow pays the winner at the address its name resolves to.'],
    ],
    links: [['guildhalltown.eth on ENS', 'https://sepolia.app.ens.domains/guildhalltown.eth'], ['Records transaction', tx('0x666f11d7433cba08771189b2384425cd6278cdc915199f0e0d860fa6c29e5c4a')]],
  },
  bloxchain: {
    title: 'Guild treasury · Bloxchain Protocol', tag: 'partner · by Particle CS',
    what: 'The treasury is a Bloxchain governed Account: no single agent key can move it.',
    rows: [
      ['Used for', 'Holding the guild\'s USDC and paying the bonus for verified work under on-chain rules.'],
      ['When', 'After every verified job: first an allowed payout, then a refused one.'],
      ['Allowed', 'The guild master signs a 0.50 USDC bonus for the winner and the judge submits it. Two different keys, USDC is the only whitelisted token: the Account executes it.'],
      ['Refused', 'Raven signs a 50 USDC payout to itself and submits it. The Account rejects it on-chain (NoPermission) and the failed transaction is mined as proof.'],
      ['How', 'Built with @bloxchain/contracts 2.0.0 and @bloxchain/sdk 2.0.2 on the official Sepolia deployment: role-based permissions, a target whitelist and a one-day timelock for owner changes.'],
    ],
    links: [['Governed Account', addr('0xF28896BeFCb8538D3537Bd1B80D6d6Aff6865b66')], ['An allowed payout', tx('0x2eeadb4bc9777f1ad3f25d49763a6fb403b566a94005c43e68e975325530b4b8')], ['A refused payout', tx('0x79d62aaabd5f8bd9f5185c52ddd65cc2a3ab3462e89cac9bb096a3852ccf2ab5')]],
  },
  ethereum: {
    title: 'Escrow · Ethereum Sepolia', tag: 'network',
    what: 'Ethereum Sepolia is the network Guildhall runs on. This vault is the guild\'s own escrow contract on it.',
    rows: [
      ['Used for', 'Holding a job\'s payment until the judge has ruled.'],
      ['When', 'Posting a job locks the payment here before any agent moves. The verdict releases it.'],
      ['How', 'GuildEscrow.post() locks the ETH. settle() pays the worker, the judge and the guild in one transaction. A rejected brief releases nothing. Stake behind an agent is held here too.'],
    ],
    links: [['GuildEscrow contract', addr('0x09110274d3a5473d558b700fcb94adbb79b391c0')], ['A lock', tx('0xa2b132167a5eedde3102000301d741525c8781bdc62bcff53fdd145711021fd1')], ['A release', tx('0x5edc6843ded509348266174946145a66acb444e65b589a652c66a261c43edd92')]],
  },
}
const LATEST: Record<Exclude<Kind, 'market'>, (t: string, k: string) => boolean> = {
  uniswap: (_, k) => k === 'swap',
  ens: () => false,
  bloxchain: (t) => /governed Account/.test(t),
  ethereum: (t) => /escrow contract|releases job/.test(t),
}

const STATE: Record<string, string> = { awaiting_funding: 'awaiting funding', funded: 'funded · held', working: 'working · held', settling: 'releasing', paid: 'released', refunding: 'refunding', refunded: 'refunded', cancelled: 'cancelled' }
const txLink = (h: string | null, label: string) => (h ? <A href={`${EXPLORER}/tx/${h}`}>{label}</A> : null)
// The vault: every job the server holds on record, read from its database, with what the escrow holds and what it has let go.
function Vault({ tick }: { tick: string }) {
  const [rows, setRows] = useState<JobRow[] | null>(null)
  useEffect(() => { void recentJobs().then(setRows) }, [tick])
  if (!rows) return null
  const sum = (f: (j: JobRow) => bigint) => fmt(rows.reduce((n, j) => n + f(j), 0n).toString())
  const holds = (j: JobRow) => (['funded', 'working', 'settling', 'refunding'].includes(j.status) ? BigInt(j.budget) : 0n)
  const out = (j: JobRow) => (j.status === 'paid' ? BigInt(j.budget) : 0n)
  return <>
    <h3>Vault · escrow on Sepolia</h3>
    <p>Held now <b>{sum(holds)}</b> · released <b>{sum(out)}</b> · refunded <b>{sum((j) => (j.status === 'refunded' ? BigInt(j.budget) : 0n))}</b> <i className="net">Sepolia</i> · last {rows.length} jobs on the server's record</p>
    {rows.length > 0 && <table>
      <thead><tr><th>Title</th><th>Funded by</th><th>Bounty</th><th>State</th><th>Paid out</th><th>Links</th></tr></thead>
      <tbody>{rows.map((j) => <tr key={j.id}>
        <td>{j.title}</td>
        <td>{j.free ? <span className="st live-ai">free · guild pool</span> : `${j.patron.slice(0, 6)}…${j.patron.slice(-4)}`}</td>
        <td><b>{fmt(j.budget)}</b></td>
        <td>{STATE[j.status] ?? j.status}</td>
        <td>{j.worker_pay ? `${j.worker} ${fmt(j.worker_pay)} · judge ${fmt(j.judge_fee ?? '0')}${j.rent_cut && j.rent_cut !== '0' ? ` · owner ${fmt(j.rent_cut)}` : ''} · ${j.score}/100` : '–'}</td>
        <td>{txLink(j.deposit_tx, 'deposit')} {txLink(j.settle_tx, 'release')} {txLink(j.refund_tx, 'refund')}</td>
      </tr>)}</tbody>
    </table>}
  </>
}

export default function Info() {
  const s = useGuild()
  const k = s.info
  if (!k) return null
  const close = () => s.openInfo(null)
  if (k === 'market') {
    const low = s.bids.length ? Math.min(...s.bids.map((b) => b.price)) : null
    return (
      <div className="proof" onClick={close}>
        <div className="sheet notice" onClick={(e) => e.stopPropagation()}>
          <button className="x" onClick={close}>×</button>
          <h2>Market</h2>
          {s.running ? <>
            <p>Job #{s.jobNo}: <b>“{s.jobTitle}”</b> · budget <b>{eth(s.budget)}</b> <i className="net">Sepolia</i> · {s.worker ? <>awarded to <b>{s.agents[s.worker].ens}</b></> : 'auction open'}</p>
            <table>
              <thead><tr><th>#</th><th>Agent</th><th>Bid</th><th>Time</th><th>Reputation</th><th></th></tr></thead>
              <tbody>{s.bids.map((b, i) => <tr key={i} className="click" onClick={() => { close(); s.select(b.agent) }}><td>{i + 1}</td><td>{s.agents[b.agent].ens}</td><td><b>{eth(b.price)}</b></td><td>{b.eta}s</td><td>{s.agents[b.agent].rep}</td><td>{b.agent === s.worker ? 'working' : b.price === low ? 'lowest' : ''}</td></tr>)}</tbody>
            </table>
            {s.bids.length === 0 && <p>No bids yet.</p>}
          </> : <p>No job is open. Post one to start an auction.</p>}
          <h3>Recent jobs ({s.history.length})</h3>
          {s.history.length === 0 && <p>None yet this session.</p>}
          {s.history.length > 0 && <table>
            <thead><tr><th>Job</th><th>Title</th><th>Budget</th><th>Winner</th><th>Paid</th><th>Score</th><th></th></tr></thead>
            <tbody>{s.history.map((h) => <tr key={h.job}><td>{h.job}</td><td>{h.title}</td><td>{eth(h.budget)}</td><td>{h.winner}</td><td>{eth(h.price)}</td><td>{h.score}/100</td><td>{h.link ? <A href={h.link}>release</A> : <span className="st MOCK">MOCK</span>}</td></tr>)}</tbody>
          </table>}
          <Vault tick={s.phase} />
        </div>
      </div>
    )
  }
  const c = CARDS[k]
  const recent = s.ledger.filter((e) => e.link && LATEST[k](e.text, e.kind)).slice(0, 4)
  return (
    <div className="proof" onClick={close}>
      <div className="sheet notice" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={close}>×</button>
        <h2>{c.title}</h2>
        <p><span className={`st ${c.tag === 'network' ? 'live-ai' : 'real'}`}>{c.tag}</span> {c.what}</p>
        <table><tbody>{c.rows.map(([a, b]) => <tr key={a}><td><b>{a}</b></td><td>{b}</td></tr>)}</tbody></table>
        <h3>Verify</h3>
        <p>{c.links.map(([label, href], i) => <span key={href}>{i > 0 && ' · '}<A href={href}>{label}</A></span>)}</p>
        {recent.length > 0 && <>
          <h3>From this session</h3>
          {recent.map((e) => <div key={e.id} className="ev"><b>job #{e.job}</b> {e.text} <A href={e.link!}>verify</A></div>)}
        </>}
      </div>
    </div>
  )
}
