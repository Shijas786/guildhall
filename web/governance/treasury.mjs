// The guild treasury's one open flow: a USDC payout that the guild master signs and the judge submits.
// Anything else (another signer, another token) is refused by the Account itself.
import fs from 'node:fs'
import { encodeFunctionData, erc20Abi, keccak256, toBytes } from 'viem'
import { GuardController, MetaTransactionSigner, EngineBlox, TxAction, TxStatus, readInnerOutcomes, metaTxDeadlineFor, decodeRevert, extractRevertData, GUARD_CONTROLLER_FUNCTION_SELECTORS as GC_SEL } from '@bloxchain/sdk'
import { accounts, chain, keys, pub, wallet } from './common.mjs'

export const deployment = JSON.parse(fs.readFileSync(new URL('./deployment.json', import.meta.url), 'utf8'))
const account = deployment.account
const GAS = 3_000_000n

/** Sign a transfer of `token` out of the treasury as `signerName`, submit it as `senderName`. */
export async function payout({ token, to, amount, signerName = 'master', senderName = 'judge' }) {
  const signerAddr = accounts[signerName].address, sender = accounts[senderName].address
  const guard = new GuardController(pub, wallet(senderName), account, chain)
  const signer = new MetaTransactionSigner(pub, undefined, account, chain)
  const calldata = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] })
  const params = await guard.createMetaTxParams(account, GC_SEL.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, TxAction.SIGN_META_REQUEST_AND_APPROVE, await metaTxDeadlineFor(pub, 3600), 0n, signerAddr)
  const unsigned = await signer.createUnsignedMetaTransactionForNew({ requester: signerAddr, target: token, value: 0n, gasLimit: 1_000_000n, operationType: keccak256(toBytes('ERC20_TRANSFER')), executionSelector: EngineBlox.ERC20_TRANSFER_SELECTOR, executionParams: `0x${calldata.slice(10)}` }, params)
  const signed = await signer.signMetaTransaction(unsigned, signerAddr, keys[signerName])

  // Ask the Account first, so a refusal has a name. Then send anyway with a fixed gas limit:
  // a refused action is mined as a reverted transaction, which is the on-chain proof of the rule.
  let refusal = null, result
  try {
    result = await guard.requestAndApproveExecution(signed, { from: sender, gas: GAS, simulationMode: 'strict' })
  } catch (e) {
    const data = extractRevertData(e)
    refusal = (data && (decodeRevert(data)?.errorName ?? decodeRevert(data)?.name)) || e.shortMessage || String(e.message).split('\n')[0]
    result = await guard.requestAndApproveExecution(signed, { from: sender, gas: GAS, simulationMode: 'skip' }).catch((error) => ({ error }))
  }
  if (result.error) return { ok: false, refusal: refusal || result.error.shortMessage, hash: null }
  const receipt = await pub.waitForTransactionReceipt({ hash: result.hash, timeout: 60000 })
  const done = receipt.status === 'success' && readInnerOutcomes(receipt, { address: account }).some((o) => Number(o.status) === TxStatus.COMPLETED)
  return { ok: done, refusal: done ? null : refusal || 'reverted', hash: result.hash }
}
