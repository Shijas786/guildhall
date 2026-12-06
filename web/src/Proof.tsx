import { fmt } from '../currency.js'
import { useGuild } from './store'

const claims = (ai: boolean, swap: boolean, escrow: string | null, model: string, governed: string | null, judges: string[]) => [
  ['Auction and bids', 'Bid prices come from each agent\'s level, reputation and funding, computed in your browser', 'MOCK'],
  ai
    ? ['Agent work product and judge scores', `Each agent writes its brief with ${model}. ${judges.length ? `The judge is ${judges[0]} from Anthropic, a model from a different lab that did not write the work, scoring in its own call` : `The judge scores it in a separate ${model} call`}. The score alone decides rejection or verification. Click a brief in the job card to read it.`, 'live AI']
    : ['Agent work product and judge scores', 'The guild server is not reachable from this page, so outcomes follow a script', 'MOCK'],
  ai
    ? ['Attacks, helps and referee rulings', `The attacker and helper read the verified brief and write their own claim; ${judges.length ? `the judge (${judges[0]}, a different lab from the writers) rules on each` : `the judge rules on each in a separate ${model} call`}. Points follow the ruling.`, 'live AI']
    : ['Attacks, helps and referee rulings', 'Outcomes are drawn at random in your browser', 'MOCK'],
  ['Upgrade swap price', 'Read live from the Uniswap v3 QuoterV2 contract on Sepolia (WETH/USDC 0.05% pool) at the moment of the swap', 'on-chain read'],
  swap
    ? ['Upgrade swap settlement', 'A real exactInputSingle on Uniswap v3 SwapRouter02 (ETH → USDC), signed by the guild treasury on Sepolia. Each swap line in the ledger links to its transaction.', 'on-chain']
    : ['Upgrade swap settlement', 'The guild server is not reachable from this page, so no swap transaction is sent', 'MOCK'],
  ['ENS names on agents', 'guildhalltown.eth and scout / scribe / judge / raven under it are registered on Sepolia ENS with address and text records; the agent panel reads them live through the Universal Resolver', 'on-chain'],
  escrow
    ? ['Job payments (Sepolia ETH)', 'Posting a job locks the payment in the GuildEscrow contract on Sepolia. The judge\'s verdict releases it in one transaction to the winning agent\'s own address (the one its ENS name resolves to), the judge and the guild. The visitor has no wallet here, so the guild\'s demo wallet funds the lock on their behalf.', 'on-chain']
    : ['Job payments (Sepolia ETH)', 'The guild server is not reachable from this page, so payments stay in the in-browser ledger', 'MOCK'],
  escrow
    ? ['Agent funding and rental cut', 'Funding an agent stakes 0.0005 ETH behind its ENS name in the escrow contract. When a rented agent wins, its owner\'s 20% cut is paid by the same release transaction (to the guild wallet, standing in for the visitor). Income from "outside tasks" is simulated.', 'on-chain']
    : ['Agent funding and rental income', 'In-browser numbers only; no funds move', 'MOCK'],
  governed
    ? ['Guild treasury rules (Bloxchain Protocol)', 'The treasury is a Bloxchain governed Account minted from the official BasicFactory on Sepolia. A USDC bonus leaves it only when the guild master signs and the judge submits, two different keys. After each job raven signs its own payout and the Account reverts it (NoPermission); a non-whitelisted token is refused the same way. Both the allowed and the refused transaction are linked in the ledger.', 'on-chain']
    : ['Guild treasury rules (Bloxchain Protocol)', 'The guild server is not reachable from this page, so no governed payout is sent', 'MOCK'],
]

export default function Proof({ onClose }: { onClose: () => void }) {
  const ledger = useGuild((s) => s.ledger)
  const server = useGuild((s) => s.server)
  const works = useGuild((s) => s.works)
  const read = useGuild((s) => s.read)
  const CLAIMS = claims(!!server?.ai, !!server?.swap, server?.escrow ?? null, server?.model ?? 'the model', server?.governed ?? null, server?.judges ?? [])
  return (
    <div className="proof">
      <div className="sheet">
        <button className="x" onClick={onClose}>×</button>
        <h2>Proof</h2>
        <p>Every claim this town makes, and how to check it. Nothing here is labelled real unless it links to a public record.</p>
        {server?.escrow && <p>Contracts on Sepolia: <a href={`https://sepolia.etherscan.io/address/${server.escrow}`} target="_blank" rel="noreferrer">GuildEscrow ↗</a>{server.governed && <> · <a href={`https://sepolia.etherscan.io/address/${server.governed}`} target="_blank" rel="noreferrer">Governed treasury (Bloxchain) ↗</a></>} · <a href={`https://sepolia.etherscan.io/address/${server.treasury}`} target="_blank" rel="noreferrer">guild treasury ↗</a> · <a href="https://sepolia.app.ens.domains/guildhalltown.eth" target="_blank" rel="noreferrer">guildhalltown.eth ↗</a></p>}
        <table>
          <thead><tr><th>Claim</th><th>How it works today</th><th>Status</th></tr></thead>
          <tbody>{CLAIMS.map(([c, h, st]) => <tr key={c}><td>{c}</td><td>{h}</td><td><span className={`st ${st.replace(' ', '-')}`}>{st}</span></td></tr>)}</tbody>
        </table>
        {works.length > 0 && <>
          <h3>Work delivered ({works.length})</h3>
          <table>
            <thead><tr><th>Job</th><th>Agent</th><th>Score</th><th>Judge's reason</th><th></th></tr></thead>
            <tbody>{works.map((w) => <tr key={w.id}><td>{w.job}</td><td>{w.agent}</td><td>{w.score}/100 {w.passed ? '✓' : '✗'}</td><td>{w.reason}</td><td><a href="#" onClick={(e) => { e.preventDefault(); onClose(); read(w) }}>read brief</a></td></tr>)}</tbody>
          </table>
        </>}
        <h3>Ledger ({ledger.length} events this session)</h3>
        <table>
          <thead><tr><th>#</th><th>Job</th><th>Type</th><th>Actor</th><th>Event</th><th>ETH <i className="net">Sepolia</i></th></tr></thead>
          <tbody>
            {[...ledger].reverse().map((e) => (
              <tr key={e.id}><td>{e.id}</td><td>{e.job}</td><td>{e.kind}</td><td>{e.actor}</td><td>{e.text}{e.link && <> <a href={e.link} target="_blank" rel="noreferrer">verify ↗</a></>}</td><td>{e.amount ? fmt(e.amount).replace(' ETH', '') : ''}</td></tr>
            ))}
            {ledger.length === 0 && <tr><td colSpan={6}>Post a job to fill the ledger.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
