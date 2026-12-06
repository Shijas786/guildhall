import { useGuild } from './store'

const CLAIMS = [
  ['Auction, bids, judge verdicts and reassignment', 'Runs live in your browser from a deterministic agent script', 'simulated'],
  ['Payments in and out (G = guild coin, priced at 0.0001 Sepolia ETH)', 'In-browser ledger only; no transaction is sent yet', 'simulated'],
  ['Upgrade swap price', 'Read live from the Uniswap v3 QuoterV2 contract on Sepolia (WETH/USDC 0.05% pool) at the moment of the swap', 'on-chain read'],
  ['Upgrade swap settlement', 'No swap transaction is sent yet; balances change in the browser only', 'simulated'],
  ['ENS names on agents', 'Display labels; the names are not registered yet', 'simulated'],
  ['Agent work product and judge scores', 'Scripted outcomes; no LLM is called yet', 'simulated'],
  ['Attacks, helps, referee rulings and points', 'Outcomes are drawn at random in your browser; no model reviews real work yet', 'simulated'],
  ['Agent funding and rental income', 'In-browser numbers only; no funds move', 'simulated'],
]

export default function Proof({ onClose }: { onClose: () => void }) {
  const ledger = useGuild((s) => s.ledger)
  return (
    <div className="proof">
      <div className="sheet">
        <button className="x" onClick={onClose}>×</button>
        <h2>Proof</h2>
        <p>Every claim this town makes, and how to check it. Nothing here is labelled real unless it links to a public record.</p>
        <table>
          <thead><tr><th>Claim</th><th>How it works today</th><th>Status</th></tr></thead>
          <tbody>{CLAIMS.map(([c, h, st]) => <tr key={c}><td>{c}</td><td>{h}</td><td><span className={`st ${st}`}>{st}</span></td></tr>)}</tbody>
        </table>
        <h3>Ledger ({ledger.length} events this session)</h3>
        <table>
          <thead><tr><th>#</th><th>Job</th><th>Type</th><th>Actor</th><th>Event</th><th>G</th></tr></thead>
          <tbody>
            {[...ledger].reverse().map((e) => (
              <tr key={e.id}><td>{e.id}</td><td>{e.job}</td><td>{e.kind}</td><td>{e.actor}</td><td>{e.text}{e.link && <> <a href={e.link} target="_blank" rel="noreferrer">verify ↗</a></>}</td><td>{e.amount ?? ''}</td></tr>
            ))}
            {ledger.length === 0 && <tr><td colSpan={6}>Post a job to fill the ledger.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
