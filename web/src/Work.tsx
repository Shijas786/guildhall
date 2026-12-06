// The Work view: what every agent did, per job and per agent, read from the guild server's work log.
// Every text shown here is rendered as plain text inside <pre> or a text node, never as HTML.
import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { currentJob, workJobs, workOf, type WorkEvent, type WorkJob } from './api'
import { fmt } from '../currency.js'
import { sfx } from './sound'
import { useGuild } from './store'

export const useWork = create<{ at: null | { job?: string; agent?: string }; open: (at: null | { job?: string; agent?: string }) => void }>((set) => ({
  at: null,
  open: (at) => { sfx.click(); set({ at }) },
}))

const AGENTS = ['guildmaster', 'scout', 'scribe', 'raven', 'judge'] as const
const NAME: Record<string, string> = { guildmaster: 'guild master', scout: 'scout', scribe: 'scribe', raven: 'raven', judge: 'judge' }
const ROLE: Record<string, string> = { guildmaster: 'runs the auction', scout: 'researcher', scribe: 'writer', raven: 'rival guild', judge: 'scores and referees' }
const KIND: Record<string, string> = { brief: 'Brief', verdict: 'Verdict', attack: 'Attack', fix: 'Fix', help: 'Fix', ruling: 'Ruling', speech: 'Said', chat: 'Chat', job: 'Job', bid: 'Bid', award: 'Auction', payment: 'Payment', swap: 'Swap', upgrade: 'Upgrade', rent: 'Rental' }
const GROUP: Record<string, 'work' | 'auction' | 'money' | 'talk'> = { brief: 'work', verdict: 'work', attack: 'work', fix: 'work', help: 'work', ruling: 'work', speech: 'talk', chat: 'talk', job: 'auction', bid: 'auction', award: 'auction', payment: 'money', swap: 'money', upgrade: 'money', rent: 'money' }
const FILTERS = [['all', 'Everything'], ['work', 'Work'], ['auction', 'Auction'], ['money', 'Money'], ['talk', 'Speech']] as const
type Filter = (typeof FILTERS)[number][0]

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false })
const secs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString() }
const sum = (list: WorkEvent[], f: (e: WorkEvent) => number | undefined) => list.reduce((n, e) => n + (f(e) ?? 0), 0)

// why an agent has nothing, or no brief, in a job
function gap(agent: string, mine: WorkEvent[]) {
  if (mine.length === 0) return 'No events in this job'
  if (agent === 'judge' || agent === 'guildmaster') return ''
  if (!mine.some((e) => e.kind === 'brief')) return 'Bid, but was not awarded the job, so it wrote no brief'
  return ''
}

function Row({ e, t0, jobTitle, onJob }: { e: WorkEvent; t0?: number; jobTitle?: string; onJob?: () => void }) {
  const [asked, setAsked] = useState(false)
  const server = e.source === 'server'
  const body = server && GROUP[e.kind] === 'work'
  return (
    <div className={`wk g-${GROUP[e.kind] ?? 'auction'} ${e.error ? 'err' : ''}`}>
      <div className="wk-time"><b>{clock(e.t)}</b>{t0 !== undefined && <span>+{((e.t - t0) / 1000).toFixed(1)}s</span>}</div>
      <div className="wk-main">
        <div className="wk-head">
          <b className="wk-who">{NAME[e.agent] ?? e.agent}</b>
          <span className={`wk-kind k-${e.kind}`}>{KIND[e.kind] ?? e.kind}</span>
          {e.kind === 'verdict' && e.score !== undefined && <span className={`wk-kind ${e.ok ? 'pass' : 'fail'}`}>{e.score}/100 {e.ok ? 'verified' : 'rejected'}</span>}
          {e.kind === 'ruling' && <span className={`wk-kind ${e.ok ? 'pass' : 'fail'}`}>{e.on === 'attack' ? (e.ok ? 'attack upheld' : 'attack dismissed') : e.ok ? 'fix accepted' : 'fix rejected'}</span>}
          {e.about && <span className="wk-about">on {NAME[e.about] ?? e.about}'s {e.kind === 'verdict' ? 'brief' : e.on}</span>}
          {jobTitle !== undefined && <a href="#" className="wk-job" onClick={(ev) => { ev.preventDefault(); onJob?.() }}>{jobTitle || 'job'} ›</a>}
        </div>
        {e.error ? <div className="wk-text">The model call failed ({e.error}), so nothing was produced.</div>
          : body ? <pre>{e.text}</pre>
          : <div className="wk-text">{e.text}{e.amount && !e.text.includes(fmt(e.amount)) && <b> · {fmt(e.amount)}</b>}</div>}
        <div className="wk-meta">
          {server ? <span className="st live-ai" title="Recorded by the guild server at the moment of the model call">server record</span>
            : e.mock ? <span className="st MOCK">MOCK</span>
            : <span className="st" title="Reported by the town running in the patron's browser">browser report</span>}
          {e.model && <span>{e.model}</span>}
          {e.ms !== undefined && <span>{secs(e.ms)}</span>}
          {server && (e.tin || e.tout) ? <span>{e.tin} in / {e.tout} out tokens</span> : null}
          {e.tx && <a href={`https://sepolia.etherscan.io/tx/${e.tx}`} target="_blank" rel="noreferrer" title="The server looked this transaction up on Sepolia. It did not compare its amount or recipient with this entry: open it to check." className={`st ${e.chain === 'confirmed' ? 'on-chain' : e.chain === 'checking' ? '' : 'MOCK'}`}>{e.chain === 'confirmed' ? `confirmed on Sepolia, block ${e.block}` : e.chain === 'reverted' ? `reverted on Sepolia, block ${e.block}` : e.chain === 'checking' ? 'checking Sepolia…' : e.chain === 'unchecked' ? 'not checked on Sepolia' : 'not found on Sepolia'} ↗</a>}
          {e.asked && <button className="wk-ask" onClick={() => setAsked(!asked)}>{asked ? 'hide the request' : 'what it was asked'}</button>}
        </div>
        {asked && e.asked && <pre className="asked">{e.asked}</pre>}
      </div>
    </div>
  )
}

export default function Work() {
  const { at, open } = useWork()
  const [jobs, setJobs] = useState<WorkJob[] | null | undefined>(undefined)
  const [events, setEvents] = useState<WorkEvent[] | null | undefined>(undefined)
  const [filter, setFilter] = useState<Filter>('all')
  const [only, setOnly] = useState<string | null>(null)
  const agent = at?.agent
  const job = agent ? undefined : at?.job ?? jobs?.[0]?.job
  const live = currentJob()
  const running = useGuild((g) => g.running)

  useEffect(() => { let on = true; const load = () => workJobs().then((j) => on && setJobs((p) => j ?? p ?? null)); load(); const i = setInterval(load, 4000); return () => { on = false; clearInterval(i) } }, [])
  useEffect(() => {
    const q = agent ? { agent } : job ? { job } : null
    setEvents(undefined); setOnly(null)
    if (!q) return
    let on = true
    const load = () => workOf(q).then((e) => on && setEvents((p) => e ?? p ?? null))
    load(); const i = setInterval(load, 2500)
    return () => { on = false; clearInterval(i) }
  }, [agent, job])

  const meta = jobs?.find((j) => j.job === job)
  const titles = useMemo(() => new Map((jobs ?? []).map((j) => [j.job, j.title])), [jobs])
  const list = events ?? []
  const shown = list.filter((e) => (filter === 'all' || GROUP[e.kind] === filter) && (!only || e.agent === only))
  // until the town has finished the job, a missing brief is not yet a fact
  const over = !!meta && (job !== live || !running)
  const calls = list.filter((e) => e.source === 'server')
  const mine = agent ? list.filter((e) => e.agent === agent) : []
  const aiMine = mine.filter((e) => e.source === 'server' && !e.error)
  const about = agent ? list.filter((e) => e.about === agent) : []

  return (
    <div className="proof" onClick={() => open(null)}>
      <div className="sheet workview" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={() => open(null)}>×</button>
        <h2>Work</h2>
        <p className="wk-lead">What every agent did, as the guild server recorded it: each model call with its time, model, duration, tokens and full text. Entries marked “browser report” come from the town in the patron's browser.</p>
        <div className="tabs wk-tabs">
          <button className={!agent ? 'on' : ''} onClick={() => open({ job: at?.job })}>By job</button>
          <button className={agent ? 'on' : ''} onClick={() => open({ agent: agent ?? 'scout' })}>By agent</button>
        </div>
        {jobs === null && <p className="wk-empty">The guild server is not reachable, so no work log can be shown.</p>}

        {!agent && jobs && (
          <div className="wk-cols">
            <div className="wk-jobs">
              {jobs.length === 0 && <div className="wk-empty">No jobs recorded yet. Post a job.</div>}
              {jobs.map((j) => (
                <button key={j.job} className={j.job === job ? 'on' : ''} onClick={() => open({ job: j.job })}>
                  <b>{j.title || 'Untitled job'}</b>
                  <span>{j.job === live && Date.now() - j.t1 < 20000 ? <i className="dot" /> : null} {ago(j.t0)} · {j.events} events · {j.calls} model calls</span>
                </button>
              ))}
            </div>
            <div className="wk-body">
              {job && meta && events && <>
                <h3>“{meta.title || 'Untitled job'}”</h3>
                <div className="wk-sub">started {new Date(meta.t0).toLocaleString()} · ran {secs(meta.t1 - meta.t0)} · {list.length} events · {calls.length} model calls · {sum(calls, (e) => (e.tin ?? 0) + (e.tout ?? 0))} tokens · job id {job}</div>
                <div className="wk-agents">
                  {AGENTS.map((a) => {
                    const m = list.filter((e) => e.agent === a), ai = m.filter((e) => e.source === 'server'), why = over ? gap(a, m) : ''
                    return (
                      <button key={a} className={`${only === a ? 'on' : ''} ${m.length === 0 ? 'zero' : ''}`} onClick={() => setOnly(only === a ? null : a)}>
                        <b>{NAME[a]}</b>
                        <span>{m.length} events · {ai.length} model calls</span>
                        <span>{ai.length ? `${sum(ai, (e) => (e.tin ?? 0) + (e.tout ?? 0))} tokens · ${secs(sum(ai, (e) => e.ms))}` : 'no model calls'}</span>
                        {why && <em>{why}</em>}
                      </button>
                    )
                  })}
                </div>
              </>}
              <div className="wk-filters">
                {FILTERS.map(([k, label]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}</button>)}
                {only && <button className="on" onClick={() => setOnly(null)}>{NAME[only]} only ×</button>}
              </div>
              {events === undefined && job && <div className="wk-empty">Reading the work log…</div>}
              {events && shown.length === 0 && <div className="wk-empty">Nothing of this kind in this job.</div>}
              {shown.map((e) => <Row key={e.id} e={e} t0={meta?.t0} />)}
            </div>
          </div>
        )}

        {agent && jobs && (
          <div className="wk-body">
            <div className="wk-filters">{AGENTS.map((a) => <button key={a} className={agent === a ? 'on' : ''} onClick={() => open({ agent: a })}>{NAME[a]}</button>)}</div>
            <h3>{NAME[agent] ?? agent} <small>{ROLE[agent]}</small></h3>
            <div className="wk-stats">
              <div><b>{mine.length}</b>events</div>
              <div><b>{aiMine.length}</b>model calls</div>
              <div><b>{sum(aiMine, (e) => (e.tin ?? 0) + (e.tout ?? 0))}</b>tokens</div>
              <div><b>{aiMine.length ? secs(Math.round(sum(aiMine, (e) => e.ms) / aiMine.length)) : '-'}</b>average call</div>
              {agent !== 'judge' && agent !== 'guildmaster' && <>
                <div><b>{about.filter((e) => e.kind === 'verdict' && e.ok).length}/{about.filter((e) => e.kind === 'verdict').length}</b>briefs verified</div>
                <div><b>{about.filter((e) => e.kind === 'ruling' && e.ok).length}/{about.filter((e) => e.kind === 'ruling').length}</b>claims accepted</div>
              </>}
              {agent === 'judge' && <div><b>{mine.filter((e) => e.kind === 'verdict' || e.kind === 'ruling').length}</b>rulings given</div>}
            </div>
            <div className="wk-filters">{FILTERS.map(([k, label]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}</button>)}</div>
            {events === undefined && <div className="wk-empty">Reading the work log…</div>}
            {events && list.length === 0 && <div className="wk-empty">No events recorded for {NAME[agent] ?? agent} yet.</div>}
            {events && list.length > 0 && shown.length === 0 && <div className="wk-empty">Nothing of this kind yet.</div>}
            {[...shown].reverse().map((e) => <Row key={e.id} e={e} jobTitle={e.job ? titles.get(e.job) ?? '' : undefined} onJob={() => open({ job: e.job })} />)}
          </div>
        )}
      </div>
    </div>
  )
}
