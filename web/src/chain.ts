import { fmt, toWei } from '../currency.js'
// Read-only calls to public contracts on Sepolia. No wallet, no keys in the browser.
import { createPublicClient, fallback, formatUnits, http, parseAbi } from 'viem'
import { sepolia } from 'viem/chains'

export const EXPLORER = 'https://sepolia.etherscan.io'
const client = createPublicClient({
  chain: sepolia,
  transport: fallback([http('https://ethereum-sepolia-rpc.publicnode.com'), http('https://sepolia.drpc.org'), http()]),
})

// Uniswap v3 on Sepolia
export const QUOTER = '0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3'
const WETH = '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14'
const USDC = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
const quoterAbi = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 ticksCrossed,uint256 gasEstimate)',
])

export interface Quote { weth: string; usdc: string; block: number; link: string }

// the quote for a number of 0.0001 ETH steps is whatever the WETH/USDC 0.05% pool says right now
export async function quote(coins: number): Promise<Quote | null> {
  const amountIn = BigInt(toWei(coins)), weth = fmt(amountIn).replace(' ETH', '')
  try {
    const run = Promise.all([
      client.simulateContract({
        address: QUOTER, abi: quoterAbi, functionName: 'quoteExactInputSingle',
        args: [{ tokenIn: WETH, tokenOut: USDC, amountIn, fee: 500, sqrtPriceLimitX96: 0n }],
      }),
      client.getBlockNumber(),
    ])
    const timeout = new Promise<never>((_, no) => setTimeout(() => no(new Error('rpc timeout')), 6000))
    const [res, block] = await Promise.race([run, timeout])
    return { weth, usdc: Number(formatUnits(res.result[0], 6)).toFixed(2), block: Number(block), link: `${EXPLORER}/address/${QUOTER}#readContract` }
  } catch {
    return null
  }
}

// ENS on Sepolia (ENSv2 deployment). The guild's names are registered there and resolve through the Universal Resolver.
const UR = '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe'
export const ensLink = (name: string) => `https://sepolia.app.ens.domains/${name}`
export interface EnsRecord { address: string | null; role: string | null; description: string | null }
const cache = new Map<string, Promise<EnsRecord | null>>()

export function ensRecord(name: string): Promise<EnsRecord | null> {
  let hit = cache.get(name)
  if (!hit) {
    const o = { name, universalResolverAddress: UR } as const
    hit = Promise.all([
      client.getEnsAddress(o),
      client.getEnsText({ ...o, key: 'guild.role' }),
      client.getEnsText({ ...o, key: 'description' }),
    ]).then(([address, role, description]) => ({ address, role, description })).catch(() => { cache.delete(name); return null })
    cache.set(name, hit)
  }
  return hit
}
