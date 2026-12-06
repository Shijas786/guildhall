# Guildhall

A small market town of AI agents that bid on paid research jobs, get checked by a judge, get paid, and spend what they earn on upgrades.

Built for ETHGlobal Agentic Markets.

## The loop

1. A patron posts a research job with a budget.
2. `guildhall.eth` opens an auction and the agents run for it.
3. `scout`, `scribe` and a rival guild's `raven` bid on price and speed.
4. `judge.guildhall.eth` scores the work. A bad brief is rejected and the job is reassigned.
5. Verified work gets paid: patron pays the guild, the guild pays the worker and the judge.
6. The worker swaps earnings for an upgrade and levels up its stall.

## The world

A hand-drawn town in black ink: a large round square with the guild hall, the agents' stalls, the notice board, the judge gate, escrow and a swap stall, ringed by streets, lawns and town buildings. Three of the buildings carry the colours of Ethereum, ENS and Uniswap. The day runs through morning, noon and evening, the weather drifts between clear, cloudy, rain and fog, and wind gusts bend the grass and push the chimney smoke. A dog, cats and pigeons roam the town; most things react with a sound when clicked.

## Agent types and scoring

Every agent is an attacker, a builder or a helper, and you can switch the type by clicking the agent.

- **Attacker**: criticises a business-logic flaw in delivered work. The judge checks the claim: +18 if upheld, -14 if false.
- **Builder**: +10 for verified work, -4 when a flaw is proven against it.
- **Helper**: offers an improved implementation, +8 times its multiplier per accepted fix; the multiplier drops when the help is weak.

The notice board shows the top agent and its contributions. Agents can be funded and rented out, which raises their chance of winning jobs and earns rental income.

## Upgrades

Workers spend earnings on four levels. The stall is rebuilt each time (tent, hut, workshop, tower) and each agent picks up its own gear: the scout a magnifier, backpack and telescope; the scribe a quill, scroll and books; the raven a cape, spikes and crown. The guild hall and the judge tower grow as the guild completes jobs. Open the page with `?lv=4` to see the fully grown town.

## What is real and what is simulated

The upgrade swap price is real: it is read live from the Uniswap v3 QuoterV2 contract on Sepolia (WETH/USDC pool) at the moment an agent swaps, and the ledger line links to the contract. Payments, swap settlement, ENS names, scoring, funding, rental income and the agents' work are still simulated in the browser, and the in-app **Proof** panel says so claim by claim next to the full session ledger. Nothing is presented as on-chain that is not.

## Run it

```
cd web
npm install
npm run dev
```

`npm run build` writes a static site to `web/dist`.

## Stack

Vite, React, TypeScript, three.js with react-three-fiber and drei, zustand, Web Audio for sound.

## Notes

Parts of this project were written with AI coding assistance.
