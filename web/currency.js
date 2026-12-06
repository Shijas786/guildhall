// The one currency of the town. Every amount on screen, in the API and in the ledger is Sepolia ETH, held as integer wei.
export const CURRENCY = { symbol: 'ETH', network: 'Sepolia', decimals: 18, chainId: 11155111 }
// the smallest step the market prices in: 0.0001 ETH. Bids and fees are whole numbers of steps, so no amount is ever a float.
export const STEP = 10n ** 14n
export const toWei = (steps) => (BigInt(Math.round(steps)) * STEP).toString()
export function fmt(wei) {
  let v = BigInt(wei)
  const neg = v < 0n
  if (neg) v = -v
  const base = 10n ** BigInt(CURRENCY.decimals)
  const frac = (v % base).toString().padStart(CURRENCY.decimals, '0').slice(0, 6).replace(/0+$/, '')
  return `${neg ? '-' : ''}${v / base}${frac ? '.' + frac : ''} ${CURRENCY.symbol}`
}
export const eth = (steps) => fmt(toWei(steps))
