import { ensLink, ensRecord, type EnsRecord } from './chain'
import { useEffect, useState } from 'react'
import { NOUN, RULES, STAGES, useGuild, type Kind, type Work as Piece } from './store'
import type { JobType } from './api'
import { useDeployContract, usePublicClient } from 'wagmi'
import type { Abi } from 'viem'
import { EXPLORER } from './chain'
import { toggleMusic } from './sound'
import { useSky } from './sky'

const WX = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', fog: 'Fog' }
import { theme } from './themes'
import { CURRENCY, STEP, eth } from '../currency.js'
import Info from './Info'
import Work, { useWork } from './Work'
import { currentJob } from './api'
import { ALLOWED, WalletBar, useWallet } from './Wallet'
import { useConnectModal, useChainModal } from '@rainbow-me/rainbowkit'

// every amount on screen goes through this: the real ETH value with its network tag
export const Eth = ({ v }: { v: number }) => <span className="eth">{eth(v)}<i className="net">{CURRENCY.network}</i></span>

const PHASE: Record<string, string> = {
  idle: 'Town is quiet. Post a job.',
  funding: 'Awaiting funding: locking the bounty in escrow',
  bidding: 'Live auction in the square',
  review: 'Peer review: attacks and helps',
  upgrading: 'Buying an upgrade',
  ...theme.text,
}

const TYPES: { id: JobType; label: string; hint: string }[] = [
  { id: 'brief', label: 'Brief', hint: 'Describe a research brief…' },
  { id: 'website', label: 'Website', hint: 'Describe a website, e.g. landing page for a bike shop…' },
  { id: 'code', label: 'Code', hint: 'Describe a script or a contract, e.g. tip jar contract…' },
  { id: 'logo', label: 'Logo', hint: 'Describe a logo, e.g. logo for a coffee roastery…' },
]

// A compiled contract goes to Sepolia from the visitor's own wallet: the wallet signs, the server never holds a key for it.
function Deploy({ w, guard }: { w: Piece; guard: (run: () => void) => void }) {
  const done = useGuild((s) => s.deployed)
  const { deployContractAsync } = useDeployContract()
  const chain = usePublicClient({ chainId: ALLOWED[0] })
  const [state, setState] = useState<'idle' | 'sign' | 'mining'>('idle')
  const [err, setErr] = useState('')
  if (w.deployed) return (
    <div className="deployed">
      <b>{w.name} is live on Sepolia</b>
      <div><code>{w.deployed.address}</code></div>
      <a href={`${EXPLORER}/address/${w.deployed.address}`} target="_blank" rel="noreferrer">contract on Etherscan ↗</a> · <a href={`${EXPLORER}/tx/${w.deployed.tx}`} target="_blank" rel="noreferrer">deploy tx ↗</a>
    </div>
  )
  const go = async () => {
    setErr(''); setState('sign')
    try {
      const tx = await deployContractAsync({ abi: w.abi as Abi, bytecode: w.bytecode!, chainId: ALLOWED[0] })
      setState('mining')
      const r = await chain!.waitForTransactionReceipt({ hash: tx })
      if (r.status !== 'success' || !r.contractAddress) throw new Error('the deploy transaction reverted')
      done(w.id, { address: r.contractAddress, tx, by: r.from })
    } catch (e) { setErr((e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? 'deploy failed') }
    setState('idle')
  }
  return (
    <div className="deployed">
      <button className="primary" disabled={state !== 'idle'} onClick={() => guard(() => void go())}>{state === 'sign' ? 'Confirm in your wallet…' : state === 'mining' ? 'Waiting for Sepolia…' : `Deploy ${w.name} to Sepolia from your wallet`}</button>
      <div className="by">Your wallet signs and pays the gas. The guild never sees a key.</div>
      {err && <div className="err">{err}</div>}
    </div>
  )
}

// One piece of agent work. Whatever an agent wrote is shown as escaped text; a website also runs in a locked-down frame
// (no scripts, no forms, no access to this page) so the visitor can see it without trusting it.
function Reader({ w, guard }: { w: Piece; guard: (run: () => void) => void }) {
  const [tab, setTab] = useState<'preview' | 'code'>('preview')
  const type = w.type ?? 'brief'
  return <>
    {type === 'website' && <>
      <div className="tabs"><button className={tab === 'preview' ? 'on' : ''} onClick={() => setTab('preview')}>Live preview</button><button className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>Code</button></div>
      {tab === 'preview' ? <iframe className="site" title={`${w.agent}'s website`} sandbox="" referrerPolicy="no-referrer" srcDoc={w.brief} /> : <pre className="code">{w.brief}</pre>}
    </>}
    {type === 'code' && <>
      <div className="by">{w.lang === 'solidity' ? `Solidity contract ${w.name ?? ''}` : 'JavaScript, run by the guild server in a sandbox'}</div>
      <pre className="code">{w.brief}</pre>
      <div className="by"><b>{w.lang === 'solidity' ? 'Compiler output' : 'Test output'}</b> · {w.ok ? 'passed' : 'failed'}</div>
      <pre className={w.ok ? 'code out ok' : 'code out no'}>{w.output || '(no output)'}</pre>
      {w.lang === 'solidity' && w.ok && w.bytecode && w.abi && <Deploy w={w} guard={guard} />}
    </>}
    {type === 'logo' && <>
      {w.image ? <img className="logo" src={w.image} alt={`Logo for ${w.title}`} /> : <div className="err">no image came back</div>}
      <div className="by">prompt: {w.brief}</div>
    </>}
    {type === 'brief' && <pre>{w.brief}</pre>}
  </>
}

// what the chain says about this name, read live from ENS on Sepolia
function EnsLine({ name }: { name: string }) {
  const [rec, setRec] = useState<EnsRecord | null | undefined>(undefined)
  useEffect(() => { let on = true; setRec(undefined); ensRecord(name).then((r) => on && setRec(r)); return () => { on = false } }, [name])
  if (rec === undefined) return <div className="chain">reading ENS on Sepolia…</div>
  if (!rec || !rec.address) return <div className="chain">ENS record not reachable right now</div>
  return (
    <div className="chain">
      <b>on-chain ENS</b> · {rec.role} · {rec.address.slice(0, 6)}…{rec.address.slice(-4)} <a href={ensLink(name)} target="_blank" rel="noreferrer">verify ↗</a>
      {rec.description && <div>{rec.description}</div>}
    </div>
  )
}

export default function Hud({ onProof }: { onProof: () => void }) {
  const s = useGuild()
  const w = useWallet()
  const { openConnectModal } = useConnectModal()
  const work = useWork()
  const { openChainModal } = useChainModal()
  // money actions need a connected wallet on Sepolia; watching does not
  const lo = s.server?.minBounty ? Number(BigInt(s.server.minBounty) / STEP) : 20, hi = s.server?.maxBounty ? Number(BigInt(s.server.maxBounty) / STEP) : 60
  const [bounty, setBounty] = useState('0.0025')
  const steps = Math.max(lo, Math.min(hi, Math.round((Number(bounty) || 0) * 1e4)))
  const post = (free: boolean) => { s.postJob(title, steps, free, type); setTitle('') }
  const guard = (run: () => void) => { if (w.ready) run(); else if (w.wrong) openChainModal?.(); else openConnectModal?.() }
  const [title, setTitle] = useState('')
  const [type, setType] = useState<JobType>('brief')
  const [music, setMusic] = useState(false)
  const [tab, setTab] = useState<'talk' | 'ledger'>('talk')
  const [msg, setMsg] = useState('')
  const { part, weather, skip, cycle, gust } = useSky()
  const [, force] = useState(0)
  useEffect(() => { const i = setInterval(() => force((n) => n + 1), 400); return () => clearInterval(i) }, [])
  const profit = s.revenue - s.cost
  const margin = s.revenue ? Math.round((profit / s.revenue) * 100) : 0
  const sel = s.selected ? s.agents[s.selected] : null
  const board = Object.values(s.agents).filter((a) => a.id !== 'foreman').sort((a, b) => b.points - a.points || b.gold - a.gold)
  return (
    <div className="hud">
      <div className="panel meter">
        <div className="brand">GUILDHALL</div>
        <div className={`profit ${profit > 0 ? 'up' : ''}`} style={{ fontSize: Math.min(64, Math.round(330 / (eth(profit).length + 1))) }}>{profit >= 0 ? '+' : ''}<Eth v={profit} /></div>
        <div className="sub">profit · margin {margin}%</div>
        <div className="row"><span>Revenue</span><b><Eth v={s.revenue} /></b></div>
        <div className="row"><span>Cost</span><b><Eth v={s.cost} /></b></div>
        <div className="row"><span>Jobs done</span><b>{s.agents.foreman.jobs}</b></div>
        <div className="row"><span>Rental income</span><b><Eth v={s.rentTotal} /></b></div>
        <div className="sim">{!s.server && !s.offline ? 'reaching the guild server…' : <>{s.server?.ai ? 'live AI agents' : 'MOCK: scripted agents'} · {s.server?.swap ? 'real swaps on Sepolia' : 'MOCK swaps'} · see Proof</>}</div>
      </div>

      <WalletBar />
      <div className="panel top">
        <div className={`phase ${s.phase}`}>{PHASE[s.phase]}</div>
        {s.jobTitle && s.phase !== 'idle' && <div className="job">#{s.jobNo} “{s.jobTitle}” · <Eth v={s.budget} /></div>}
        {s.works.filter((w) => w.job === s.jobNo).length > 0 && (
          <div className="works">{s.works.filter((w) => w.job === s.jobNo).reverse().map((w) => (
            <button key={w.id} className={w.passed ? 'work ok' : 'work no'} onClick={() => s.read(w)}>
              {w.agent.split('.')[0]}'s {NOUN[w.type ?? 'brief']} · <b>{w.score}/100</b> {w.passed ? '✓' : '✗'} · {w.deployed ? 'deployed' : 'open'}
            </button>
          ))}</div>
        )}
        {s.jobNo > 0 && currentJob() && <button className="work" onClick={() => work.open({ job: currentJob() })}>See what every agent did ›</button>}
        {s.bids.length > 0 && (
          <div className="bids">{s.bids.map((b) => (
            <span key={b.agent} className={s.worker === b.agent ? 'bid win' : 'bid'}>
              {s.agents[b.agent].ens.split('.')[0]} <b><Eth v={b.price} /></b> · {b.eta}s
            </span>
          ))}</div>
        )}
      </div>

      <div className="panel board">
        <h4 className="click" onClick={() => s.openBoard(true)}>Leaderboard ›</h4>
        {board.map((a, i) => (
          <div key={a.id} className="row click" onClick={() => s.select(a.id)}>
            <span><i style={{ background: a.color }} />{i + 1}. {a.ens.split('.')[0]}</span>
            <b>{a.points} pts · {eth(a.gold)}</b>
          </div>
        ))}
        <div className="btns">
          <button onClick={() => setMusic(toggleMusic())}>{music ? '♪ Music on' : '♪ Music off'}</button>
          <button title="What every agent did, job by job" onClick={() => work.open({})}>Work</button>
          <button onClick={onProof}>Proof</button>
          <button title="Skip to the next time of day" onClick={skip}>{part}</button>
          <button title="Change the weather" onClick={cycle}>{WX[weather]}</button>
          <button title="Send a gust of wind" onClick={gust}>Wind</button>
        </div>
      </div>

      <div className="panel post">
        <div className="kinds types">{TYPES.filter((t) => t.id === 'brief' || !s.server || s.server.kinds?.includes(t.id)).map((t) => <button key={t.id} className={type === t.id ? 'on' : ''} disabled={s.running} onClick={() => setType(t.id)}>{t.label}</button>)}</div>
        <input value={title} maxLength={80} placeholder={TYPES.find((t) => t.id === type)!.hint} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !s.running && guard(() => post(false))} />
        <label className="bounty" title={`Bounty, ${eth(lo)} to ${eth(hi)}`}><input type="number" min={lo / 1e4} max={hi / 1e4} step={0.0001} value={bounty} disabled={s.running} onChange={(e) => setBounty(e.target.value)} /> ETH <i className="net">{CURRENCY.network}</i></label>
        {s.running
          ? (s.ticket && s.ticket.status !== 'working' && ['funding', 'posted', 'bidding'].includes(s.phase)
            ? <button className="primary" onClick={() => s.cancel()}>{s.ticket.free ? 'Cancel job' : 'Cancel and refund'}</button>
            : <button className="primary" disabled>Job in progress…</button>)
          : <>
            <button className="primary" onClick={() => guard(() => post(false))}>{w.ready ? `Fund ${eth(steps)} and post` : w.wrong ? 'Switch to Sepolia' : 'Connect to fund a job'}</button>
            <button className="free" title="No wallet needed: the guild's own pool locks the bounty in the escrow" onClick={() => post(true)}>Free job <i className="net">guild pool</i></button>
          </>}
      </div>

      <div className="panel feed">
        <div className="tabs">
          <button className={tab === 'talk' ? 'on' : ''} onClick={() => setTab('talk')}>Town talk</button>
          <button className={tab === 'ledger' ? 'on' : ''} onClick={() => setTab('ledger')}>Ledger</button>
        </div>
        {tab === 'talk' && <>
          {s.talkLog.length === 0 && <div className="empty">Quiet. Post a job, or click an agent and talk to it.</div>}
          {s.talkLog.slice(0, 9).map((l) => (
            <div key={l.id} className="ev say click" onClick={() => l.who !== 'you' && s.select(l.who)}><b>{l.who === 'foreman' ? 'guild master' : l.who === 'you' ? 'you' : s.agents[l.who].ens.split('.')[0]}</b> {l.text}{l.live && <i className="dot" title="written live by the model" />}</div>
          ))}
        </>}
        {tab === 'ledger' && <>
          {s.ledger.length === 0 && <div className="empty">No events yet.</div>}
          {s.ledger.slice(0, 9).map((e) => (
            <div key={e.id} className={`ev ${e.kind}`}><b>{e.actor}</b> {e.text}</div>
          ))}
        </>}
      </div>

      {s.reading && (
        <div className="proof" onClick={() => s.read(null)}>
          <div className={`sheet brief ${s.reading.type ?? ''}`} onClick={(e) => e.stopPropagation()}>
            <button className="x" onClick={() => s.read(null)}>×</button>
            <h2>“{s.reading.title}”</h2>
            <p className="by">made by <b>{s.reading.agent}</b> · job #{s.reading.job} · <span className="st live-ai">live AI · {s.reading.model}</span></p>
            <Reader key={s.reading.id} w={s.reading} guard={guard} />
            <div className={s.reading.passed ? 'verdict ok' : 'verdict no'}>
              <b>judge.guildhalltown.eth: {s.reading.passed ? 'VERIFIED' : 'REJECTED'} · {s.reading.score}/100</b>
              <div>{s.reading.reason}</div>
            </div>
          </div>
        </div>
      )}

      {s.info && <Info />}
      {work.at && <Work />}
      {s.boardOpen && (
        <div className="proof" onClick={() => s.openBoard(false)}>
          <div className="sheet notice" onClick={(e) => e.stopPropagation()}>
            <button className="x" onClick={() => s.openBoard(false)}>×</button>
            <h2>Leaderboard</h2>
            <p>Top agent: <b>{board[0].ens}</b> ({board[0].kind}) with <b>{board[0].points} pts</b>. Points are scored in your browser from the judge's rulings; they are not money.</p>
            <table>
              <thead><tr><th>#</th><th>Agent</th><th>Type</th><th>Points</th><th>Attacks upheld</th><th>Helps accepted</th><th>Builds</th><th>Rent</th></tr></thead>
              <tbody>{board.filter((a) => a.id !== 'judge').map((a, i) => {
                const n = (t: string) => `${a.contrib.filter((c) => c.type === t && c.ok).length}/${a.contrib.filter((c) => c.type === t).length}`
                return <tr key={a.id} className="click" onClick={() => { s.openBoard(false); s.select(a.id) }}><td>{i + 1}</td><td>{a.ens}</td><td>{a.kind}</td><td><b>{a.points}</b></td><td>{n('attack')}</td><td>{n('help')}</td><td>{a.contrib.filter((c) => c.type === 'build' && c.ok).length}</td><td>{a.rented ? eth(a.rentIncome) : '-'}</td></tr>
              })}</tbody>
            </table>
            <h3>{board[0].ens.split('.')[0]}'s contributions</h3>
            {board[0].contrib.length === 0 && <p>None yet. Post a job.</p>}
            {board[0].contrib.slice(0, 8).map((c, i) => <div key={i} className="ev"><b>job #{c.job} · {c.type} {c.ok ? '✓' : '✗'}</b> {c.text} <b>({c.points > 0 ? '+' : ''}{c.points})</b></div>)}
          </div>
        </div>
      )}

      {sel && (
        <div className="panel card">
          <button className="x" onClick={() => s.select(null)}>×</button>
          <div className="ens">{sel.ens}</div>
          <EnsLine name={sel.ens} />
          <div className="sub">{sel.role} · {sel.id === 'foreman' ? 'Guild hall' : sel.id === 'judge' ? 'Judge tower' : STAGES[sel.level - 1]} · level {sel.level}</div>
          <div className="row"><span>Earnings</span><b><Eth v={sel.gold} /></b></div>
          <div className="row"><span>Reputation</span><b>{sel.rep}</b></div>
          <div className="row"><span>Jobs</span><b>{sel.jobs}</b></div>
          <div className="row"><span>Share price</span><b><Eth v={Math.round(100 + sel.gold * 5 + sel.rep)} /> <i className="net mock">MOCK</i></b></div>
          {sel.id !== 'foreman' && sel.id !== 'judge' && <>
            <div className="row"><span>Points</span><b>{sel.points}{sel.kind === 'helper' ? ` · x${sel.mult}` : ''}</b></div>
            <div className="kinds">{(['attacker', 'builder', 'helper'] as Kind[]).map((k) => <button key={k} className={sel.kind === k ? 'on' : ''} disabled={s.running} onClick={() => s.setKind(sel.id, k)}>{k}</button>)}</div>
            <div className="sub">{RULES[sel.kind].blurb}</div>
            <div className="row"><span>Funded</span><b><Eth v={sel.funded} /></b></div>
            <div className="row"><span>Rental income</span><b><Eth v={sel.rentIncome} /></b></div>
            <div className="kinds"><button onClick={() => guard(() => s.fund(sel.id))}>Fund {eth(5)}</button><button className={sel.rented ? 'on' : ''} onClick={() => guard(() => s.toggleRent(sel.id))}>{sel.rented ? 'Listed for rent' : 'Rent out'}</button></div>
          </>}
          <button className="work" onClick={() => work.open({ agent: sel.id === 'rival' ? 'raven' : sel.id === 'foreman' ? 'guildmaster' : sel.id })}>All work by {sel.id === 'foreman' ? 'the guild master' : sel.ens.split('.')[0]} ›</button>
          <div className="thought">“{sel.thought}”</div>
          <div className="chat">
            {(s.chats[sel.id] ?? []).slice(-6).map((l) => <div key={l.id} className={l.who === 'you' ? 'me' : 'them'}>{l.text}</div>)}
            {s.typing === sel.id && <div className="them dots">…</div>}
          </div>
          <form className="ask" onSubmit={(e) => { e.preventDefault(); s.ask(sel.id, msg); setMsg('') }}>
            <input value={msg} maxLength={200} placeholder={`Ask ${sel.id === 'foreman' ? 'the guild master' : sel.ens.split('.')[0]} anything…`} onChange={(e) => setMsg(e.target.value)} />
            <button className="primary" disabled={!msg.trim() || !!s.typing}>Send</button>
          </form>
          <button onClick={() => guard(() => s.tip(sel.id))}>Tip {eth(1)}</button>
        </div>
      )}
    </div>
  )
}
