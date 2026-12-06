import type { ComponentType } from 'react'

// A theme only dresses the race: where runners line up, where the Judge checks
// them, where the payout sits, and what the HUD calls each step. The job loop,
// payments and ledger in store.ts never depend on which theme is active.
export interface Theme {
  name: string
  startZ: number
  checkpoint: [number, number]
  goal: [number, number]
  Scene: ComponentType
  text: Record<'posted' | 'working' | 'judging' | 'rejected' | 'paid' | 'start' | 'racing' | 'win', string>
}
