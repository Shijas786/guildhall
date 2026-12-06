# Guildhall security and correctness audit

Scope: the current `main` branch (including the Sepolia-ETH/wallet-connect changes through `169d75e`), covering `contracts/GuildEscrow.sol`, `web/server.js`, `web/governance/`, and the React job/payment flow. The review focused on escrow/payment integrity, abuse of the public API, key handling, and user-visible correctness. `npm run lint` and `npm run build` pass; dependency audit findings are called out below.

## Fixed in this audit

1. **Unconfirmed escrow locks were treated as real.** `/api/escrow/lock` returned success immediately after broadcast. If the transaction later reverted, the town still displayed a real lock and recorded the job as settleable. The server now waits for the receipt and only records/returns the job after it succeeds; the browser timeout was raised to match Sepolia confirmation latency.
2. **Failed settlements erased server-side job state.** `settle` deleted the job before sending the transaction. A broadcast or revert made the job impossible to retry through the API. The job is now deleted only after a successful receipt.
3. **Profit excluded rental payouts.** The browser added worker and judge payments to cost but omitted the owner's rental cut, overstating guild profit whenever a rented agent won.
4. **Judge JSON extraction was brittle.** The previous extraction could start at an inner `{` when model output contained braces in string values. JSON is now extracted from the first opening brace through the final closing brace.
5. **Endpoint lookup accepted inherited object properties.** Values such as `constructor` could pass the prompt/agent checks. Endpoint validation now uses own-property checks.
6. **Basic browser security headers were missing.** API and static responses now send `X-Content-Type-Options`, `Referrer-Policy`, and `X-Frame-Options`.
7. **Zero-value financial operations were accepted by the API.** Job locks, swaps, and stake funding now require a positive wei amount. This does not fix direct zero-value calls to the immutable contract; see the remaining job-id finding below.

## Remaining findings

### High: settlement is not actually gated by a server-verified judge verdict

`/api/escrow/settle` is public and stateless apart from the existence of an open job id. Anyone who learns an id can settle it early, choose any listed worker, and choose any score/split within the locked budget. This does not let the caller pay their own arbitrary address directly, but it can grief jobs, contradict the claimed verdict, and burn guild gas. The core invariant — payment is released only because the judge verified the work — is currently enforced by browser flow rather than by the server or contract.

Recommended fix: make the server maintain a per-job state machine (`locked → brief submitted → verdict signed → settleable`) and only sign settlement after its own judge call. Bind the verdict to job id, worker, score, and payment split. Longer term, independent judges should sign verdicts that the contract verifies on-chain.

### High: public endpoints can spend the operator's testnet funds

`/api/swap`, `/api/escrow/lock`, `/api/escrow/fund`, and `/api/treasury/*` all trigger transactions signed by keys held by the server. Rate limits reduce casual abuse, but they are not authentication, and `X-Forwarded-For` handling is proxy-dependent and can be spoofed in some deployments. An attacker can therefore consume gas and move demo funds among the operator-controlled accounts at scale.

This may be acceptable for a deliberately open hackathon demo, but the wallet must be treated as disposable. Recommended fix: use a low-balance demo wallet, enforce server-side daily ETH/USDC budgets, configure proxy-aware client IP handling for the actual host, and require signed demo sessions or another abuse-resistant identity before signing transactions.

### High: job ids can be squatted or front-run in `GuildEscrow`

`post(id, title)` lets the caller choose any unused id and accepts even a zero-value lock. A miner or mempool observer can front-run the server's predictable time-based id with the same id, causing the legitimate lock to revert; a griefer can also squat ranges of ids at little or no cost.

Recommended fix: generate ids inside the contract from an incrementing nonce (or otherwise make caller-independent ids) and emit the assigned id in `JobLocked`. Rejecting zero-value posts is useful but does not by itself prevent front-running. Because the deployed contract is immutable, this requires a redeploy and migration of references.

### Medium: no app-level refund path for failed jobs

The contract exposes `refund`, but `web/server.js` does not. If settlement cannot complete or every attempt is rejected, the patron's locked payment has no API path back. The current demo server is also the guild key holder, so recovery may be possible manually, but users cannot rely on that.

Recommended fix: add an owner/guild-only refund path tied to the server-side job state machine, with explicit rejection/expiry conditions and a ledger entry.

### Medium: wallet-connect dependency chain includes vulnerable transitive packages

After the wallet-connect changes on `main`, `npm audit --audit-level=moderate` reports high-severity transitive vulnerabilities in `decode-uri-component`/`query-string`, `ws`, and `zod`, plus a moderate `uuid` issue, reached through RainbowKit/wagmi/WalletConnect/MetaMask packages. The suggested clean fix requires wagmi 3.x, but RainbowKit 2.2.11 currently declares a wagmi `^2.9.0` peer dependency, so the upgrade is blocked by the wallet UI stack rather than by this repo's own code. These are browser-side dependencies, so the practical impact is primarily denial of service or memory exhaustion for visitors rather than key disclosure.

Recommended fix: track RainbowKit/wagmi compatibility and upgrade the wallet stack together when supported, or replace RainbowKit with a narrower wallet connector path that avoids the vulnerable WalletConnect dependency tree. Do not apply a blind major-version override without compatibility testing.

### Medium: key separation is only on-chain, not operational

The guild master, judge, and agent keys are all held or derived on one server. Compromise of that server compromises every role at once. The README already discloses this as a demo limitation.

Recommended fix: production agents and judges need independently held keys. At minimum, keep the master key separate from hot agent keys and derive/funds agents with tightly limited balances.

### Medium: treasury permissions lack spend limits

The governed Account restricts token and signer/broadcaster roles, but the README and builder feedback note that amount is unbounded within the permitted flow. A compromised permitted pair can drain the whitelisted token.

Recommended fix: add per-role or per-period spending limits when Bloxchain supports them; until then keep only a small operational balance in the governed Account.

### Low: rate limiting is best-effort in-memory limiting

The limiter resets with the process and uses a fixed-size in-memory map. Distributed abuse can rotate source addresses, and the exact client IP depends on proxy behavior. This is suitable only as a demo control.

Recommended fix: use durable centralized limiting at the edge or a store shared across instances, and separate strict global financial-operation budgets from per-client limits.

## Positive observations

- No private key or model key is sent to the browser; keys are read only by the Node server.
- React rendering escapes model- and user-generated text by default; no direct `dangerouslySetInnerHTML` use was found.
- Model output is length-clipped before being embedded in subsequent prompts.
- Settlement checks arithmetic overflow/overspend in the contract, marks state before external calls, and uses Solidity 0.8 checked arithmetic.

## Verification performed

- `npm ci`
- `npm audit --audit-level=moderate` — findings documented above in the wallet-connect dependency-chain item
- `npm run lint` — passes with existing warnings
- `npm run build` — passes
- Manual review of escrow, treasury, API, and browser state/payment flows
