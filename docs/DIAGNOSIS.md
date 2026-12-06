# Diagnosis (Step 0, no code changed)

Codebase: Guildhall (`web/` = Vite + React + zustand + viem; `web/server.js` = Node API; `contracts/GuildEscrow.sol` on Sepolia).
Differences from the spec: there is **no database** (all job state lives in the browser store, `web/src/store.ts`, and is lost on reload) and **no Tachi**. Chain is Sepolia only.

## 1. Amounts show "G", not ETH
- Exists: every amount is a number of "G" coins. On-chain, 1 G = 0.0001 Sepolia ETH.
- Hard-coded: the rate in `web/server.js:140` (`coin()`), `:152`, `:194`; "G" labels in `web/src/Hud.tsx:49-54,60,71,82,159,162,167-169,180`, `web/src/Village.tsx:909-910`, `web/src/Proof.tsx:17-18,53`, and about 30 ledger/speech strings in `web/src/store.ts:174-497`.
- Mocked: the budget is random, `store.ts:168` (20 to 30 G); "Share price" is a formula, `Hud.tsx:162`; tips are browser-only, `store.ts:495-497`.
- Smallest fix: one `currency.ts` ({symbol:"ETH", network:"Sepolia", decimals:18} + `fmt(wei)`), keep amounts as wei strings in the store, replace every "G" label through the helper. Points stay "pts".

## 2. No wallet connect
- Exists: nothing in the browser. Only viem is installed (`web/package.json`); no wagmi or connect modal. Every transaction is signed by one server key, `server.js:122-124`.
- Smallest fix: add wagmi + RainbowKit (`getDefaultConfig`, `WagmiProvider`, `QueryClientProvider`, `RainbowKitProvider`, `ConnectButton`, `useSwitchChain`), chain list = [sepolia], header button with address, balance, network badge and ENS name; gate post/fund/rent on a connected Sepolia wallet. Needs a free WalletConnect project id.

## 3. No way to fund a job with the visitor's Sepolia ETH
- Exists: a real escrow. `GuildEscrow.post(id,title) payable` (`contracts/GuildEscrow.sol:55`) accepts ETH from any address and records the sender as patron; `settle` (`:62`) and `refund` (`:87`) are guild-only.
- Mocked: the patron is the server. `server.js:146-152` (`lock`) pays the deposit from the guild wallet when the browser calls `/api/escrow/lock` (`store.ts:173`). The form has only a title (`Hud.tsx` post form); no bounty, type or team size. No `awaiting_funding` state, no refund call wired, no deposit verification.
- Payouts: already real, to each agent's own address, with tx links (`server.js:157-161`, `store.ts:376-381`). They go to agent wallets, not "owner" wallets; the rent cut goes to the guild wallet.
- Smallest fix: the visitor's wallet calls `post()` directly with the bounty; the browser sends only the tx hash; a new `/api/job/fund` reads the receipt over RPC (chain id 11155111, `to` = escrow, `JobLocked` id/patron/amount) and only then returns a job the server will settle. Add `/api/job/cancel` -> `refund()` before work starts. Keep the server-paid path as an explicit, labelled "free job".
- Needs deciding (no DB today): add a small SQLite file on Railway for jobs/events in wei strings, or keep jobs in server memory. The spec asks for a DB, so I recommend SQLite with a Railway volume.

## 4. Can't see that agents worked / read what each did
- Exists: each brief is written live and is readable: brief pills in the job card (`Hud.tsx:61-62`) open a reader with the text, model, score and reason (`Hud.tsx:118-127`, rendered in `<pre>`, escaped). Attack and fix texts are in the ledger and in each agent's `contrib` list (`store.ts:316`).
- Missing: pills show only the current job (`Hud.tsx:61`) and are small; there is no per-agent activity page, no timestamps, no token/latency numbers, and losing bidders' reasoning is not kept. Nothing is persisted.
- Smallest fix: a "Work" tab per job and per agent listing every event (bid, brief, verdict, attack, fix, payout) with time, model, duration and full text; store events server-side.

## 5. Can't see output for website jobs
- Exists: nothing. The only job type is a research brief (`server.js:43`, capped text). There is no job-type field and no site output. This is fully missing, not mocked.
- Smallest fix: job type "website": builder returns one HTML file; show it two ways: source as an escaped code block, and a preview in an `<iframe sandbox srcdoc>` with no scripts-to-parent access; attacker/helper review the source; judge rules on it.

## Agents with zero events in the last run (live job, 2026-12-06, "Brief on ENS names as agent identity")
- None of the five (guild master, scout, scribe, raven, judge) had zero events.
- scout: bid and spoke only, wrote no brief (it never won the job; only awarded agents write).
- Townsfolk, animals and the "auditor" stall figure are scenery with no model behind them; they never produce events. They should be labelled or removed if they read as agents.

## Rules check against today's code
- Private keys: the browser never sees one; the server holds one guild key in an env var. PASS.
- Server trusts the browser about payments: today the browser sends `workerPay`/`score` to `/api/escrow/settle` (`server.js:157-158`, bounded by the locked budget only). FAIL; the verdict and split must be computed server-side.
- Raw HTML: no `dangerouslySetInnerHTML` anywhere. PASS.
- Hard-coded demo values: random budget, fixed 5 G fund, 1 G tip, share-price formula. FAIL (covered by Task A/C).
