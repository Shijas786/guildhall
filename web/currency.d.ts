export const CURRENCY: { symbol: string; network: string; decimals: number; chainId: number }
export const STEP: bigint
export function toWei(steps: number): string
export function fmt(wei: string | bigint): string
export function eth(steps: number): string
