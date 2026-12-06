// The work log: every model call the server makes for an agent (with its timing, model and tokens, measured here)
// and every town event the browser reports, kept per job in an append-only file so it survives a reload or a restart.
import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = process.env.DATA_DIR || join(import.meta.dirname, 'data')
const FILE = join(DIR, 'worklog.jsonl')
const MAX = 6000
const events = []
const byId = new Map()
let seq = 0

// the file holds the same capped set as memory: it is rewritten (to a temporary file, then swapped in) whenever old events are dropped
const compact = () => { writeFileSync(FILE + '.tmp', events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '')); renameSync(FILE + '.tmp', FILE) }
const add = (e) => { events.push(e); byId.set(e.id, e); if (e.id > seq) seq = e.id }
try {
  mkdirSync(DIR, { recursive: true })
  if (existsSync(FILE)) {
    for (const line of readFileSync(FILE, 'utf8').split('\n')) {
      if (!line) continue
      try { const e = JSON.parse(line); if (e.u) Object.assign(byId.get(e.u) ?? {}, e.p); else add(e) } catch { /* a torn last line is skipped */ }
    }
    if (events.length > MAX) { for (const e of events.splice(0, events.length - MAX)) byId.delete(e.id) }
    compact()
  }
} catch (e) { console.error('worklog', e.message) }
const save = (o) => { try { appendFileSync(FILE, JSON.stringify(o) + '\n') } catch (e) { console.error('worklog', e.message) } }

// one name per agent, whatever the caller calls it
export const who = (x) => {
  const s = String(x ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40)
  if (s === 'guildhalltown.eth' || s === 'foreman' || s === 'guild master') return 'guildmaster'
  const n = s.replace(/\.guildhalltown\.eth$/, '')
  return n === 'rival' ? 'raven' : n
}
export const jobKey = (x) => (/^[a-z0-9-]{6,40}$/.test(String(x ?? '')) ? String(x) : '')

export function record(e) {
  const ev = { id: ++seq, t: Date.now(), ...e }
  add(ev); save(ev)
  if (events.length > MAX * 1.2) {
    for (const old of events.splice(0, events.length - MAX)) byId.delete(old.id)
    try { compact() } catch (e) { console.error('worklog', e.message) }
  }
  return ev
}
export function update(id, p) {
  const ev = byId.get(id)
  if (ev) { Object.assign(ev, p); save({ u: id, p }) }
}

// token counts for the model calls made inside one request
export const meter = new AsyncLocalStorage()
export const count = (tin, tout) => { const m = meter.getStore(); if (m) { m.tin += Number(tin) || 0; m.tout += Number(tout) || 0 } }

export const ofJob = (job) => events.filter((e) => e.job === job)
export const ofAgent = (agent, limit = 300) => events.filter((e) => e.agent === agent || e.about === agent).slice(-limit)
export function jobs(limit = 30) {
  const map = new Map()
  for (const e of events) {
    if (!e.job) continue
    let j = map.get(e.job)
    if (!j) map.set(e.job, (j = { job: e.job, title: '', t0: e.t, t1: e.t, events: 0, calls: 0 }))
    if (e.title && !j.title) j.title = e.title
    j.t1 = e.t; j.events++
    if (e.source === 'server') j.calls++
  }
  return [...map.values()].sort((a, b) => b.t0 - a.t0).slice(0, limit)
}
