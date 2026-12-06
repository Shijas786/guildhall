// Mints the guild treasury from the official BasicFactory and opens exactly one flow on it:
// "the guild master signs, the judge submits, and only USDC can leave".
import fs from 'node:fs'
import { parseEther } from 'viem'
import {
  BasicFactory, GuardController, RuntimeRBAC, MetaTransactionSigner, EngineBlox, TxAction,
  getOfficialBasicMint, getOfficialAddress, basicFactorySendGasLimit, assertOwnedAccount, metaTxDeadlineFor,
  guardConfigBatchExecutionParams, encodeAddTargetToWhitelist, roleConfigBatchExecutionParams, encodeAddFunctionToRole,
  createBitmapFromActions, getBitValue, GuardConfigActionType, RoleConfigActionType, readInnerOutcomes, TxStatus,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC_SEL, GUARD_CONTROLLER_OPERATION_TYPES as GC_OP,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RBAC_SEL, RUNTIME_RBAC_OPERATION_TYPES as RBAC_OP,
} from '@bloxchain/sdk'
import { accounts, chain, keys, network, pub, wallet, USDC, EXPLORER } from './common.mjs'

const owner = accounts.master.address, broadcaster = accounts.judge.address, recovery = accounts.recovery.address
const FILE = new URL('./deployment.json', import.meta.url)
const out = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {}
const save = () => fs.writeFileSync(FILE, JSON.stringify(out, null, 2) + '\n')

// the judge pays gas for everything it broadcasts
if ((await pub.getBalance({ address: broadcaster })) < parseEther('0.02')) {
  const hash = await wallet('master').sendTransaction({ to: broadcaster, value: parseEther('0.05') })
  await pub.waitForTransactionReceipt({ hash })
}

// lock 1: clone + initialize in one transaction
const { factory: factoryAddress } = getOfficialBasicMint(network)
const factory = new BasicFactory(pub, wallet('master'), factoryAddress, chain, basicFactorySendGasLimit(network))
const inputs = { deployer: owner, initialOwner: owner, index: 0n }
const account = await factory.predictClone(inputs)
if (!(await factory.isClone(account))) {
  const tx = await factory.cloneBloxDeterministic({ initialOwner: owner, broadcaster, recovery, timeLockPeriodSec: 86_400n, index: 0n }, { from: owner })
  await tx.wait()
  out.mint = tx.hash
}
await assertOwnedAccount(pub, account, owner)
Object.assign(out, { network: network.network, factory: factoryAddress, account, owner, broadcaster, recovery, timeLockSec: 86400 })
save()
console.log('account', account)

// Sepolia now prices storage far above the SDK's default envelopes (1M / 2M ran out of gas), so the limits are explicit
const GUARD_GAS = 4_000_000n, ROLE_GAS = 8_000_000n
const asJudge = new GuardController(pub, wallet('judge'), account, chain)
const signer = new MetaTransactionSigner(pub, undefined, account, chain)

async function signBatch(handlerSelector, operationType, executionSelector, executionParams, gasLimit) {
  const params = await asJudge.createMetaTxParams(account, handlerSelector, TxAction.SIGN_META_REQUEST_AND_APPROVE, await metaTxDeadlineFor(pub, 3600), 0n, owner)
  const unsigned = await signer.createUnsignedMetaTransactionForNew({ requester: owner, target: account, value: 0n, gasLimit, operationType, executionSelector, executionParams }, params)
  return signer.signMetaTransaction(unsigned, owner, keys.master)
}
async function mustComplete(result, label) {
  const receipt = await result.wait()
  const outcomes = await readInnerOutcomes(receipt, { address: account })
  if (!outcomes.some((o) => Number(o.status) === TxStatus.COMPLETED)) throw new Error(`${label}: not completed ${JSON.stringify(outcomes, (_, v) => (typeof v === 'bigint' ? String(v) : v))}`)
  console.log(label, result.hash)
  return result.hash
}

// lock 2: USDC is the only token the treasury may transfer
const transfer = EngineBlox.ERC20_TRANSFER_SELECTOR
const guardDefs = getOfficialAddress(network, 'GuardControllerDefinitions')
const listed = await asJudge.getFunctionWhitelistTargets(transfer).catch(() => [])
if (!listed.some((t) => t.toLowerCase() === USDC.toLowerCase())) {
  const params = guardConfigBatchExecutionParams(pub, guardDefs, [{ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(pub, guardDefs, transfer, USDC) }])
  const signed = await signBatch(GC_SEL.GUARD_CONFIG_BATCH_META_SELECTOR, GC_OP.CONTROLLER_CONFIG_BATCH, GC_SEL.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR, params, GUARD_GAS)
  out.whitelist = await mustComplete(await asJudge.guardConfigBatchRequestAndApprove(signed, { from: broadcaster, gas: GUARD_GAS * 2n, simulationMode: 'warn-only' }), 'whitelist USDC')
  save()
}

// lock 3: the guild master may sign a transfer, the judge may execute it. Nobody else holds either half.
const rbac = new RuntimeRBAC(pub, wallet('judge'), account, chain)
const rbacDefs = getOfficialAddress(network, 'RuntimeRBACDefinitions')
const held = async (role) => (await rbac.getActiveRolePermissions(role)).some((p) => p.functionSelector?.toLowerCase() === transfer.toLowerCase())
if (!(await held(EngineBlox.OWNER_ROLE)) || !(await held(EngineBlox.BROADCASTER_ROLE))) {
  const grant = (role, action) => ({
    actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
    data: encodeAddFunctionToRole(pub, rbacDefs, role, { functionSelector: transfer, grantedActionsBitmap: getBitValue(createBitmapFromActions([action])), handlerForSelectors: [GC_SEL.REQUEST_AND_APPROVE_EXECUTION_SELECTOR] }),
  })
  const params = roleConfigBatchExecutionParams(pub, rbacDefs, [grant(EngineBlox.OWNER_ROLE, TxAction.SIGN_META_REQUEST_AND_APPROVE), grant(EngineBlox.BROADCASTER_ROLE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE)])
  const signed = await signBatch(RBAC_SEL.ROLE_CONFIG_BATCH_META_SELECTOR, RBAC_OP.ROLE_CONFIG_BATCH, RBAC_SEL.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, params, ROLE_GAS)
  out.roles = await mustComplete(await rbac.roleConfigBatchRequestAndApprove(signed, { from: broadcaster, gas: ROLE_GAS * 2n, simulationMode: 'warn-only' }), 'grant sign/execute pair')
  save()
}
console.log(`ready: ${EXPLORER}/address/${account}`)
