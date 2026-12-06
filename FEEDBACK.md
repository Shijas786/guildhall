# Bloxchain Protocol: builder feedback

Written while building Guildhall's governed treasury on Sepolia with `@bloxchain/contracts@2.0.0` and `@bloxchain/sdk@2.0.2`, using the official `BasicFactory` and the addresses shipped in `official-deployed-addresses.json`.

## What we built with it

The guild treasury is a `BasicAccount` clone ([`0xF288…5b66`](https://sepolia.etherscan.io/address/0xF28896BeFCb8538D3537Bd1B80D6d6Aff6865b66)) with three separate keys: the guild master owns and signs, the judge agent broadcasts, a third address recovers. One flow is open: a USDC transfer that the guild master signs and the judge submits. After every verified job the town pays the winning agent a USDC bonus through that flow, then the rival agent signs its own payout and the Account reverts it.

## What worked well

- **The "three locks" page in getting-started.** Initialisation, guard batch, role batch, with the warning that a whitelist is not a permission. It is the one page that made the model click, and `scripts/sanity-sdk/provision-account.ts` is a complete worked example of it.
- **Named refusals.** `NoPermission` and `TargetNotWhitelisted` come back decoded from `decodeRevert`, so we could show the reason in the app's ledger next to the reverted transaction without writing any error mapping.
- **Official addresses as data.** `resolveOfficialNetwork` + `getOfficialBasicMint` + `getOfficialAddress` meant no address was typed by hand.
- **`cloneBloxDeterministic` + `predictClone` + `isClone`.** Made the provision script safe to re-run after a failure half way.
- **Split of signer and broadcaster.** It maps directly onto "one agent decides, a different agent executes", which is the point of our app. We did not need to extend the Account contract.

## What cost us time

1. **Default gas envelopes are too low on Sepolia today.** The guard config batch with `gas: 1_000_000` (the SDK's `GAS_ENVELOPE.guardConfigBatch`) was mined and reverted with empty revert data after using 970,274 gas ([tx](https://sepolia.etherscan.io/tx/0x87f97e4ffe80889f95f7d5bff05c39614a8efaf44c415a843fd6e01c995ef762)). It was a plain out-of-gas. Signing with an inner limit of 4M and sending with 8M worked; the role batch needed 8M / 16M. An out-of-gas at the outer level looks exactly like a rule refusal with no reason, so we first went looking for a missing permission. A preflight that compares `estimateGas` against the envelope, or an error that says "ran out of gas", would have saved the most time of anything here.
2. **The mint used 76.7M gas** ([tx](https://sepolia.etherscan.io/tx/0x1126f1ac6ac0db72f7b10f69a279469d6e18284e6a41f78385cb908ab50b746e)). Fine on Sepolia, but worth stating up front in getting-started, with the expected cost, because it is far above what people expect from a clone.
3. **The one-day minimum timelock rules out a live hold-then-approve demo.** "Review-before-settle" is the direction that fits our app best, but a 2 to 4 minute video cannot show a request waiting a day. We used the signed request-and-approve path instead. A testnet-only template with a short timelock (minutes) would let hackathon teams show the hold, approve and cancel states honestly.
4. **A refused action never reaches the chain by default.** The SDK simulates first and throws, which is the right default for an app, but the prize asks for a rejected action "enforced on-chain". We had to discover `simulationMode: 'skip'` plus an explicit gas limit to get the refusal mined. A short "how to demonstrate a rejection" section would help.
5. **`readInnerOutcomes` argument shape.** We first called it as `(client, receipt, account)` by analogy with the other helpers and got `[]`, which reads as "nothing happened" instead of a type error (we were in plain JS). The real signature is `(receipt, { address })`. An argument check that throws on a client object would make this obvious.
6. **Operation type for a plain ERC-20 transfer.** getting-started passes it as a hand-typed `keccak256(toBytes('ERC20_TRANSFER'))`. An exported constant next to `EngineBlox.ERC20_TRANSFER_SELECTOR` would remove the chance of a typo that only fails at execution.

## Requests

- A short-timelock Account template on testnets.
- Gas guidance per network in the docs, and envelopes that scale with the network's current costs.
- One high-level helper for the most common setup: "this signer + this broadcaster may call this selector on these targets", producing the guard batch and the role batch together.
- A per-role spending limit on a whitelisted token. Our treasury can only send USDC and only with two keys, but the amount is unbounded; a cap would let us give a worker agent a small allowance safely.
