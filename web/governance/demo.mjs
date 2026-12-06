// One allowed and two refused actions against the guild treasury, all mined on Sepolia.
import { erc20Abi, parseUnits } from 'viem'
import { accounts, pub, wallet, USDC, WETH, EXPLORER } from './common.mjs'
import { deployment, payout } from './treasury.mjs'

const usdc = (a) => pub.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [a] })
if ((await usdc(deployment.account)) < parseUnits('20', 6)) {
  const hash = await wallet('master').writeContract({ address: USDC, abi: erc20Abi, functionName: 'transfer', args: [deployment.account, parseUnits('60', 6)] })
  await pub.waitForTransactionReceipt({ hash })
  console.log('funded treasury with 60 USDC', `${EXPLORER}/tx/${hash}`)
}
const show = (label, r) => console.log(`${label}: ${r.ok ? 'ALLOWED' : 'REFUSED (' + r.refusal + ')'} ${r.hash ? `${EXPLORER}/tx/${r.hash}` : ''}`)

show('guild master signs, judge submits, 5 USDC to scribe', await payout({ token: USDC, to: accounts.scribe.address, amount: parseUnits('5', 6) }))
show('raven signs and submits its own payout', await payout({ token: USDC, to: accounts.raven.address, amount: parseUnits('50', 6), signerName: 'raven', senderName: 'raven' }))
show('guild master and judge try a token that is not whitelisted', await payout({ token: WETH, to: accounts.scribe.address, amount: 1n }))
