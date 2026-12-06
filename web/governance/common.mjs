// Shared setup for the guild's governed treasury (a Bloxchain BasicAccount on Sepolia).
// Three actors, three keys: the guild master owns and signs, the judge broadcasts, a separate address recovers.
import { createPublicClient, createWalletClient, http, keccak256, concat, toHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { sepolia } from 'viem/chains'
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' }
import { resolveOfficialNetwork, assertNetworkIsOfficial } from '@bloxchain/sdk'

const raw = process.env.GUILD_WALLET_KEY
const key = raw && (raw.startsWith('0x') ? raw : `0x${raw}`)
if (!key) throw new Error('GUILD_WALLET_KEY is required (a Sepolia key with test ETH)')

export const chain = sepolia
export const RPC = process.env.RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com'
export const USDC = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
export const WETH = '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14'
export const EXPLORER = 'https://sepolia.etherscan.io'

// every agent has its own key, derived from the guild key, and its ENS name resolves to that address
export const agentKey = (name) => keccak256(concat([key, toHex('guildhall:' + name)]))
export const keys = { master: key, judge: agentKey('judge'), raven: agentKey('raven'), scout: agentKey('scout'), scribe: agentKey('scribe'), recovery: agentKey('recovery') }
export const accounts = Object.fromEntries(Object.entries(keys).map(([n, k]) => [n, privateKeyToAccount(k)]))
export const pub = createPublicClient({ chain, transport: http(RPC) })
export const wallet = (name) => createWalletClient({ account: accounts[name], chain, transport: http(RPC) })

export const network = resolveOfficialNetwork(official, chain.id)
assertNetworkIsOfficial(network)
